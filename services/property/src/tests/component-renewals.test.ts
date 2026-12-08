jest.mock('../adapters/db', () => ({ prisma: {} }))

import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-body'
import request from 'supertest'
import { prisma } from '../adapters/db'
import { renewComponent } from '../adapters/component-event-adapter'
import { routes as componentEventRoutes } from '../routes/component-events'
import { factory } from './factories'

// In-memory stand-in for the component tables, with transaction rollback,
// the FK on componentId and the unique index on (component, event, source).

type Row = Record<string, any>
type TableName =
  | 'components'
  | 'componentInstallations'
  | 'componentEvents'
  | 'componentSubtypes'
  | 'componentModels'
  | 'componentTypes'
type Tables = Record<TableName, Row[]>
type Relation = {
  table: TableName
  local: string
  foreign: string
  many: boolean
}

const relations: Record<TableName, Record<string, Relation>> = {
  components: {
    subtype: {
      table: 'componentSubtypes',
      local: 'subtypeId',
      foreign: 'id',
      many: false,
    },
    model: {
      table: 'componentModels',
      local: 'modelId',
      foreign: 'id',
      many: false,
    },
    componentInstallations: {
      table: 'componentInstallations',
      local: 'id',
      foreign: 'componentId',
      many: true,
    },
    componentEvents: {
      table: 'componentEvents',
      local: 'id',
      foreign: 'componentId',
      many: true,
    },
  },
  componentInstallations: {
    component: {
      table: 'components',
      local: 'componentId',
      foreign: 'id',
      many: false,
    },
  },
  componentEvents: {
    component: {
      table: 'components',
      local: 'componentId',
      foreign: 'id',
      many: false,
    },
  },
  componentSubtypes: {
    componentType: {
      table: 'componentTypes',
      local: 'typeId',
      foreign: 'id',
      many: false,
    },
    componentModels: {
      table: 'componentModels',
      local: 'id',
      foreign: 'componentSubtypeId',
      many: true,
    },
    components: {
      table: 'components',
      local: 'id',
      foreign: 'subtypeId',
      many: true,
    },
  },
  componentModels: {
    subtype: {
      table: 'componentSubtypes',
      local: 'componentSubtypeId',
      foreign: 'id',
      many: false,
    },
  },
  componentTypes: {
    componentSubtypes: {
      table: 'componentSubtypes',
      local: 'id',
      foreign: 'typeId',
      many: true,
    },
  },
}

const dateFields = new Set([
  'installationDate',
  'deinstallationDate',
  'occurredAt',
  'createdAt',
  'updatedAt',
  'warrantyStartDate',
  'lastInspectionDate',
])

const now = new Date('2026-11-20T10:00:00.000Z')
let tables: Tables
let idSequence = 0
let writes = 0
let onEventCreate: (() => void) | undefined
let concurrentRows: { table: TableName; row: Row }[] = []

const nextId = () =>
  `00000000-0000-4000-8000-${String(900 + ++idSequence).padStart(12, '0')}`

// structuredClone returns Dates from another realm, which z.date() rejects
const clone = <T>(value: T): T => {
  if (value instanceof Date) return new Date(value.getTime()) as T
  if (Array.isArray(value)) return value.map(clone) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, clone(v)])
    ) as T
  }
  return value
}

const prismaError = (code: string) =>
  Object.assign(new Error(`Prisma error ${code}`), { code })

const comparable = (v: unknown) =>
  v instanceof Date ? v.getTime() : typeof v === 'string' ? v.toLowerCase() : v

const normalize = (key: string, v: unknown) =>
  dateFields.has(key) && typeof v === 'string' ? new Date(v) : v

const asDateIfNeeded = (value: unknown, arg: unknown) =>
  value instanceof Date && typeof arg === 'string' ? new Date(arg) : arg

const matchValue = (value: unknown, cond: unknown): boolean => {
  if (cond === undefined) return true
  if (cond === null) return value === null || value === undefined
  if (cond instanceof Date || typeof cond !== 'object') {
    return comparable(value) === comparable(asDateIfNeeded(value, cond))
  }
  const ops = cond as Record<string, unknown>
  return Object.entries(ops).every(([op, arg]) => {
    const a = comparable(value) as number | string
    const b = comparable(asDateIfNeeded(value, arg)) as number | string
    switch (op) {
      case 'equals':
        return matchValue(value, arg)
      case 'not':
        return !matchValue(value, arg)
      case 'in':
        return (arg as unknown[]).some((x) => matchValue(value, x))
      case 'notIn':
        return !(arg as unknown[]).some((x) => matchValue(value, x))
      case 'lt':
        return value != null && a < b
      case 'lte':
        return value != null && a <= b
      case 'gt':
        return value != null && a > b
      case 'gte':
        return value != null && a >= b
      case 'mode':
        return true
      default:
        throw new Error(`Fake prisma: unsupported filter ${op}`)
    }
  })
}

const related = (table: TableName, row: Row, key: string) => {
  const rel = relations[table][key]
  const rows = tables[rel.table].filter(
    (r) => comparable(r[rel.foreign]) === comparable(row[rel.local])
  )
  return rel.many ? rows : (rows[0] ?? null)
}

const matches = (table: TableName, row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([key, cond]) => {
    if (key === 'AND')
      return ([] as Row[]).concat(cond).every((w) => matches(table, row, w))
    if (key === 'OR') return (cond as Row[]).some((w) => matches(table, row, w))
    if (key === 'NOT')
      return !([] as Row[]).concat(cond).every((w) => matches(table, row, w))
    const rel = relations[table][key]
    if (rel) {
      const target = related(table, row, key)
      if (rel.many) {
        const list = target as Row[]
        const c = cond as Row
        if (c.some) return list.some((r) => matches(rel.table, r, c.some))
        if (c.every) return list.every((r) => matches(rel.table, r, c.every))
        if (c.none) return !list.some((r) => matches(rel.table, r, c.none))
        return true
      }
      if (cond === null) return target === null
      const c = cond as Row
      if ('is' in c)
        return c.is === null
          ? target === null
          : target !== null && matches(rel.table, target as Row, c.is)
      if ('isNot' in c)
        return c.isNot === null
          ? target !== null
          : target === null || !matches(rel.table, target as Row, c.isNot)
      return target !== null && matches(rel.table, target as Row, c)
    }
    return matchValue(row[key], cond)
  })

const shape = (table: TableName, row: Row, args: Row = {}): Row => {
  const out = clone(row)
  const wanted = { ...(args.include ?? {}), ...(args.select ?? {}) }
  for (const [key, spec] of Object.entries(wanted)) {
    const rel = relations[table][key]
    if (!rel || !spec) continue
    const nested = typeof spec === 'object' ? (spec as Row) : {}
    const target = related(table, row, key)
    out[key] = rel.many
      ? (target as Row[])
          .filter((r) => matches(rel.table, r, nested.where))
          .map((r) => shape(rel.table, r, nested))
      : target && shape(rel.table, target as Row, nested)
  }
  return out
}

const sortRows = (rows: Row[], orderBy?: Row | Row[]) => {
  const keys = ([] as Row[]).concat(orderBy ?? [])
  return [...rows].sort((x, y) => {
    for (const key of keys) {
      const [field, dir] = Object.entries(key)[0]
      const a = comparable(x[field]) ?? -Infinity
      const b = comparable(y[field]) ?? -Infinity
      if (a < b) return dir === 'desc' ? 1 : -1
      if (a > b) return dir === 'desc' ? -1 : 1
    }
    return 0
  })
}

const applyData = (table: TableName, row: Row, data: Row) => {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue
    const rel = relations[table][key]
    if (rel && !rel.many) {
      const v = value as Row
      if (v.connect) row[rel.local] = v.connect.id
      if (v.disconnect) row[rel.local] = null
      continue
    }
    const v =
      value && typeof value === 'object' && 'set' in (value as Row)
        ? (value as Row).set
        : value
    row[key] = normalize(key, v)
  }
}

const findAll = (table: TableName, args: Row = {}) =>
  sortRows(
    tables[table].filter((r) => matches(table, r, args.where)),
    args.orderBy
  )

const model = (table: TableName) => ({
  findUnique: jest.fn(async (args: Row) => {
    const row = findAll(table, args)[0]
    return row ? shape(table, row, args) : null
  }),
  findUniqueOrThrow: jest.fn(async (args: Row) => {
    const row = findAll(table, args)[0]
    if (!row) throw prismaError('P2025')
    return shape(table, row, args)
  }),
  findFirst: jest.fn(async (args: Row = {}) => {
    const row = findAll(table, args)[0]
    return row ? shape(table, row, args) : null
  }),
  findFirstOrThrow: jest.fn(async (args: Row = {}) => {
    const row = findAll(table, args)[0]
    if (!row) throw prismaError('P2025')
    return shape(table, row, args)
  }),
  findMany: jest.fn(async (args: Row = {}) =>
    findAll(table, args)
      .slice(0, args.take ?? undefined)
      .map((r) => shape(table, r, args))
  ),
  count: jest.fn(async (args: Row = {}) => findAll(table, args).length),
  create: jest.fn(async (args: Row) => {
    writes++
    const row: Row = { id: nextId(), createdAt: now, updatedAt: now }
    applyData(table, row, args.data)
    if (
      (table === 'componentInstallations' || table === 'componentEvents') &&
      !tables.components.some(
        (c) => comparable(c.id) === comparable(row.componentId)
      )
    ) {
      throw prismaError('P2003')
    }
    if (table === 'componentInstallations') {
      row.deinstallationDate ??= null
      row.orderNumber ??= null
      row.spaceId ??= null
    }
    if (table === 'componentEvents') {
      row.sourceId ??= null
      row.relatedComponentId ??= null
      row.note ??= null
      if (onEventCreate) {
        const race = onEventCreate
        onEventCreate = undefined
        race()
        throw prismaError('P2002')
      }
      const twin = tables.componentEvents.find(
        (e) =>
          row.sourceId !== null &&
          comparable(e.componentId) === comparable(row.componentId) &&
          e.eventType === row.eventType &&
          e.sourceType === row.sourceType &&
          comparable(e.sourceId) === comparable(row.sourceId)
      )
      if (twin) throw prismaError('P2002')
    }
    tables[table].push(row)
    return shape(table, row, args)
  }),
  update: jest.fn(async (args: Row) => {
    writes++
    const row = findAll(table, args)[0]
    if (!row) throw prismaError('P2025')
    applyData(table, row, args.data)
    row.updatedAt = now
    return shape(table, row, args)
  }),
  updateMany: jest.fn(async (args: Row) => {
    writes++
    const rows = findAll(table, args)
    rows.forEach((row) => {
      applyData(table, row, args.data)
      row.updatedAt = now
    })
    return { count: rows.length }
  }),
  delete: jest.fn(async () => {
    throw new Error('Fake prisma: a renewal must not delete rows')
  }),
  deleteMany: jest.fn(async () => {
    throw new Error('Fake prisma: a renewal must not delete rows')
  }),
})

const rawRows = async (...args: unknown[]) => {
  const first = args[0] as Row | undefined
  const values: unknown[] =
    first && Array.isArray(first.values) ? first.values : args.slice(1)
  const ids = values.map(comparable)
  return Object.values(tables)
    .flat()
    .filter((r) => ids.includes(comparable(r.id)))
    .map((r) => ({ id: r.id }))
}

const fakePrisma: Row = {
  components: model('components'),
  componentInstallations: model('componentInstallations'),
  componentEvents: model('componentEvents'),
  componentSubtypes: model('componentSubtypes'),
  componentModels: model('componentModels'),
  componentTypes: model('componentTypes'),
  $queryRaw: jest.fn(rawRows),
  $queryRawUnsafe: jest.fn(rawRows),
  $executeRaw: jest.fn(async () => 0),
  $executeRawUnsafe: jest.fn(async () => 0),
  $transaction: jest.fn(async (arg: unknown) => {
    if (Array.isArray(arg)) return Promise.all(arg)
    const snapshot = clone(tables)
    concurrentRows = []
    try {
      return await (arg as (tx: unknown) => Promise<unknown>)(prisma)
    } catch (err) {
      tables = snapshot
      concurrentRows.forEach(({ table, row }) => {
        const i = tables[table].findIndex((r) => r.id === row.id)
        if (i >= 0) tables[table][i] = row
        else tables[table].push(row)
      })
      throw err
    }
  }),
}
Object.assign(prisma, fakePrisma)

const commitConcurrently = (table: TableName, row: Row) => {
  const i = tables[table].findIndex((r) => r.id === row.id)
  if (i >= 0) tables[table][i] = row
  else tables[table].push(row)
  concurrentRows.push({ table, row: clone(row) })
}

// ---- Seed data ----

const timestamps = {
  createdAt: new Date('2020-01-01T00:00:00.000Z'),
  updatedAt: new Date('2020-01-01T00:00:00.000Z'),
}
const surfaceTypeId = '00000000-0000-0000-0002-000000000001'
const otherTypeId = '00000000-0000-0000-0002-000000000002'
const subtypeId = '00000000-0000-0000-0003-000000000001'
const sameTypeSubtypeId = '00000000-0000-0000-0003-000000000002'
const otherTypeSubtypeId = '00000000-0000-0000-0003-000000000003'
const modelId = '00000000-0000-0000-0005-000000000001'
const componentId = '00000000-0000-0000-0004-000000000001'
const unknownComponentId = '00000000-0000-0000-0004-000000000099'
const closedInstallationId = '00000000-0000-0000-0007-000000000001'
const activeInstallationId = '00000000-0000-0000-0007-000000000002'

const seed = (): Tables => {
  const type = (id: string) => ({
    ...factory.type.build(),
    id,
    ...timestamps,
  })
  const subtype = (id: string, typeId: string) => ({
    ...factory.subtype.build({ typeId }),
    id,
    ...timestamps,
  })
  const installation = (
    id: string,
    installationDate: string,
    deinstallationDate: string | null
  ) => ({
    ...factory.installation.build({ componentId }),
    id,
    spaceId: 'ROOM-000042',
    spaceType: 'OBJECT',
    installationDate: new Date(installationDate),
    deinstallationDate: deinstallationDate && new Date(deinstallationDate),
    orderNumber: null,
    cost: 1000,
    ...timestamps,
  })

  return {
    componentTypes: [type(surfaceTypeId), type(otherTypeId)],
    componentSubtypes: [
      subtype(subtypeId, surfaceTypeId),
      subtype(sameTypeSubtypeId, surfaceTypeId),
      subtype(otherTypeSubtypeId, otherTypeId),
    ],
    componentModels: [
      {
        ...factory.model.build({ componentSubtypeId: subtypeId }),
        id: modelId,
        technicalSpecification: null,
        installationInstructions: null,
        dimensions: null,
        coclassCode: null,
        ...timestamps,
      },
    ],
    components: [
      {
        ...factory.component.build({ subtypeId, modelId }),
        id: componentId,
        ncsCode: 'S 0502-Y',
        specifications: null,
        additionalInformation: null,
        warrantyStartDate: null,
        lastInspectionDate: null,
        ...timestamps,
      },
    ],
    componentInstallations: [
      installation(closedInstallationId, '2015-01-01', '2020-01-01'),
      installation(activeInstallationId, '2020-01-01', null),
    ],
    componentEvents: [],
  }
}

const renewal = {
  occurredAt: '2026-11-20',
  sourceType: 'WORK_ORDER' as const,
  sourceId: 'OD-42',
  actor: 'jdoe',
  note: 'Målat om väggen',
}

const replacementComponentId = '00000000-0000-0000-0004-000000000002'

// The REPLACED row a replacement (Utbytt) leaves on the old component: same
// idempotency key as a renewal, but relatedComponentId points at the new one.
const storedReplacement = (sourceId: string) => ({
  id: '00000000-0000-0000-0006-000000000020',
  componentId,
  eventType: 'REPLACED',
  occurredAt: new Date('2026-11-01'),
  sourceType: 'WORK_ORDER',
  sourceId,
  relatedComponentId: replacementComponentId,
  actor: 'jdoe',
  note: null,
  createdAt: now,
})

// A replacement closes the old component's active installation.
const seedStoredReplacement = (sourceId: string) => {
  installationById(activeInstallationId)!.deinstallationDate = new Date(
    '2026-11-01'
  )
  tables.componentEvents.push(storedReplacement(sourceId))
}

const component = () => tables.components[0]
const installationById = (id: string) =>
  tables.componentInstallations.find((i) => i.id === id)
const newInstallations = () =>
  tables.componentInstallations.filter(
    (i) => i.id !== closedInstallationId && i.id !== activeInstallationId
  )

beforeEach(() => {
  tables = seed()
  idSequence = 0
  writes = 0
  onEventCreate = undefined
  concurrentRows = []
})

describe('renewComponent', () => {
  it('closes the active installation, opens a new one and records one REPLACED event', async () => {
    const result = await renewComponent(componentId, renewal)

    expect(newInstallations()).toHaveLength(1)
    const [opened] = newInstallations()
    expect(result).toEqual({
      created: true,
      event: expect.objectContaining({
        componentId,
        eventType: 'REPLACED',
        occurredAt: new Date('2026-11-20'),
        sourceType: 'WORK_ORDER',
        sourceId: 'OD-42',
        relatedComponentId: null,
        actor: 'jdoe',
        note: 'Målat om väggen',
      }),
      installationId: opened.id,
    })
    expect(installationById(activeInstallationId)).toMatchObject({
      installationDate: new Date('2020-01-01'),
      deinstallationDate: new Date('2026-11-20'),
    })
    expect(installationById(closedInstallationId)).toMatchObject({
      deinstallationDate: new Date('2020-01-01'),
    })
    expect(opened).toMatchObject({
      componentId,
      spaceId: 'ROOM-000042',
      spaceType: 'OBJECT',
      installationDate: new Date('2026-11-20'),
      deinstallationDate: null,
      orderNumber: 'OD-42',
      cost: 0,
    })
    expect(tables.componentEvents).toHaveLength(1)
    expect(tables.componentEvents[0]).toMatchObject({
      eventType: 'REPLACED',
      relatedComponentId: null,
    })
    expect(component()).toMatchObject({
      ncsCode: 'S 0502-Y',
      subtypeId,
      modelId,
    })
  })

  it('returns the stored event and writes nothing when the renewal is repeated', async () => {
    const first = await renewComponent(componentId, renewal)
    const before = clone(tables)
    writes = 0

    const second = await renewComponent(componentId, renewal)

    expect(second).toEqual({
      created: false,
      event: expect.objectContaining({
        id: (first as { event: { id: string } }).event.id,
        eventType: 'REPLACED',
      }),
      installationId: (first as { installationId: string }).installationId,
    })
    expect(writes).toBe(0)
    expect(tables).toEqual(before)
    expect(tables.componentInstallations).toHaveLength(3)
    expect(tables.componentEvents).toHaveLength(1)
  })

  it('sets the colour code when one is given', async () => {
    await renewComponent(componentId, { ...renewal, ncsCode: 'S 1002-Y' })

    expect(component().ncsCode).toBe('S 1002-Y')
  })

  it.each([
    ['omitted', {}],
    ['null', { ncsCode: null }],
  ])('keeps the colour code when ncsCode is %s', async (_, extra) => {
    await renewComponent(componentId, { ...renewal, ...extra })

    expect(component().ncsCode).toBe('S 0502-Y')
    expect(newInstallations()).toHaveLength(1)
  })

  it('moves the component to another subtype of the same type and drops the old subtype model', async () => {
    const result = await renewComponent(componentId, {
      ...renewal,
      subtypeId: sameTypeSubtypeId,
    })

    expect(result).toMatchObject({ created: true })
    expect(component()).toMatchObject({
      subtypeId: sameTypeSubtypeId,
      modelId: null,
    })
  })

  it('keeps subtype and model when the given subtype is the current one', async () => {
    await renewComponent(componentId, { ...renewal, subtypeId })

    expect(component()).toMatchObject({ subtypeId, modelId })
  })

  it('refuses a subtype of another type and writes nothing', async () => {
    const before = clone(tables)

    const result = await renewComponent(componentId, {
      ...renewal,
      subtypeId: otherTypeSubtypeId,
    })

    expect(result).toEqual({ error: 'subtype-other-type' })
    expect(tables).toEqual(before)
  })

  it('refuses a component without an active installation and writes nothing', async () => {
    tables.componentInstallations = tables.componentInstallations.filter(
      (i) => i.id !== activeInstallationId
    )
    const before = clone(tables)

    const result = await renewComponent(componentId, renewal)

    expect(result).toEqual({ error: 'no-active-installation' })
    expect(tables).toEqual(before)
  })

  it('refuses a date before the active installation date and writes nothing', async () => {
    const before = clone(tables)

    const result = await renewComponent(componentId, {
      ...renewal,
      occurredAt: '2019-12-31',
    })

    expect(result).toEqual({ error: 'date-before-installation' })
    expect(tables).toEqual(before)
  })

  it('returns the stored event when a concurrent renewal wins the unique index', async () => {
    const twinInstallationId = '00000000-0000-0000-0007-000000000003'
    const twinEventId = '00000000-0000-0000-0006-000000000001'
    onEventCreate = () => {
      commitConcurrently('componentInstallations', {
        ...clone(installationById(activeInstallationId)!),
        deinstallationDate: new Date('2026-11-20'),
      })
      commitConcurrently('componentInstallations', {
        ...clone(installationById(activeInstallationId)!),
        id: twinInstallationId,
        installationDate: new Date('2026-11-20'),
        deinstallationDate: null,
        orderNumber: 'OD-42',
        cost: 0,
      })
      commitConcurrently('componentEvents', {
        id: twinEventId,
        componentId,
        eventType: 'REPLACED',
        occurredAt: new Date('2026-11-20'),
        sourceType: 'WORK_ORDER',
        sourceId: 'OD-42',
        relatedComponentId: null,
        actor: 'jdoe',
        note: 'Målat om väggen',
        createdAt: now,
      })
    }

    const result = await renewComponent(componentId, renewal)

    expect(result).toEqual({
      created: false,
      event: expect.objectContaining({ id: twinEventId }),
      installationId: twinInstallationId,
    })
    expect(tables.componentEvents).toHaveLength(1)
    expect(tables.componentInstallations).toHaveLength(3)
  })

  it('refuses a renewal after a replacement on the same work order and writes nothing', async () => {
    seedStoredReplacement('OD-42')
    const before = clone(tables)

    const result = await renewComponent(componentId, renewal)

    expect(result).toEqual({ error: 'conflicting-event' })
    expect(tables).toEqual(before)
  })

  it('refuses when a concurrent replacement for the same work order wins the unique index', async () => {
    onEventCreate = () => {
      commitConcurrently('componentEvents', storedReplacement('OD-42'))
    }

    const result = await renewComponent(componentId, renewal)

    expect(result).toEqual({ error: 'conflicting-event' })
    expect(installationById(activeInstallationId)!.deinstallationDate).toBe(
      null
    )
    expect(tables.componentEvents).toHaveLength(1)
    expect(newInstallations()).toHaveLength(0)
  })
})

describe('POST /components/:id/renewals', () => {
  const app = new Koa()
  const router = new KoaRouter()
  componentEventRoutes(router)
  app.use(bodyParser())
  app.use(router.routes())

  const post = (body: object, id = componentId) =>
    request(app.callback()).post(`/components/${id}/renewals`).send(body)

  it('returns 201 with the REPLACED event and the new installation id', async () => {
    const res = await post({ ...renewal, ncsCode: 'S 1002-Y' })

    expect(res.status).toBe(201)
    expect(newInstallations()).toHaveLength(1)
    expect(res.body.content).toEqual({
      event: expect.objectContaining({
        componentId,
        eventType: 'REPLACED',
        occurredAt: '2026-11-20',
        sourceId: 'OD-42',
        relatedComponentId: null,
      }),
      installationId: newInstallations()[0].id,
    })
    expect(component().ncsCode).toBe('S 1002-Y')
  })

  it('returns 200 with the same event when the renewal is repeated', async () => {
    const first = await post(renewal)

    const second = await post(renewal)

    expect(first.status).toBe(201)
    expect(second.status).toBe(200)
    expect(second.body.content.event.id).toBe(first.body.content.event.id)
    expect(tables.componentEvents).toHaveLength(1)
  })

  it('keeps the colour code when ncsCode is empty', async () => {
    const res = await post({ ...renewal, ncsCode: '' })

    expect(res.status).toBe(201)
    expect(component().ncsCode).toBe('S 0502-Y')
  })

  it('returns 404 JSON for an unknown component', async () => {
    const res = await post(renewal, unknownComponentId)

    expect(res.status).toBe(404)
    expect(res.type).toBe('application/json')
    expect(res.body.error).toEqual(expect.any(String))
    expect(tables.componentEvents).toHaveLength(0)
  })

  it('returns 400 JSON naming the case for a subtype of another type', async () => {
    const before = clone(tables)

    const res = await post({ ...renewal, subtypeId: otherTypeSubtypeId })

    expect(res.status).toBe(400)
    expect(res.type).toBe('application/json')
    expect(res.body.error).toMatch(/type/i)
    expect(tables).toEqual(before)
  })

  it('returns 400 JSON for a date before the active installation', async () => {
    const res = await post({ ...renewal, occurredAt: '2019-12-31' })

    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/install/i)
  })

  it('returns 409 JSON conflicting-event after a replacement on the same work order and writes nothing', async () => {
    seedStoredReplacement('OD-42')
    const before = clone(tables)

    const res = await post(renewal)

    expect(res.status).toBe(409)
    expect(res.type).toBe('application/json')
    expect(res.body.error).toMatch(/^conflicting-event/)
    expect(tables).toEqual(before)
  })

  it('returns 400 for a 16 character colour code and writes nothing', async () => {
    const before = clone(tables)

    const res = await post({ ...renewal, ncsCode: 'S 1002-Y90R-EXTR' })

    expect(res.status).toBe(400)
    expect(tables).toEqual(before)
  })

  it('returns 400 for an invalid component id', async () => {
    const res = await post(renewal, 'not-a-uuid')

    expect(res.status).toBe(400)
  })
})
