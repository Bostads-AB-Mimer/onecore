jest.mock('@onecore/utilities', () => {
  const actual = jest.requireActual('@onecore/utilities')
  return {
    ...actual,
    // createExcelExport lazy-loads exceljs via a dynamic import, which Jest's
    // CJS transform can't run (see leases.test.ts); its output is tested in
    // libs/utilities. Here we check what the route asks it for.
    createExcelExport: jest.fn(),
    logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
  }
})

import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import * as utilities from '@onecore/utilities'
import { logger } from '@onecore/utilities'
import type { leasing } from '@onecore/types'

import {
  routes,
  type StudentBlock,
  studentApartmentRows,
  studentParkingRows,
  swedishToday,
} from '../lists'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as communicationAdapter from '../../../adapters/communication-adapter'
import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'
import type { ApartmentListItem } from '../../../adapters/leasing-adapter'
import type { ParkingSpaceListItem } from '../../../adapters/leasing-adapter'

const app = new Koa()
const router = new KoaRouter()
routes(router)
// Stands in for the auth middleware: who is logged in, per test.
let user: { name?: string; preferred_username?: string } | undefined
app.use(async (ctx, next) => {
  ctx.state.user = user
  await next()
})
app.use(bodyParser())
app.use(router.routes())

const XLSX_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const FILE = Buffer.from('xlsx')

const createExcelExport = utilities.createExcelExport as jest.Mock

// A fixed day, so a run that passes midnight can't change today. Only Date is
// faked: Koa and supertest need the real timers.
const today = '2026-12-09'
beforeEach(() => {
  jest.useFakeTimers({
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  })
  jest.setSystemTime(new Date('2026-12-09T10:00:00Z'))
  createExcelExport.mockResolvedValue(FILE)
  // No blocks unless a test says otherwise.
  jest
    .spyOn(propertyBaseAdapter, 'getRentalBlocksForRentalIds')
    .mockResolvedValue({ ok: true, data: [] })
  // A sent list is logged unless a test says otherwise.
  jest
    .spyOn(leasingAdapter, 'logListSent')
    .mockResolvedValue({ ok: true, data: null })
})
afterEach(() => jest.useRealTimers())

// What the route asked createExcelExport for, as the rows it would write.
const exported = () => {
  const [options] = createExcelExport.mock.calls.at(-1)
  return options as {
    sheetName: string
    columns: { header: string; key: string; style?: { numFmt?: string } }[]
    data: string[][]
    rowMapper: (row: string[]) => Record<string, unknown>
    freezeHeaderRow?: boolean
  }
}
const exportedRows = () => {
  const { columns, data, rowMapper } = exported()
  return data.map((row) => {
    const cells = rowMapper(row)
    return columns.map(({ key }) => cells[key])
  })
}

const getXlsx = () => request(app.callback()).get('/lists/securitas')

const space = (
  overrides: Partial<leasing.VacantParkingSpaceListItem>
): leasing.VacantParkingSpaceListItem => ({
  rentalObjectCode: '211-901-00-0005',
  address: 'Stångjärnsgatan 76',
  type: 'Kallgarage med el',
  vacantFrom: today,
  ...overrides,
})

// A parking space as the student parking list reads it.
const parkingSpace = (
  overrides: Partial<ParkingSpaceListItem>
): ParkingSpaceListItem => ({
  rentalObjectCode: '211-901-00-0005',
  address: 'Stångjärnsgatan 76',
  type: 'Kallgarage med el',
  district: 'Bäckby',
  states: ['vacant'],
  category: 'STD',
  estate: 'HANEN 6',
  area: 0,
  vacantFrom: today,
  lastLeaseEnd: null,
  preferredMoveOut: null,
  ...overrides,
})

describe('GET /lists/securitas', () => {
  afterEach(() => jest.restoreAllMocks())

  it('lists the spaces vacant by today without the excluded types and test objects', async () => {
    const getList = jest
      .spyOn(leasingAdapter, 'getVacantParkingSpaceList')
      .mockResolvedValue({
        ok: true,
        data: [
          space({ rentalObjectCode: '211-901-00-0005' }),
          space({
            rentalObjectCode: '406-932-00-0003',
            address: 'Torggatan 2',
          }),
          space({
            rentalObjectCode: '100-000-00-0003',
            type: 'Besöksparkering',
          }),
          space({
            rentalObjectCode: '100-000-00-0004',
            type: 'Parkering Centrumanläggning',
          }),
          space({
            rentalObjectCode: '100-000-00-0005',
            type: 'Parkeringsplats för rörelsehindrade',
          }),
          space({ rentalObjectCode: '000-700-00-0001' }),
        ],
      })

    const res = await getXlsx()

    expect(getList).toHaveBeenCalledWith(today)
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toContain(XLSX_TYPE)
    expect(res.headers['content-disposition']).toContain(
      `Lediga bilplatser ${today}.xlsx`
    )
    expect(res.headers['x-row-count']).toBe('2')
    expect(exported().sheetName).toBe('Securitas')
    expect(exported().columns.map(({ header }) => header)).toEqual([
      'Hyres-ID',
      'Adress',
      'Typ',
    ])
    expect(exportedRows()).toEqual([
      ['211-901-00-0005', 'Stångjärnsgatan 76', 'Kallgarage med el'],
      ['406-932-00-0003', 'Torggatan 2', 'Kallgarage med el'],
    ])
    expect(exported().freezeHeaderRow).toBe(true)
  })

  it.each([
    [' Besöksparkering '],
    ['besöksparkering'],
    ['PARKERINGSPLATS FÖR RÖRELSEHINDRADE'],
    ['Parkering centrumanläggning'],
  ])('leaves out an excluded type spelt %p', async (type) => {
    jest
      .spyOn(leasingAdapter, 'getVacantParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [space({ type })] })

    const res = await getXlsx()

    expect(res.headers['x-row-count']).toBe('0')
  })

  it('leaves out a space with a block without an end, as the vacant list does', async () => {
    jest.spyOn(leasingAdapter, 'getVacantParkingSpaceList').mockResolvedValue({
      ok: true,
      data: [
        space({ rentalObjectCode: '211-901-00-0005' }),
        space({ rentalObjectCode: '211-901-00-0006' }),
        space({ rentalObjectCode: '211-901-00-0007' }),
      ],
    })
    const getBlocks = jest
      .spyOn(propertyBaseAdapter, 'getRentalBlocksForRentalIds')
      .mockResolvedValue({
        ok: true,
        data: [
          // Starts later, but has no end: left out all the same.
          {
            rentalId: '211-901-00-0006',
            fromDate: '2027-03-01T00:00:00.000Z',
            toDate: null,
            blockReason: 'Reserverad',
          },
          // Has an end: still listed.
          {
            rentalId: '211-901-00-0007',
            fromDate: '2026-12-01T00:00:00.000Z',
            toDate: '2026-12-31T00:00:00.000Z',
            blockReason: 'Reparation',
          },
        ],
      })

    const res = await getXlsx()

    expect(getBlocks).toHaveBeenCalledWith(
      ['211-901-00-0005', '211-901-00-0006', '211-901-00-0007'],
      today
    )
    expect(res.headers['x-row-count']).toBe('2')
    expect(exportedRows().map((row) => row[0])).toEqual([
      '211-901-00-0005',
      '211-901-00-0007',
    ])
  })

  it('answers 500 rather than a list that may hold blocked spaces when blocks cannot be read', async () => {
    jest
      .spyOn(leasingAdapter, 'getVacantParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [space({})] })
    jest
      .spyOn(propertyBaseAdapter, 'getRentalBlocksForRentalIds')
      .mockResolvedValue({ ok: false, err: 'unknown' })

    const res = await getXlsx()

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('parking-spaces-unavailable')
  })

  it('keeps every cell as text so Excel does not turn ids into numbers or dates', async () => {
    jest.spyOn(leasingAdapter, 'getVacantParkingSpaceList').mockResolvedValue({
      ok: true,
      data: [space({ rentalObjectCode: '102-003-99-0001' })],
    })

    await getXlsx()

    for (const column of exported().columns)
      expect(column.style?.numFmt).toBe('@')
  })

  it('gives a file with only the header when nothing is vacant', async () => {
    jest
      .spyOn(leasingAdapter, 'getVacantParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [] })

    const res = await getXlsx()

    expect(res.status).toBe(200)
    expect(res.headers['x-row-count']).toBe('0')
    expect(exportedRows()).toEqual([])
  })

  it('answers 500 parking-spaces-unavailable when leasing fails', async () => {
    jest.spyOn(leasingAdapter, 'getVacantParkingSpaceList').mockResolvedValue({
      ok: false,
      err: 'get-parking-space-list-failed',
    })

    const res = await getXlsx()

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('parking-spaces-unavailable')
  })
})

const savedSettings = {
  listId: 'securitas',
  recipient: 'securitas@exempel.se',
  updatedBy: 'Adam Z',
  updatedAt: '2026-12-08T13:02:00.000Z',
}

describe('GET /lists/securitas/settings', () => {
  afterEach(() => jest.restoreAllMocks())

  it('gives the saved recipient and who changed it', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })

    const res = await request(app.callback()).get('/lists/securitas/settings')

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual({
      recipient: 'securitas@exempel.se',
      updatedBy: 'Adam Z',
      updatedAt: '2026-12-08T13:02:00.000Z',
    })
  })

  it('gives a null recipient when none is saved', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: null })

    const res = await request(app.callback()).get('/lists/securitas/settings')

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual({
      recipient: null,
      updatedBy: null,
      updatedAt: null,
    })
  })

  it('answers 500, not a missing recipient, when leasing fails', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: false, err: 'settings-unavailable' })

    const res = await request(app.callback()).get('/lists/securitas/settings')

    expect(res.status).toBe(500)
    expect(res.body.content).toBeUndefined()
  })
})

describe('GET /lists/:listId/settings/log', () => {
  afterEach(() => jest.restoreAllMocks())

  const entry = {
    event: 'recipient-changed' as const,
    previousRecipient: 'a@exempel.se',
    recipient: 'b@exempel.se',
    rowCount: null,
    changedBy: 'Adam Z',
    changedAt: '2026-12-09T13:02:00.000Z',
  }

  it('responds with the changes', async () => {
    const getLog = jest
      .spyOn(leasingAdapter, 'getListSettingsLog')
      .mockResolvedValue({ ok: true, data: [entry] })

    const res = await request(app.callback()).get(
      '/lists/student-parking/settings/log'
    )

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([entry])
    expect(getLog).toHaveBeenCalledWith('student-parking')
  })

  it('responds with 404 for an unknown list without asking leasing', async () => {
    const getLog = jest.spyOn(leasingAdapter, 'getListSettingsLog')

    const res = await request(app.callback()).get('/lists/okand/settings/log')

    expect(res.status).toBe(404)
    expect(res.body.reason).toBe('unknown-list')
    expect(getLog).not.toHaveBeenCalled()
  })

  it('responds with 500 settings-unavailable when leasing fails', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettingsLog')
      .mockResolvedValue({ ok: false, err: 'settings-unavailable' })

    const res = await request(app.callback()).get(
      '/lists/securitas/settings/log'
    )

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('settings-unavailable')
  })
})

describe('PUT /lists/securitas/settings', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    user = undefined
  })

  it('saves the trimmed, lower-case recipient with the logged-in user as the one who changed it', async () => {
    user = { name: 'Adam Z', preferred_username: 'adamz' }
    const update = jest
      .spyOn(leasingAdapter, 'updateListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })

    const res = await request(app.callback())
      .put('/lists/securitas/settings')
      .send({ recipient: ' Securitas@Exempel.SE ' })

    expect(res.status).toBe(200)
    expect(update).toHaveBeenCalledWith('securitas', {
      recipient: 'securitas@exempel.se',
      updatedBy: 'Adam Z',
    })
    expect(res.body.content.recipient).toBe('securitas@exempel.se')
  })

  it('uses preferred_username when the user has no name', async () => {
    user = { preferred_username: 'adamz' }
    const update = jest
      .spyOn(leasingAdapter, 'updateListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })

    await request(app.callback())
      .put('/lists/securitas/settings')
      .send({ recipient: 'securitas@exempel.se' })

    expect(update).toHaveBeenCalledWith('securitas', {
      recipient: 'securitas@exempel.se',
      updatedBy: 'adamz',
    })
  })

  it('saves null as the one who changed it when the user has no name at all', async () => {
    user = {}
    const update = jest
      .spyOn(leasingAdapter, 'updateListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })

    await request(app.callback())
      .put('/lists/securitas/settings')
      .send({ recipient: 'securitas@exempel.se' })

    expect(update).toHaveBeenCalledWith('securitas', {
      recipient: 'securitas@exempel.se',
      updatedBy: null,
    })
  })

  it('answers 400 for an invalid address without saving it', async () => {
    const update = jest.spyOn(leasingAdapter, 'updateListSettings')

    const res = await request(app.callback())
      .put('/lists/securitas/settings')
      .send({ recipient: 'inte-en-adress' })

    expect(res.status).toBe(400)
    expect(res.body.reason).toBe('invalid-email')
    expect(update).not.toHaveBeenCalled()
  })

  it('answers 500 when leasing fails', async () => {
    jest
      .spyOn(leasingAdapter, 'updateListSettings')
      .mockResolvedValue({ ok: false, err: 'settings-unavailable' })

    const res = await request(app.callback())
      .put('/lists/securitas/settings')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(500)
  })
})

describe('PUT /lists/securitas/settings when leasing rejects the request', () => {
  afterEach(() => jest.restoreAllMocks())

  it('answers 400 with the reason, not 500', async () => {
    jest
      .spyOn(leasingAdapter, 'updateListSettings')
      .mockResolvedValue({ ok: false, err: 'invalid-request' })

    const res = await request(app.callback())
      .put('/lists/securitas/settings')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(400)
    expect(res.body.reason).toBe('invalid-request')
  })
})

describe('GET /lists/securitas/settings when leasing rejects the request', () => {
  afterEach(() => jest.restoreAllMocks())

  it('answers 500, since the caller sent nothing leasing could reject', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: false, err: 'invalid-request' })

    const res = await request(app.callback()).get('/lists/securitas/settings')

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('invalid-request')
  })
})

describe('GET /lists/securitas/settings when leasing does not know the list', () => {
  afterEach(() => jest.restoreAllMocks())

  it('answers 500 with reason unknown-list, since core picked the list', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: false, err: 'unknown-list' })

    const res = await request(app.callback()).get('/lists/securitas/settings')

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('unknown-list')
  })
})

describe('swedishToday', () => {
  it('gives the Swedish date just after midnight, not the UTC date', () => {
    expect(swedishToday(new Date('2026-12-08T23:30:00Z'))).toBe('2026-12-09')
  })

  it('gives the Swedish date in summer time', () => {
    expect(swedishToday(new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01')
  })
})

describe('POST /lists/securitas/send', () => {
  afterEach(() => jest.restoreAllMocks())

  const twoSpaces = () =>
    jest.spyOn(leasingAdapter, 'getVacantParkingSpaceList').mockResolvedValue({
      ok: true,
      data: [
        space({ rentalObjectCode: '211-901-00-0005' }),
        space({ rentalObjectCode: '406-932-00-0003' }),
      ],
    })

  it('answers 409 and sends nothing when no recipient is saved', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: null })
    const send = jest.spyOn(communicationAdapter, 'sendEmail')

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(409)
    expect(res.body.reason).toBe('no-recipient')
    expect(send).not.toHaveBeenCalled()
  })

  it('mails the list as xlsx to the saved recipient', async () => {
    user = { name: 'Adam Z' }
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })
    twoSpaces()
    const send = jest
      .spyOn(communicationAdapter, 'sendEmail')
      .mockResolvedValue({ ok: true, data: {} })

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual({
      recipient: 'securitas@exempel.se',
      rowCount: 2,
      filename: `Lediga bilplatser ${today}.xlsx`,
      logged: true,
    })
    expect(leasingAdapter.logListSent).toHaveBeenCalledWith('securitas', {
      recipient: 'securitas@exempel.se',
      rowCount: 2,
      sentBy: 'Adam Z',
    })
    expect(send).toHaveBeenCalledTimes(1)
    const [email] = send.mock.calls[0]
    expect(email.to).toBe('securitas@exempel.se')
    expect(email.subject).toBe(`Securitas – lediga bilplatser ${today}`)
    expect(email.body).toBe(
      [
        'Hej!',
        '',
        'Här kommer listan på Mimers lediga bilplatser.',
        '',
        'Observera att det varje dag hyrs ut nya bilplatser som då inte medföljer på listan förrän nästa gång den mailas ut,',
        'därav kan Mimer ibland komma att kontakta er om en hyresgäst fått en felaktig bot.',
        '',
        'Önskar er en fin dag!',
        '',
        'Med vänlig hälsning,',
        'Bostads AB Mimer',
        'E-post: uthyrning@mimer.nu',
        'Telefon: 021-39 70 00',
      ].join('\n')
    )
    expect(email.attachments).toHaveLength(1)
    expect(email.attachments![0].name).toBe(`Lediga bilplatser ${today}.xlsx`)
    expect(email.attachments![0].data).toBe(FILE)
  })

  it('answers 409 and sends nothing when the saved recipient differs from the confirmed one', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })
    twoSpaces()
    const send = jest.spyOn(communicationAdapter, 'sendEmail')

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: 'gammal@exempel.se' })

    expect(res.status).toBe(409)
    expect(res.body.reason).toBe('recipient-changed')
    expect(send).not.toHaveBeenCalled()
  })

  it('accepts the confirmed recipient regardless of case and spaces', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })
    twoSpaces()
    const send = jest
      .spyOn(communicationAdapter, 'sendEmail')
      .mockResolvedValue({ ok: true, data: {} })

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: ' Securitas@Exempel.SE ' })

    expect(res.status).toBe(200)
    expect(send.mock.calls[0][0].to).toBe('securitas@exempel.se')
  })

  it('answers 500 and sends nothing when leasing rejects reading the settings', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: false, err: 'invalid-request' })
    const send = jest.spyOn(communicationAdapter, 'sendEmail')

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('invalid-request')
    expect(send).not.toHaveBeenCalled()
  })

  it('answers 400 and sends nothing without a confirmed recipient', async () => {
    const send = jest.spyOn(communicationAdapter, 'sendEmail')

    const res = await request(app.callback()).post('/lists/securitas/send')

    expect(res.status).toBe(400)
    expect(res.body.reason).toBe('invalid-request')
    expect(send).not.toHaveBeenCalled()
  })

  it('sends the list even when nothing is vacant', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })
    jest
      .spyOn(leasingAdapter, 'getVacantParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [] })
    const send = jest
      .spyOn(communicationAdapter, 'sendEmail')
      .mockResolvedValue({ ok: true, data: {} })

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(200)
    expect(res.body.content.rowCount).toBe(0)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('answers 500 and sends nothing when the list cannot be built', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })
    jest.spyOn(leasingAdapter, 'getVacantParkingSpaceList').mockResolvedValue({
      ok: false,
      err: 'get-parking-space-list-failed',
    })
    const send = jest.spyOn(communicationAdapter, 'sendEmail')

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(500)
    expect(send).not.toHaveBeenCalled()
  })

  it('answers 500 when the e-mail cannot be sent', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })
    twoSpaces()
    jest
      .spyOn(communicationAdapter, 'sendEmail')
      .mockResolvedValue({ ok: false, err: 'error', statusCode: 500 })

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('send-failed')
    expect(leasingAdapter.logListSent).not.toHaveBeenCalled()
  })

  it('answers 200 with logged false when the e-mail went out but the log could not be written', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: true, data: savedSettings })
    twoSpaces()
    jest
      .spyOn(communicationAdapter, 'sendEmail')
      .mockResolvedValue({ ok: true, data: {} })
    jest
      .spyOn(leasingAdapter, 'logListSent')
      .mockResolvedValue({ ok: false, err: 'settings-unavailable' })

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(200)
    expect(res.body.content.logged).toBe(false)
  })

  it('answers 500 and sends nothing when the settings cannot be read', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: false, err: 'settings-unavailable' })
    const send = jest.spyOn(communicationAdapter, 'sendEmail')

    const res = await request(app.callback())
      .post('/lists/securitas/send')
      .send({ recipient: 'securitas@exempel.se' })

    expect(res.status).toBe(500)
    expect(send).not.toHaveBeenCalled()
  })
})

const apartment = (
  overrides: Partial<ApartmentListItem>
): ApartmentListItem => ({
  rentalObjectCode: '104-012-01-0301',
  address: 'Brahegatan 4 B',
  type: '1 rum-och-kokvrå',
  estate: 'FOLKE 2',
  area: 28,
  category: 'STUD',
  vacantFrom: '2027-02-01',
  lastLeaseEnd: '2027-01-31',
  preferredMoveOut: '2027-01-31',
  ...overrides,
})

const block = (overrides: Partial<StudentBlock>): StudentBlock => ({
  rentalId: '104-014-01-0305',
  fromDate: '2026-10-06',
  toDate: '2026-11-30',
  reason: 'REPARATION, RENOVERAS INNAN INFLYTT, LGH',
  ...overrides,
})

describe(studentApartmentRows, () => {
  it('gives the Xpand columns for a vacant student apartment', () => {
    expect(studentApartmentRows([apartment({})], [])).toEqual([
      [
        '104-012-01-0301',
        'Brahegatan 4 B',
        '1 rum-och-kokvrå',
        '2027-02-01',
        '2027-01-31',
        '',
        '',
        '',
        'FOLKE 2',
        '28,00',
      ],
    ])
  })

  it('keeps only vacant student apartments, sorted by rental id', () => {
    const rows = studentApartmentRows(
      [
        apartment({ rentalObjectCode: '605-002-01-1001' }),
        apartment({ rentalObjectCode: '104-012-01-0208' }),
        apartment({ rentalObjectCode: '100-001-01-0001', category: 'STD' }),
        apartment({ rentalObjectCode: '200-001-01-0001', vacantFrom: null }),
      ],
      []
    )

    expect(rows.map((row) => row[0])).toEqual([
      '104-012-01-0208',
      '605-002-01-1001',
    ])
  })

  it('shows a vacancy that began in the past from the day after the last lease ended', () => {
    const rows = studentApartmentRows(
      [apartment({ vacantFrom: today, lastLeaseEnd: '2026-07-31' })],
      []
    )

    expect(rows[0][3]).toBe('2026-08-01')
  })

  it('shows a later vacantFrom when a next tenant has the apartment after the last own lease', () => {
    // The object's own leases end 2999-01-31, but leasing found an upcoming
    // lease to 2999-05-31 in the lease search, so vacantFrom is 2999-06-01.
    const rows = studentApartmentRows(
      [apartment({ vacantFrom: '2999-06-01', lastLeaseEnd: '2999-01-31' })],
      []
    )

    expect(rows[0][3]).toBe('2999-06-01')
  })

  it('keeps the day after the last lease when vacantFrom is earlier', () => {
    const rows = studentApartmentRows(
      [apartment({ vacantFrom: '2999-01-15', lastLeaseEnd: '2999-01-31' })],
      []
    )

    expect(rows[0][3]).toBe('2999-02-01')
  })

  it('falls back to vacantFrom when no earlier lease is known', () => {
    const rows = studentApartmentRows(
      [
        apartment({
          vacantFrom: today,
          lastLeaseEnd: null,
          preferredMoveOut: null,
        }),
      ],
      []
    )

    expect(rows[0][3]).toBe(today)
    expect(rows[0][4]).toBe('')
  })

  it('makes a blocked apartment vacant the day after the block ends and shows the block', () => {
    const rows = studentApartmentRows(
      [
        apartment({
          rentalObjectCode: '104-014-01-0305',
          vacantFrom: today,
          lastLeaseEnd: '2026-09-30',
          preferredMoveOut: '2026-09-22',
        }),
      ],
      [block({})]
    )

    expect(rows[0].slice(3, 8)).toEqual([
      '2026-12-01',
      '2026-09-22',
      '2026-10-06',
      '2026-11-30',
      'REPARATION, RENOVERAS INNAN INFLYTT, LGH',
    ])
  })

  it('neither moves the vacancy for nor shows a block that ended before it', () => {
    const rows = studentApartmentRows(
      [apartment({})],
      [
        block({
          rentalId: '104-012-01-0301',
          fromDate: '2026-12-01',
          toDate: '2027-01-15',
        }),
      ]
    )

    expect(rows[0].slice(3, 8)).toEqual([
      '2027-02-01',
      '2027-01-31',
      '',
      '',
      '',
    ])
  })

  it('moves the vacancy past a block that ended after the last lease, and shows it', () => {
    const rows = studentApartmentRows(
      [
        apartment({
          rentalObjectCode: '706-010-01-0101',
          vacantFrom: today,
          lastLeaseEnd: '2026-09-17',
          preferredMoveOut: null,
        }),
      ],
      [
        block({
          rentalId: '706-010-01-0101',
          fromDate: '2026-09-18',
          toDate: '2026-11-13',
        }),
      ]
    )

    expect(rows[0].slice(3, 8)).toEqual([
      '2026-11-14',
      '',
      '2026-09-18',
      '2026-11-13',
      'REPARATION, RENOVERAS INNAN INFLYTT, LGH',
    ])
  })

  it('leaves out an apartment with a block without an end, as it can never be let', () => {
    const rows = studentApartmentRows(
      [apartment({}), apartment({ rentalObjectCode: '104-012-01-0309' })],
      [
        block({
          rentalId: '104-012-01-0301',
          fromDate: '2027-01-01',
          toDate: null,
        }),
      ]
    )

    expect(rows.map((row) => row[0])).toEqual(['104-012-01-0309'])
  })

  it('leaves the area empty when it is missing', () => {
    expect(studentApartmentRows([apartment({ area: null })], [])[0][9]).toBe('')
  })
})

describe(studentParkingRows, () => {
  it('keeps vacant standard spaces in the student area, without visitor, motorcycle or disabled parking', () => {
    const rows = studentParkingRows(
      [
        parkingSpace({ rentalObjectCode: '211-901-00-0006' }),
        parkingSpace({ rentalObjectCode: '211-901-00-0005', type: 'Carport' }),
        parkingSpace({
          rentalObjectCode: '211-901-00-0009',
          type: 'Besöksparkering',
        }),
        parkingSpace({
          rentalObjectCode: '211-901-00-0010',
          type: 'Motorcykelgarage',
        }),
        parkingSpace({
          rentalObjectCode: '211-901-00-0011',
          type: 'Parkeringsplats för rörelsehindrade',
        }),
        parkingSpace({ rentalObjectCode: '999-001-00-0001' }),
        parkingSpace({
          rentalObjectCode: '211-901-00-0007',
          category: 'ANPASSAD',
        }),
        parkingSpace({ rentalObjectCode: '211-901-00-0008', vacantFrom: null }),
      ],
      [
        '211-901-00-0005',
        '211-901-00-0006',
        '211-901-00-0007',
        '211-901-00-0008',
        '211-901-00-0009',
        '211-901-00-0010',
        '211-901-00-0011',
      ],
      []
    )

    expect(rows.map((row) => row[0])).toEqual([
      '211-901-00-0005',
      '211-901-00-0006',
    ])
  })

  it.each([[' Besöksparkering '], ['MOTORCYKELGARAGE']])(
    'leaves out an excluded type spelt %p',
    (type) => {
      const rows = studentParkingRows(
        [parkingSpace({ rentalObjectCode: '211-901-00-0006', type })],
        ['211-901-00-0006'],
        []
      )

      expect(rows).toEqual([])
    }
  )

  it('gives the same Xpand columns as the student apartments', () => {
    const rows = studentParkingRows(
      [
        parkingSpace({
          rentalObjectCode: '706-706-00-0014',
          address: 'Åkarhagsgatan 1',
          type: 'Parkeringsplats utan el',
          vacantFrom: '2027-01-01',
          lastLeaseEnd: '2026-12-31',
          preferredMoveOut: '2026-09-30',
        }),
      ],
      ['706-706-00-0014'],
      []
    )

    expect(rows).toEqual([
      [
        '706-706-00-0014',
        'Åkarhagsgatan 1',
        'Parkeringsplats utan el',
        '2027-01-01',
        '2026-09-30',
        '',
        '',
        '',
        'HANEN 6',
        '0,00',
      ],
    ])
  })

  it('moves the vacancy past an active block, as for apartments', () => {
    const rows = studentParkingRows(
      [parkingSpace({ vacantFrom: today, lastLeaseEnd: '2026-09-30' })],
      ['211-901-00-0005'],
      [block({ rentalId: '211-901-00-0005' })]
    )

    expect(rows[0][3]).toBe('2026-12-01')
    expect(rows[0][7]).toBe('REPARATION, RENOVERAS INNAN INFLYTT, LGH')
  })

  it('leaves out a space with a block without an end', () => {
    const rows = studentParkingRows(
      [parkingSpace({})],
      ['211-901-00-0005'],
      [block({ rentalId: '211-901-00-0005', toDate: null })]
    )

    expect(rows).toEqual([])
  })
})

describe('student lists', () => {
  afterEach(() => jest.restoreAllMocks())

  const noBlocks = () =>
    jest
      .spyOn(propertyBaseAdapter, 'getRentalBlocksForRentalIds')
      .mockResolvedValue({ ok: true, data: [] })

  const studentArea = () =>
    jest
      .spyOn(propertyBaseAdapter, 'getRentalIdsInKvvArea')
      .mockResolvedValue({ ok: true, data: ['211-901-00-0005'] })

  it('downloads the student parking list for KVV area 61150', async () => {
    const area = studentArea()
    noBlocks()
    jest
      .spyOn(leasingAdapter, 'getParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [parkingSpace({})] })

    const res = await request(app.callback()).get('/lists/student-parking')

    expect(res.status).toBe(200)
    expect(area).toHaveBeenCalledWith('61150')
    expect(res.headers['content-type']).toBe(XLSX_TYPE)
    expect(res.headers['x-row-count']).toBe('1')
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="Studentbilplatser ${today}.xlsx"`
    )
    expect(exported().sheetName).toBe('Studentbilplatser')
    const headers = exported().columns.map(({ header }) => header)
    expect(headers[0]).toBe('Hyresid')
    expect(headers[9]).toBe('Bostad.BOA')
    expect(exported().freezeHeaderRow).toBe(true)
  })

  it('answers 500 list-unavailable when the student area cannot be read', async () => {
    noBlocks()
    jest
      .spyOn(propertyBaseAdapter, 'getRentalIdsInKvvArea')
      .mockResolvedValue({ ok: false, err: 'unknown' })
    jest
      .spyOn(leasingAdapter, 'getParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [parkingSpace({})] })

    const res = await request(app.callback()).get('/lists/student-parking')

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('list-unavailable')
  })

  it('logs an error when the student area is missing', async () => {
    noBlocks()
    jest
      .spyOn(propertyBaseAdapter, 'getRentalIdsInKvvArea')
      .mockResolvedValue({ ok: false, err: 'kvv-area-not-found' })
    jest
      .spyOn(leasingAdapter, 'getParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [parkingSpace({})] })
    const error = jest
      .spyOn(logger, 'error')
      .mockImplementation(() => undefined)

    await request(app.callback()).get('/lists/student-parking')

    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        kvvAreaCode: '61150',
        err: 'kvv-area-not-found',
      }),
      expect.any(String)
    )
  })

  it('sends the student apartment list with its own subject and text', async () => {
    jest.spyOn(leasingAdapter, 'getListSettings').mockResolvedValue({
      ok: true,
      data: { ...savedSettings, listId: 'student-apartments' },
    })
    const list = jest
      .spyOn(leasingAdapter, 'getApartmentList')
      .mockResolvedValue({ ok: true, data: [apartment({})] })
    noBlocks()
    const send = jest
      .spyOn(communicationAdapter, 'sendEmail')
      .mockResolvedValue({ ok: true, data: {} })

    const res = await request(app.callback())
      .post('/lists/student-apartments/send')
      .send({ recipient: savedSettings.recipient })

    expect(res.status).toBe(200)
    // Only the vacant apartments: reading every one is slow.
    expect(list).toHaveBeenCalledWith({ onlyVacant: true })
    expect(leasingAdapter.getListSettings).toHaveBeenCalledWith(
      'student-apartments'
    )
    expect(res.body.content.filename).toBe(`Studentlagenheter ${today}.xlsx`)
    const [email] = send.mock.calls[0]
    expect(email.subject).toBe(`Lediga studentlägenheter ${today}`)
    expect(email.body).toBe(
      [
        'Hej!',
        '',
        'Här kommer listan på Mimers lediga studentlägenheter.',
        '',
        'Önskar er en fin dag!',
        '',
        'Med vänlig hälsning,',
        'Bostads AB Mimer',
      ].join('\n')
    )
  })

  it('sends nothing when the student area cannot be read', async () => {
    noBlocks()
    jest.spyOn(leasingAdapter, 'getListSettings').mockResolvedValue({
      ok: true,
      data: { ...savedSettings, listId: 'student-parking' },
    })
    jest
      .spyOn(propertyBaseAdapter, 'getRentalIdsInKvvArea')
      .mockResolvedValue({ ok: false, err: 'unknown' })
    jest
      .spyOn(leasingAdapter, 'getParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [parkingSpace({})] })
    const send = jest.spyOn(communicationAdapter, 'sendEmail')

    const res = await request(app.callback())
      .post('/lists/student-parking/send')
      .send({ recipient: savedSettings.recipient })

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('list-unavailable')
    expect(send).not.toHaveBeenCalled()
  })

  it('reads blocks only for the vacant student apartments and shows them', async () => {
    jest.spyOn(leasingAdapter, 'getApartmentList').mockResolvedValue({
      ok: true,
      data: [
        apartment({
          rentalObjectCode: '104-014-01-0305',
          vacantFrom: today,
          lastLeaseEnd: '2026-09-30',
        }),
        apartment({ rentalObjectCode: '104-012-01-0208', vacantFrom: null }),
        apartment({ rentalObjectCode: '100-001-01-0001', category: 'STD' }),
      ],
    })
    const blocks = jest
      .spyOn(propertyBaseAdapter, 'getRentalBlocksForRentalIds')
      .mockResolvedValue({
        ok: true,
        data: [
          {
            rentalId: '104-014-01-0305',
            fromDate: '2026-10-06T00:00:00.000Z',
            toDate: '2026-11-30T00:00:00.000Z',
            blockReason: 'REPARATION',
          },
        ],
      })

    const res = await request(app.callback()).get('/lists/student-apartments')

    expect(res.status).toBe(200)
    expect(blocks).toHaveBeenCalledTimes(1)
    expect(blocks).toHaveBeenCalledWith(['104-014-01-0305'], '2026-10-01')
    expect(exported().sheetName).toBe('Studentlägenheter')
    expect(exported().columns[3].header).toBe('Ledig fr.o.m')
    const [row] = exportedRows()
    expect(row[3]).toBe('2026-12-01')
    expect(row[5]).toBe('2026-10-06')
    expect(row[7]).toBe('REPARATION')
  })

  it('reads blocks only for the vacant spaces in the student area', async () => {
    studentArea()
    const blocks = noBlocks()
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
      ok: true,
      data: [
        parkingSpace({}),
        parkingSpace({ rentalObjectCode: '999-001-00-0001' }),
      ],
    })

    const res = await request(app.callback()).get('/lists/student-parking')

    expect(res.status).toBe(200)
    expect(blocks).toHaveBeenCalledWith(['211-901-00-0005'], expect.any(String))
  })

  it('answers 500 list-unavailable when the rental blocks cannot be read', async () => {
    jest
      .spyOn(leasingAdapter, 'getApartmentList')
      .mockResolvedValue({ ok: true, data: [apartment({})] })
    jest
      .spyOn(propertyBaseAdapter, 'getRentalBlocksForRentalIds')
      .mockResolvedValue({ ok: false, err: 'unknown' })

    const res = await request(app.callback()).get('/lists/student-apartments')

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('list-unavailable')
  })

  it('answers 404 unknown-list for a list that does not exist', async () => {
    const send = jest.spyOn(communicationAdapter, 'sendEmail')
    const settings = jest.spyOn(leasingAdapter, 'getListSettings')

    const download = await request(app.callback()).get('/lists/okand')
    const sent = await request(app.callback())
      .post('/lists/okand/send')
      .send({ recipient: 'a@b.se' })
    const read = await request(app.callback()).get('/lists/okand/settings')

    expect(download.status).toBe(404)
    expect(download.body.reason).toBe('unknown-list')
    expect(sent.status).toBe(404)
    expect(read.status).toBe(404)
    expect(send).not.toHaveBeenCalled()
    expect(settings).not.toHaveBeenCalled()
  })
})
