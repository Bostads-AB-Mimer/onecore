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

const names = (list: string[]) => list.map((name) => ({ name }))

const componentRow = (
  id: string,
  subtypeActions: string[],
  typeActions: string[]
) => ({
  id,
  subtype: {
    actions: names(subtypeActions),
    componentType: { actions: names(typeActions) },
  },
})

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
    expect(effectiveActions([], ['Reparation', 'Byte'])).toEqual([
      'Byte',
      'Reparation',
    ])
  })

  it('uses the subtype list instead of the type list when it has rows', () => {
    expect(
      effectiveActions(
        ['Slipning', 'Läggning', 'Reparation'],
        ['Läggning', 'Reparation']
      )
    ).toEqual(['Läggning', 'Reparation', 'Slipning'])
  })

  it('returns an empty list when neither type nor subtype has rows', () => {
    expect(effectiveActions([], [])).toEqual([])
  })
})

describe('GET /component-actions', () => {
  it('returns the type actions sorted for a door whose subtype has none', async () => {
    findMany.mockResolvedValueOnce([
      componentRow(doorId, [], ['Reparation', 'Byte']),
    ])

    const res = await get(`?componentIds=${doorId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      { componentId: doorId, actions: ['Byte', 'Reparation'] },
    ])
  })

  it('returns the subtype actions for parquet instead of the floor type actions', async () => {
    findMany.mockResolvedValueOnce([
      componentRow(
        parquetId,
        ['Slipning', 'Läggning', 'Reparation'],
        ['Läggning', 'Reparation']
      ),
    ])

    const res = await get(`?componentIds=${parquetId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      {
        componentId: parquetId,
        actions: ['Läggning', 'Reparation', 'Slipning'],
      },
    ])
  })

  it('returns an empty list for a component whose type and subtype have no rows', async () => {
    findMany.mockResolvedValueOnce([componentRow(bareId, [], [])])

    const res = await get(`?componentIds=${bareId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([{ componentId: bareId, actions: [] }])
  })

  it('returns an unknown id with an empty list, in request order', async () => {
    findMany.mockResolvedValueOnce([
      componentRow(doorId, [], ['Reparation', 'Byte']),
    ])

    const res = await get(`?componentIds=${unknownId},${doorId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      { componentId: unknownId, actions: [] },
      { componentId: doorId, actions: ['Byte', 'Reparation'] },
    ])
  })

  it('returns one entry when the same id is asked for twice', async () => {
    findMany.mockResolvedValueOnce([
      componentRow(doorId, [], ['Reparation', 'Byte']),
    ])

    const res = await get(`?componentIds=${doorId},${doorId}`)

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      { componentId: doorId, actions: ['Byte', 'Reparation'] },
    ])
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
