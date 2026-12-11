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
import type { leasing } from '@onecore/types'

import { routes, swedishToday } from '../lists'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as communicationAdapter from '../../../adapters/communication-adapter'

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
beforeEach(() => createExcelExport.mockResolvedValue(FILE))

// What the route asked createExcelExport for, as the rows it would write.
const exported = () => {
  const [options] = createExcelExport.mock.calls.at(-1)
  return options as {
    sheetName: string
    columns: { header: string; key: string; style?: { numFmt?: string } }[]
    data: leasing.VacantParkingSpaceListItem[]
    rowMapper: (
      row: leasing.VacantParkingSpaceListItem
    ) => Record<string, unknown>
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
const today = swedishToday()

const space = (
  overrides: Partial<leasing.VacantParkingSpaceListItem>
): leasing.VacantParkingSpaceListItem => ({
  rentalObjectCode: '211-901-00-0005',
  address: 'Stångjärnsgatan 76',
  type: 'Kallgarage med el',
  vacantFrom: today,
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
      `securitas-${today}.xlsx`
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
      filename: `securitas-${today}.xlsx`,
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
    expect(email.attachments![0].name).toBe(`securitas-${today}.xlsx`)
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
