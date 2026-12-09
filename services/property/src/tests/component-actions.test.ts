jest.mock('../adapters/db', () => ({
  prisma: {
    components: {
      findMany: jest.fn(),
    },
  },
}))

import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-body'
import request from 'supertest'
import { prisma } from '../adapters/db'
import {
  effectiveActions,
  sortActionNames,
} from '../adapters/component-action-adapter'
import { routes as componentActionRoutes } from '../routes/component-actions'

const doorId = 'aaaaaaaa-1111-4111-8111-111111111111'
const parquetId = 'bbbbbbbb-2222-4222-8222-222222222222'
const bareId = 'cccccccc-3333-4333-8333-333333333333'
const unknownId = 'dddddddd-4444-4444-8444-444444444444'
const kylId = 'ffffffff-6666-4666-8666-666666666666'
const smokeAlarmId = 'abababab-7777-4777-8777-777777777777'
const fireplaceId = 'cdcdcdcd-8888-4888-8888-888888888888'
const cabinetDoorsId = 'efefefef-9999-4999-8999-999999999999'

type ActionRow = { name: string; outcome: string }

const repaired = (name: string): ActionRow => ({ name, outcome: 'REPAIRED' })
const replaced = (name: string): ActionRow => ({ name, outcome: 'REPLACED' })

const componentRow = (
  id: string,
  subtypeActions: ActionRow[],
  typeActions: ActionRow[]
) => ({
  id,
  subtype: {
    actions: subtypeActions,
    componentType: { actions: typeActions },
  },
})

const doorTypeActions = [repaired('Reparation'), replaced('Byte')]
const doorEntry = {
  componentId: doorId,
  actions: ['Byte', 'Reparation'],
  actionOutcomes: [replaced('Byte'), repaired('Reparation')],
}

const app = new Koa()
const router = new KoaRouter()
componentActionRoutes(router)
app.use(bodyParser())
app.use(router.routes())

const findMany = prisma.components.findMany as jest.Mock

const get = (query: string) =>
  request(app.callback()).get(`/component-actions${query}`)

beforeEach(() => {
  jest.resetAllMocks()
  findMany.mockResolvedValue([])
})

describe('sortActionNames', () => {
  it('sorts by Swedish alphabet order', () => {
    expect(sortActionNames(['Öppning', 'Ändring', 'Åtgärd', 'Byte'])).toEqual([
      'Byte',
      'Åtgärd',
      'Ändring',
      'Öppning',
    ])
  })
})

describe('effectiveActions', () => {
  it('uses the type list sorted when the subtype has none', () => {
    expect(
      effectiveActions([], [repaired('Reparation'), replaced('Byte')])
    ).toEqual([replaced('Byte'), repaired('Reparation')])
  })

  it('uses the subtype list instead of the type list when it has rows', () => {
    expect(
      effectiveActions(
        [repaired('Slipning'), replaced('Läggning'), repaired('Reparation')],
        [replaced('Läggning'), repaired('Reparation')]
      )
    ).toEqual([
      replaced('Läggning'),
      repaired('Reparation'),
      repaired('Slipning'),
    ])
  })

  it('returns an empty list when neither type nor subtype has rows', () => {
    expect(effectiveActions([], [])).toEqual([])
  })
})

describe('GET /component-actions', () => {
  it('returns the type actions sorted for a door whose subtype has none', async () => {
    findMany.mockResolvedValueOnce([componentRow(doorId, [], doorTypeActions)])

    const res = await get(`?componentIds=${doorId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([doorEntry])
  })

  it('returns the subtype actions for parquet instead of the floor type actions', async () => {
    findMany.mockResolvedValueOnce([
      componentRow(
        parquetId,
        [repaired('Slipning'), replaced('Läggning'), repaired('Reparation')],
        [replaced('Läggning'), repaired('Reparation')]
      ),
    ])

    const res = await get(`?componentIds=${parquetId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      {
        componentId: parquetId,
        actions: ['Läggning', 'Reparation', 'Slipning'],
        actionOutcomes: [
          replaced('Läggning'),
          repaired('Reparation'),
          repaired('Slipning'),
        ],
      },
    ])
  })

  it('returns an empty list for a component whose type and subtype have no rows', async () => {
    findMany.mockResolvedValueOnce([componentRow(bareId, [], [])])

    const res = await get(`?componentIds=${bareId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      { componentId: bareId, actions: [], actionOutcomes: [] },
    ])
  })

  it('returns an unknown id with an empty list, in request order', async () => {
    findMany.mockResolvedValueOnce([componentRow(doorId, [], doorTypeActions)])

    const res = await get(`?componentIds=${unknownId},${doorId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      { componentId: unknownId, actions: [], actionOutcomes: [] },
      doorEntry,
    ])
  })

  it('returns one entry when the same id is asked for twice', async () => {
    findMany.mockResolvedValueOnce([componentRow(doorId, [], doorTypeActions)])

    const res = await get(`?componentIds=${doorId},${doorId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([doorEntry])
  })

  it.each([
    {
      component: 'Kyl',
      id: kylId,
      subtypeActions: [],
      typeActions: [
        replaced('Byte'),
        replaced('Installation'),
        repaired('Reparation'),
      ],
      actionOutcomes: [
        replaced('Byte'),
        replaced('Installation'),
        repaired('Reparation'),
      ],
    },
    {
      component: 'Brandvarnare',
      id: smokeAlarmId,
      subtypeActions: [],
      typeActions: [replaced('Byte'), replaced('Montering')],
      actionOutcomes: [replaced('Byte'), replaced('Montering')],
    },
    {
      component: 'Eldstad',
      id: fireplaceId,
      subtypeActions: [],
      typeActions: [
        repaired('Montering'),
        repaired('Sotning'),
        replaced('Byte'),
      ],
      actionOutcomes: [
        replaced('Byte'),
        repaired('Montering'),
        repaired('Sotning'),
      ],
    },
    {
      component: 'Köksluckor',
      id: cabinetDoorsId,
      subtypeActions: [],
      typeActions: [repaired('Byte enstaka lucka'), replaced('Byte')],
      actionOutcomes: [replaced('Byte'), repaired('Byte enstaka lucka')],
    },
    {
      component: 'a subtype whose Reparation replaces',
      id: parquetId,
      subtypeActions: [replaced('Reparation')],
      typeActions: [repaired('Reparation')],
      actionOutcomes: [replaced('Reparation')],
    },
  ])(
    'returns each action with its outcome for $component',
    async ({ id, subtypeActions, typeActions, actionOutcomes }) => {
      findMany.mockResolvedValueOnce([
        componentRow(id, subtypeActions, typeActions),
      ])

      const res = await get(`?componentIds=${id}`)

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([
        {
          componentId: id,
          actions: actionOutcomes.map((action) => action.name),
          actionOutcomes,
        },
      ])
    }
  )

  it('returns 500 when a stored outcome is not REPAIRED or REPLACED', async () => {
    findMany.mockResolvedValueOnce([
      componentRow(doorId, [], [{ name: 'Byte', outcome: 'NO_ACTION' }]),
    ])

    const res = await get(`?componentIds=${doorId}`)

    expect(res.status).toBe(500)
  })

  it('returns 400 when an id is not a uuid', async () => {
    const res = await get(`?componentIds=${doorId},not-a-uuid`)

    expect(res.status).toBe(400)
    expect(findMany).not.toHaveBeenCalled()
  })

  it('returns 400 when componentIds is missing', async () => {
    const res = await get('')

    expect(res.status).toBe(400)
    expect(findMany).not.toHaveBeenCalled()
  })

  it('returns 400 for more than 100 ids', async () => {
    const ids = Array.from(
      { length: 101 },
      (_, i) => `eeeeeeee-5555-4555-8555-${i.toString().padStart(12, '0')}`
    )

    const res = await get(`?componentIds=${ids.join(',')}`)

    expect(res.status).toBe(400)
    expect(findMany).not.toHaveBeenCalled()
  })
})
