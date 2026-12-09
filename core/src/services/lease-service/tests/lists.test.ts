import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import ExcelJS from 'exceljs'
import bodyParser from 'koa-bodyparser'
import { logger } from '@onecore/utilities'

import {
  routes,
  studentApartmentRows,
  studentParkingRows,
  swedishToday,
} from '../lists'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as communicationAdapter from '../../../adapters/communication-adapter'
import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'
import type { ApartmentListItem } from '../../../adapters/leasing-adapter'
import type { ParkingSpaceListItem } from '../../../adapters/leasing-adapter/rental-objects'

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

// supertest leaves a binary body unparsed unless told how to collect it.
const binaryParser = (
  res: request.Response,
  callback: (err: Error | null, body: Buffer) => void
) => {
  const chunks: Buffer[] = []
  const stream = res as unknown as NodeJS.ReadableStream
  stream.on('data', (chunk: Buffer) => chunks.push(chunk))
  stream.on('end', () => callback(null, Buffer.concat(chunks)))
}

const readSheet = async (body: Buffer) => {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(body as unknown as ExcelJS.Buffer)
  return workbook.getWorksheet('Securitas')
}

const getXlsx = () =>
  request(app.callback())
    .get('/lists/securitas')
    .buffer(true)
    .parse(binaryParser)
const today = swedishToday()

const space = (
  overrides: Partial<ParkingSpaceListItem>
): ParkingSpaceListItem => ({
  rentalObjectCode: '211-901-00-0005',
  address: 'Stångjärnsgatan 76',
  type: 'Kallgarage med el',
  district: 'Bäckby',
  states: ['vacant'],
  category: 'STD',
  vacantFrom: today,
  ...overrides,
})

describe('GET /lists/securitas', () => {
  afterEach(() => jest.restoreAllMocks())

  it('lists spaces vacant up to today without the excluded types and test objects', async () => {
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
      ok: true,
      data: [
        space({ rentalObjectCode: '406-932-00-0003', district: 'Gryta' }),
        space({
          rentalObjectCode: '100-000-00-0001',
          vacantFrom: '2999-01-01',
        }),
        space({ rentalObjectCode: '100-000-00-0002', vacantFrom: null }),
        space({ rentalObjectCode: '100-000-00-0003', type: 'Besöksparkering' }),
        space({
          rentalObjectCode: '100-000-00-0004',
          type: 'Parkering Centrumanläggning',
        }),
        space({
          rentalObjectCode: '100-000-00-0005',
          type: 'Parkeringsplats för rörelsehindrade',
        }),
        space({ rentalObjectCode: '000-700-00-0001' }),
        space({ states: ['soon-vacant'] }),
      ],
    })

    const res = await getXlsx()

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toContain(XLSX_TYPE)
    expect(res.headers['content-disposition']).toContain(
      `securitas-${today}.xlsx`
    )
    expect(res.headers['x-row-count']).toBe('2')

    const sheet = await readSheet(res.body)
    expect(sheet).toBeDefined()
    const values = sheet!
      .getSheetValues()
      .slice(1)
      .map((row) => (row as unknown[]).slice(1))
    expect(values).toEqual([
      ['Hyres-ID', 'Adress', 'Typ', 'Stadsdel'],
      ['211-901-00-0005', 'Stångjärnsgatan 76', 'Kallgarage med el', 'Bäckby'],
      ['406-932-00-0003', 'Stångjärnsgatan 76', 'Kallgarage med el', 'Gryta'],
    ])
    expect(sheet!.getRow(1).font?.bold).toBe(true)
    expect(sheet!.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
  })

  it('keeps every cell as text so Excel does not turn ids into numbers or dates', async () => {
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
      ok: true,
      data: [space({ rentalObjectCode: '102-003-99-0001' })],
    })

    const res = await getXlsx()

    const sheet = await readSheet(res.body)
    sheet!.getRow(2).eachCell((cell) => {
      expect(cell.type).toBe(ExcelJS.ValueType.String)
      expect(cell.numFmt).toBe('@')
    })
  })

  it('gives a file with only the header when nothing is vacant', async () => {
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
      ok: true,
      data: [],
    })

    const res = await getXlsx()

    expect(res.status).toBe(200)
    expect(res.headers['x-row-count']).toBe('0')
    const sheet = await readSheet(res.body)
    expect(sheet!.rowCount).toBe(1)
  })

  it('answers 500 when leasing fails', async () => {
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
      ok: false,
      err: 'get-parking-space-list-failed',
    })

    const res = await request(app.callback()).get('/lists/securitas')

    expect(res.status).toBe(500)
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
      .mockResolvedValue({ ok: false, err: 'unknown' })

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
      .mockResolvedValue({ ok: false, err: 'unknown' })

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
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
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
      ].join('\n')
    )
    expect(email.attachments).toHaveLength(1)
    expect(email.attachments![0].name).toBe(`securitas-${today}.xlsx`)
    expect(Buffer.isBuffer(email.attachments![0].data)).toBe(true)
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
      .spyOn(leasingAdapter, 'getParkingSpaceList')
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
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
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
  })

  it('answers 500 and sends nothing when the settings cannot be read', async () => {
    jest
      .spyOn(leasingAdapter, 'getListSettings')
      .mockResolvedValue({ ok: false, err: 'unknown' })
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
  rentalObjectCode: '501-007-01-0203',
  address: 'Anderslundsgatan 13',
  rooms: 2,
  area: 32,
  rent: 6407.61,
  category: 'STUD',
  vacantFrom: today,
  ...overrides,
})

describe(studentApartmentRows, () => {
  it('keeps vacant student apartments, also those vacant later, sorted by rental id', () => {
    const rows = studentApartmentRows([
      apartment({
        rentalObjectCode: '605-002-01-1001',
        vacantFrom: '2999-02-01',
      }),
      apartment({ rentalObjectCode: '501-007-01-0203' }),
      apartment({ rentalObjectCode: '100-001-01-0001', category: 'STD' }),
      apartment({ rentalObjectCode: '200-001-01-0001', vacantFrom: null }),
    ])

    expect(rows).toEqual([
      ['501-007-01-0203', 'Anderslundsgatan 13', '2', '32', '6408', today],
      [
        '605-002-01-1001',
        'Anderslundsgatan 13',
        '2',
        '32',
        '6408',
        '2999-02-01',
      ],
    ])
  })

  it('leaves cells empty for missing rooms, area and rent', () => {
    const rows = studentApartmentRows([
      apartment({ rooms: null, area: null, rent: null }),
    ])

    expect(rows[0].slice(2, 5)).toEqual(['', '', ''])
  })
})

describe(studentParkingRows, () => {
  it('keeps vacant standard spaces in the student area, of any type', () => {
    const rows = studentParkingRows(
      [
        space({
          rentalObjectCode: '211-901-00-0006',
          vacantFrom: '2999-01-01',
        }),
        space({
          rentalObjectCode: '211-901-00-0005',
          type: 'Besöksparkering',
        }),
        space({ rentalObjectCode: '999-001-00-0001' }),
        space({ rentalObjectCode: '211-901-00-0007', category: 'ANPASSAD' }),
        space({ rentalObjectCode: '211-901-00-0008', vacantFrom: null }),
      ],
      [
        '211-901-00-0005',
        '211-901-00-0006',
        '211-901-00-0007',
        '211-901-00-0008',
      ]
    )

    expect(rows).toEqual([
      ['211-901-00-0005', 'Stångjärnsgatan 76', 'Besöksparkering', today],
      [
        '211-901-00-0006',
        'Stångjärnsgatan 76',
        'Kallgarage med el',
        '2999-01-01',
      ],
    ])
  })
})

describe('student lists', () => {
  afterEach(() => jest.restoreAllMocks())

  const studentArea = () =>
    jest
      .spyOn(propertyBaseAdapter, 'getRentalIdsInKvvArea')
      .mockResolvedValue({ ok: true, data: ['211-901-00-0005'] })

  it('downloads the student parking list for KVV area 61150', async () => {
    const area = studentArea()
    jest
      .spyOn(leasingAdapter, 'getParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [space({})] })

    const res = await request(app.callback())
      .get('/lists/student-parking')
      .buffer(true)
      .parse(binaryParser)

    expect(res.status).toBe(200)
    expect(area).toHaveBeenCalledWith('61150')
    expect(res.headers['content-type']).toBe(XLSX_TYPE)
    expect(res.headers['x-row-count']).toBe('1')
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="studentbilplatser-${today}.xlsx"`
    )
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(res.body as unknown as ExcelJS.Buffer)
    const sheet = workbook.getWorksheet('Studentbilplatser')
    expect(sheet?.getRow(1).values).toEqual([
      undefined,
      'Hyres-ID',
      'Adress',
      'Typ',
      'Ledig från',
    ])
  })

  it('answers 500 list-unavailable when the student area cannot be read', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getRentalIdsInKvvArea')
      .mockResolvedValue({ ok: false, err: 'unknown' })
    jest
      .spyOn(leasingAdapter, 'getParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [space({})] })

    const res = await request(app.callback()).get('/lists/student-parking')

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('list-unavailable')
  })

  it('logs an error when the student area is missing', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getRentalIdsInKvvArea')
      .mockResolvedValue({ ok: false, err: 'kvv-area-not-found' })
    jest
      .spyOn(leasingAdapter, 'getParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [space({})] })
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
    const send = jest
      .spyOn(communicationAdapter, 'sendEmail')
      .mockResolvedValue({ ok: true, data: {} })

    const res = await request(app.callback())
      .post('/lists/student-apartments/send')
      .send({ recipient: savedSettings.recipient })

    expect(res.status).toBe(200)
    expect(list).toHaveBeenCalled()
    expect(leasingAdapter.getListSettings).toHaveBeenCalledWith(
      'student-apartments'
    )
    expect(res.body.content.filename).toBe(`studentlagenheter-${today}.xlsx`)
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
    jest.spyOn(leasingAdapter, 'getListSettings').mockResolvedValue({
      ok: true,
      data: { ...savedSettings, listId: 'student-parking' },
    })
    jest
      .spyOn(propertyBaseAdapter, 'getRentalIdsInKvvArea')
      .mockResolvedValue({ ok: false, err: 'unknown' })
    jest
      .spyOn(leasingAdapter, 'getParkingSpaceList')
      .mockResolvedValue({ ok: true, data: [space({})] })
    const send = jest.spyOn(communicationAdapter, 'sendEmail')

    const res = await request(app.callback())
      .post('/lists/student-parking/send')
      .send({ recipient: savedSettings.recipient })

    expect(res.status).toBe(500)
    expect(res.body.reason).toBe('list-unavailable')
    expect(send).not.toHaveBeenCalled()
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
