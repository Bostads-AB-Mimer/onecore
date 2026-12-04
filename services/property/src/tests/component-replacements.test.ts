jest.mock('../adapters/db', () => ({ prisma: {} }))

import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-body'
import request from 'supertest'
import { prisma } from '../adapters/db'
import { replaceComponent } from '../adapters/component-event-adapter'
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
// Runs once, just before the next installation close, to commit a concurrent
// close the way another transaction would.
let onInstallationClose: (() => void) | undefined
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

const runInstallationCloseRace = (table: TableName) => {
  if (table !== 'componentInstallations' || !onInstallationClose) return
  const race = onInstallationClose
  onInstallationClose = undefined
  race()
}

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
    runInstallationCloseRace(table)
    const row = findAll(table, args)[0]
    if (!row) throw prismaError('P2025')
    applyData(table, row, args.data)
    row.updatedAt = now
    return shape(table, row, args)
  }),
  updateMany: jest.fn(async (args: Row) => {
    writes++
    runInstallationCloseRace(table)
    const rows = findAll(table, args)
    rows.forEach((row) => {
      applyData(table, row, args.data)
      row.updatedAt = now
    })
    return { count: rows.length }
  }),
  delete: jest.fn(async () => {
    throw new Error('Fake prisma: a replacement must not delete rows')
  }),
  deleteMany: jest.fn(async () => {
    throw new Error('Fake prisma: a replacement must not delete rows')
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
const typeId = '00000000-0000-0000-0002-000000000001'
const subtypeId = '00000000-0000-0000-0003-000000000001'
const otherSubtypeId = '00000000-0000-0000-0003-000000000002'
const oldModelId = '00000000-0000-0000-0005-000000000001'
const replacementModelId = '00000000-0000-0000-0005-000000000002'
const otherSubtypeModelId = '00000000-0000-0000-0005-000000000003'
const unknownModelId = '00000000-0000-0000-0005-000000000099'
const componentId = '00000000-0000-0000-0004-000000000001'
const unknownComponentId = '00000000-0000-0000-0004-000000000099'
const closedInstallationId = '00000000-0000-0000-0007-000000000001'
const activeInstallationId = '00000000-0000-0000-0007-000000000002'

// Values the new component must take from the chosen model and the subtype;
// all differ from the old component's own values.
const replacementModel = {
  currentPrice: 7450,
  currentInstallPrice: 850,
  warrantyMonths: 36,
}
const subtypeValues = { economicLifespan: 12, depreciationPrice: 6200 }

const seed = (): Tables => {
  const subtype = (id: string) => ({
    ...factory.subtype.build({ typeId }),
    id,
    ...subtypeValues,
    ...timestamps,
  })
  const componentModel = (
    id: string,
    componentSubtypeId: string,
    prices: Row = {}
  ) => ({
    ...factory.model.build({ componentSubtypeId }),
    id,
    ...prices,
    technicalSpecification: null,
    installationInstructions: null,
    dimensions: null,
    coclassCode: null,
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
    componentTypes: [{ ...factory.type.build(), id: typeId, ...timestamps }],
    componentSubtypes: [subtype(subtypeId), subtype(otherSubtypeId)],
    componentModels: [
      componentModel(oldModelId, subtypeId),
      componentModel(replacementModelId, subtypeId, replacementModel),
      componentModel(otherSubtypeModelId, otherSubtypeId),
    ],
    components: [
      {
        ...factory.component.build({ subtypeId, modelId: oldModelId }),
        id: componentId,
        serialNumber: 'SN-OLD-1',
        ncsCode: 'S 0502-Y',
        condition: 'GOOD',
        specifications: null,
        additionalInformation: null,
        warrantyStartDate: new Date('2020-01-01'),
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

const replacement = {
  installationDate: '2026-11-20',
  sourceType: 'WORK_ORDER' as const,
  sourceId: 'OD-42',
  actor: 'jdoe',
  modelId: replacementModelId,
  serialNumber: 'SN-NEW-1',
}

type ReplaceResult = Awaited<ReturnType<typeof replaceComponent>>

const applied = (result: ReplaceResult) => {
  if ('error' in result) {
    throw new Error(`Expected a replacement, got ${result.error}`)
  }
  return result
}

const oldComponent = () => tables.components.find((c) => c.id === componentId)
const newComponents = () =>
  tables.components.filter((c) => c.id !== componentId)
const installationById = (id: string) =>
  tables.componentInstallations.find((i) => i.id === id)
const newInstallations = () =>
  tables.componentInstallations.filter(
    (i) => i.id !== closedInstallationId && i.id !== activeInstallationId
  )

const storedRenewal = (sourceId: string) => ({
  id: '00000000-0000-0000-0006-000000000010',
  componentId,
  eventType: 'REPLACED',
  occurredAt: new Date('2026-11-01'),
  sourceType: 'WORK_ORDER',
  sourceId,
  relatedComponentId: null,
  actor: 'jdoe',
  note: null,
  createdAt: now,
})

beforeEach(() => {
  tables = seed()
  idSequence = 0
  writes = 0
  onEventCreate = undefined
  onInstallationClose = undefined
  concurrentRows = []
})

describe('replaceComponent', () => {
  it('closes the old active installation on the date and leaves the older one and the old status alone', async () => {
    applied(await replaceComponent(componentId, replacement))

    expect(installationById(activeInstallationId)).toMatchObject({
      componentId,
      installationDate: new Date('2020-01-01'),
      deinstallationDate: new Date('2026-11-20'),
    })
    expect(installationById(closedInstallationId)).toMatchObject({
      installationDate: new Date('2015-01-01'),
      deinstallationDate: new Date('2020-01-01'),
    })
    expect(oldComponent()).toMatchObject({
      status: 'ACTIVE',
      subtypeId,
      modelId: oldModelId,
      serialNumber: 'SN-OLD-1',
    })
  })

  it('creates one new component with the old subtype, the given model and values from model and subtype', async () => {
    const result = applied(await replaceComponent(componentId, replacement))

    expect(newComponents()).toHaveLength(1)
    const [created] = newComponents()
    expect(created).toMatchObject({
      id: result.component.id,
      subtypeId,
      modelId: replacementModelId,
      serialNumber: 'SN-NEW-1',
      status: 'ACTIVE',
      quantity: 1,
      condition: null,
      ncsCode: null,
      warrantyMonths: 36,
      priceAtPurchase: 7450,
      economicLifespan: 12,
      depreciationPriceAtPurchase: 6200,
      warrantyStartDate: new Date('2026-11-20'),
    })
  })

  it('installs the new component in the same space from the date with the work order as order number', async () => {
    const result = applied(await replaceComponent(componentId, replacement))

    expect(newInstallations()).toHaveLength(1)
    const [opened] = newInstallations()
    expect(result.installationId).toBe(opened.id)
    expect(opened).toMatchObject({
      componentId: result.component.id,
      spaceId: 'ROOM-000042',
      spaceType: 'OBJECT',
      installationDate: new Date('2026-11-20'),
      deinstallationDate: null,
      orderNumber: 'OD-42',
      cost: 850,
    })
  })

  it('records a REPLACED and an INSTALLED event linking the two components', async () => {
    const result = applied(await replaceComponent(componentId, replacement))
    const newId = newComponents()[0].id

    expect(tables.componentEvents).toHaveLength(2)
    const replaced = tables.componentEvents.find(
      (e) => e.eventType === 'REPLACED'
    )
    const installed = tables.componentEvents.find(
      (e) => e.eventType === 'INSTALLED'
    )
    expect(replaced).toMatchObject({
      componentId,
      relatedComponentId: newId,
      occurredAt: new Date('2026-11-20'),
      sourceType: 'WORK_ORDER',
      sourceId: 'OD-42',
      actor: 'jdoe',
      note: null,
    })
    expect(installed).toMatchObject({
      componentId: newId,
      relatedComponentId: componentId,
      occurredAt: new Date('2026-11-20'),
      sourceType: 'WORK_ORDER',
      sourceId: 'OD-42',
      actor: 'jdoe',
      note: null,
    })
    expect(result.alreadyApplied).toBe(false)
    expect(result.component.id).toBe(newId)
    expect(result.replaced.id).toBe(replaced!.id)
    expect(result.installed.id).toBe(installed!.id)
  })

  it('returns the stored replacement and writes nothing when repeated', async () => {
    const first = applied(await replaceComponent(componentId, replacement))
    const before = clone(tables)
    writes = 0

    const second = applied(await replaceComponent(componentId, replacement))

    expect(second.alreadyApplied).toBe(true)
    expect(second.component.id).toBe(first.component.id)
    expect(second.installationId).toBe(first.installationId)
    expect(second.replaced.id).toBe(first.replaced.id)
    expect(second.installed.id).toBe(first.installed.id)
    expect(writes).toBe(0)
    expect(tables).toEqual(before)
  })

  it('refuses when a renewal (REPLACED without related component) exists for the same work order', async () => {
    tables.componentEvents.push(storedRenewal('OD-42'))
    const before = clone(tables)

    const result = await replaceComponent(componentId, replacement)

    expect(result).toEqual({ error: 'conflicting-event' })
    expect(writes).toBe(0)
    expect(tables).toEqual(before)
  })

  it('goes ahead when a renewal exists for another work order', async () => {
    tables.componentEvents.push(storedRenewal('OD-41'))

    const result = applied(await replaceComponent(componentId, replacement))

    expect(result.alreadyApplied).toBe(false)
    expect(newComponents()).toHaveLength(1)
    expect(tables.componentEvents).toHaveLength(3)
  })

  it('refuses an unknown model and writes nothing', async () => {
    const before = clone(tables)

    const result = await replaceComponent(componentId, {
      ...replacement,
      modelId: unknownModelId,
    })

    expect(result).toEqual({ error: 'model-not-found' })
    expect(tables).toEqual(before)
  })

  it('refuses a model of another subtype and writes nothing', async () => {
    const before = clone(tables)

    const result = await replaceComponent(componentId, {
      ...replacement,
      modelId: otherSubtypeModelId,
    })

    expect(result).toEqual({ error: 'model-subtype-mismatch' })
    expect(tables).toEqual(before)
  })

  it('refuses a component without an active installation and writes nothing', async () => {
    tables.componentInstallations = tables.componentInstallations.filter(
      (i) => i.id !== activeInstallationId
    )
    const before = clone(tables)

    const result = await replaceComponent(componentId, replacement)

    expect(result).toEqual({ error: 'no-active-installation' })
    expect(tables).toEqual(before)
  })

  it('refuses a date one day before the active installation and writes nothing', async () => {
    const before = clone(tables)

    const result = await replaceComponent(componentId, {
      ...replacement,
      installationDate: '2019-12-31',
    })

    expect(result).toEqual({ error: 'date-before-installation' })
    expect(tables).toEqual(before)
  })

  it('accepts a date equal to the active installation date', async () => {
    const result = applied(
      await replaceComponent(componentId, {
        ...replacement,
        installationDate: '2020-01-01',
      })
    )

    expect(result.alreadyApplied).toBe(false)
    expect(installationById(activeInstallationId)).toMatchObject({
      deinstallationDate: new Date('2020-01-01'),
    })
    expect(newInstallations()[0]).toMatchObject({
      installationDate: new Date('2020-01-01'),
    })
  })

  it('stores a null serial number when none is given', async () => {
    const { serialNumber: _omitted, ...withoutSerial } = replacement

    applied(await replaceComponent(componentId, withoutSerial))

    expect(newComponents()).toHaveLength(1)
    expect(newComponents()[0].serialNumber).toBeNull()
  })

  const twinComponentId = '00000000-0000-0000-0004-000000000002'
  const twinInstallationId = '00000000-0000-0000-0007-000000000003'
  const twinReplacedId = '00000000-0000-0000-0006-000000000001'
  const twinInstalledId = '00000000-0000-0000-0006-000000000002'

  // Everything an identical request would have committed
  const commitTwinReplacement = () => {
    commitConcurrently('componentInstallations', {
      ...clone(installationById(activeInstallationId)!),
      deinstallationDate: new Date('2026-11-20'),
    })
    commitConcurrently('components', {
      ...clone(oldComponent()!),
      id: twinComponentId,
      modelId: replacementModelId,
      serialNumber: 'SN-NEW-1',
      condition: null,
      ncsCode: null,
      warrantyMonths: 36,
      priceAtPurchase: 7450,
      economicLifespan: 12,
      depreciationPriceAtPurchase: 6200,
      warrantyStartDate: new Date('2026-11-20'),
    })
    commitConcurrently('componentInstallations', {
      ...clone(installationById(activeInstallationId)!),
      id: twinInstallationId,
      componentId: twinComponentId,
      installationDate: new Date('2026-11-20'),
      deinstallationDate: null,
      orderNumber: 'OD-42',
      cost: 850,
    })
    const twinEvent = {
      occurredAt: new Date('2026-11-20'),
      sourceType: 'WORK_ORDER',
      sourceId: 'OD-42',
      actor: 'jdoe',
      note: null,
      createdAt: now,
    }
    commitConcurrently('componentEvents', {
      ...twinEvent,
      id: twinReplacedId,
      componentId,
      eventType: 'REPLACED',
      relatedComponentId: twinComponentId,
    })
    commitConcurrently('componentEvents', {
      ...twinEvent,
      id: twinInstalledId,
      componentId: twinComponentId,
      eventType: 'INSTALLED',
      relatedComponentId: componentId,
    })
  }

  it.each([
    [
      'wins the unique index',
      () => {
        onEventCreate = commitTwinReplacement
      },
    ],
    [
      'closes the installation first',
      () => {
        onInstallationClose = commitTwinReplacement
      },
    ],
  ])(
    'returns the stored replacement when a concurrent replacement %s',
    async (_, arrangeRace) => {
      arrangeRace()

      const result = applied(await replaceComponent(componentId, replacement))

      expect(result.alreadyApplied).toBe(true)
      expect(result.component.id).toBe(twinComponentId)
      expect(result.installationId).toBe(twinInstallationId)
      expect(result.replaced.id).toBe(twinReplacedId)
      expect(result.installed.id).toBe(twinInstalledId)
      expect(newComponents().map((c) => c.id)).toEqual([twinComponentId])
      expect(newInstallations().map((i) => i.id)).toEqual([twinInstallationId])
      expect(tables.componentEvents).toHaveLength(2)
    }
  )

  it('refuses when a concurrent renewal for the same work order wins the unique index', async () => {
    onEventCreate = () => {
      commitConcurrently('componentEvents', storedRenewal('OD-42'))
    }

    const result = await replaceComponent(componentId, replacement)

    expect(result).toEqual({ error: 'conflicting-event' })
    expect(newComponents()).toHaveLength(0)
    expect(newInstallations()).toHaveLength(0)
    expect(installationById(activeInstallationId)!.deinstallationDate).toBe(
      null
    )
    expect(tables.componentEvents).toHaveLength(1)
  })

  it('refuses when the active installation is closed concurrently', async () => {
    onInstallationClose = () => {
      commitConcurrently('componentInstallations', {
        ...clone(installationById(activeInstallationId)!),
        deinstallationDate: new Date('2026-11-19'),
      })
    }

    const result = await replaceComponent(componentId, replacement)

    expect(result).toEqual({ error: 'no-active-installation' })
    expect(newComponents()).toHaveLength(0)
    expect(newInstallations()).toHaveLength(0)
    expect(tables.componentEvents).toHaveLength(0)
    expect(installationById(activeInstallationId)!.deinstallationDate).toEqual(
      new Date('2026-11-19')
    )
  })
})

describe('POST /components/:id/replacements', () => {
  const app = new Koa()
  const router = new KoaRouter()
  componentEventRoutes(router)
  app.use(bodyParser())
  app.use(router.routes())

  const post = (body: object, id = componentId) =>
    request(app.callback()).post(`/components/${id}/replacements`).send(body)

  const refusal = (error: string) => ({
    error,
    reason: expect.stringMatching(/\S/),
  })

  it('returns 201 with the new component, both events and alreadyApplied false', async () => {
    const res = await post(replacement)

    expect(res.status).toBe(201)
    expect(newComponents()).toHaveLength(1)
    const newId = newComponents()[0].id
    expect(newId).not.toBe(componentId)
    expect(res.body.content).toMatchObject({
      component: {
        id: newId,
        subtypeId,
        modelId: replacementModelId,
        serialNumber: 'SN-NEW-1',
      },
      installationId: newInstallations()[0].id,
      events: {
        replaced: {
          componentId,
          eventType: 'REPLACED',
          relatedComponentId: newId,
          occurredAt: '2026-11-20',
          sourceId: 'OD-42',
        },
        installed: {
          componentId: newId,
          eventType: 'INSTALLED',
          relatedComponentId: componentId,
          occurredAt: '2026-11-20',
          sourceId: 'OD-42',
        },
      },
      alreadyApplied: false,
    })
  })

  it('returns 200 with the same replacement when the request is repeated', async () => {
    const first = await post(replacement)

    const second = await post(replacement)

    expect(first.status).toBe(201)
    expect(second.status).toBe(200)
    expect(second.body.content.alreadyApplied).toBe(true)
    expect(second.body.content.component.id).toBe(
      first.body.content.component.id
    )
    expect(second.body.content.events.replaced.id).toBe(
      first.body.content.events.replaced.id
    )
    expect(newComponents()).toHaveLength(1)
  })

  it('returns 404 component-not-found for an unknown component', async () => {
    const res = await post(replacement, unknownComponentId)

    expect(res.status).toBe(404)
    expect(res.body).toMatchObject(refusal('component-not-found'))
    expect(newComponents()).toHaveLength(0)
  })

  it('returns 404 model-not-found for an unknown model', async () => {
    const res = await post({ ...replacement, modelId: unknownModelId })

    expect(res.status).toBe(404)
    expect(res.body).toMatchObject(refusal('model-not-found'))
  })

  it('returns 404 no-active-installation when the component is not installed', async () => {
    tables.componentInstallations = tables.componentInstallations.filter(
      (i) => i.id !== activeInstallationId
    )

    const res = await post(replacement)

    expect(res.status).toBe(404)
    expect(res.body).toMatchObject(refusal('no-active-installation'))
  })

  it('returns 400 date-before-installation for a date before the active installation', async () => {
    const res = await post({ ...replacement, installationDate: '2019-12-31' })

    expect(res.status).toBe(400)
    expect(res.body).toMatchObject(refusal('date-before-installation'))
  })

  it('returns 400 model-subtype-mismatch for a model of another subtype', async () => {
    const res = await post({ ...replacement, modelId: otherSubtypeModelId })

    expect(res.status).toBe(400)
    expect(res.body).toMatchObject(refusal('model-subtype-mismatch'))
  })

  it('returns 409 conflicting-event when a renewal is stored for the same work order', async () => {
    tables.componentEvents.push(storedRenewal('OD-42'))

    const res = await post(replacement)

    expect(res.status).toBe(409)
    expect(res.body).toMatchObject(refusal('conflicting-event'))
    expect(newComponents()).toHaveLength(0)
  })

  it('returns 400 validation-error for an invalid component id', async () => {
    const res = await post(replacement, 'not-a-uuid')

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('validation-error')
  })

  it('returns 400 and writes nothing for a body without modelId', async () => {
    const { modelId: _omitted, ...withoutModel } = replacement
    const before = clone(tables)

    const res = await post(withoutModel)

    expect(res.status).toBe(400)
    expect(res.body.status).toBe('error with request body')
    expect(tables).toEqual(before)
  })

  it.each([
    ['sourceType INSPECTION', { sourceType: 'INSPECTION' }],
    ['installationDate 2026-13-01', { installationDate: '2026-13-01' }],
    ['an empty sourceId', { sourceId: '' }],
  ])('returns 400 for %s', async (_, override) => {
    const res = await post({ ...replacement, ...override })

    expect(res.status).toBe(400)
    expect(res.body.status).toBe('error with request body')
    expect(newComponents()).toHaveLength(0)
  })

  it('returns 201 with a null serial number when serialNumber is empty', async () => {
    const res = await post({ ...replacement, serialNumber: '' })

    expect(res.status).toBe(201)
    expect(res.body.content.component.serialNumber).toBeNull()
    expect(newComponents()[0].serialNumber).toBeNull()
  })
})
