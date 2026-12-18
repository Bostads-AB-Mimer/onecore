jest.mock('@onecore/utilities', () => {
  const actual = jest.requireActual('@onecore/utilities')
  return {
    ...actual,
    // createExcelFromPaginated lazy-loads exceljs via a dynamic import, which
    // requires --experimental-vm-modules under Jest's CJS transform. These
    // tests only check what the export asks the search for.
    createExcelFromPaginated: jest.fn(),
  }
})

import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import { createExcelFromPaginated } from '@onecore/utilities'

import { routes as rentalObjectExportRoutes } from '../rental-objects-export'
import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'

const app = new Koa()
const router = new KoaRouter()
rentalObjectExportRoutes(router)
app.silent = true
app.use(router.routes())

beforeEach(jest.resetAllMocks)

describe('GET /rental-objects/search/export', () => {
  it('returns 400 without calling the adapter when allProperties is the only scope', async () => {
    // Arrange
    const adapter = jest.spyOn(propertyBaseAdapter, 'searchRentalObjects')

    // Act
    const res = await request(app.callback()).get(
      '/rental-objects/search/export?allProperties=true'
    )

    // Assert
    expect(res.status).toBe(400)
    expect(adapter).not.toHaveBeenCalled()
  })

  it('does not forward allProperties when another scope is given', async () => {
    // Arrange
    const search = jest
      .spyOn(propertyBaseAdapter, 'searchRentalObjects')
      .mockResolvedValue({ ok: true, data: { content: [], totalCount: 0 } })
    jest
      .spyOn(propertyBaseAdapter, 'getRentalObjectDetails')
      .mockResolvedValue({ ok: true, data: [] })
    jest
      .mocked(createExcelFromPaginated)
      .mockImplementation(
        async (fetcher: (page: number, limit: number) => Promise<unknown>) => {
          await fetcher(1, 500)
          return Buffer.from('excel')
        }
      )

    // Act
    const res = await request(app.callback()).get(
      '/rental-objects/search/export?propertyCodes=04101&allProperties=true'
    )

    // Assert
    expect(res.status).toBe(200)
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({ propertyCodes: ['04101'] })
    )
    expect(search.mock.calls[0][0]).not.toHaveProperty('allProperties')
  })
})
