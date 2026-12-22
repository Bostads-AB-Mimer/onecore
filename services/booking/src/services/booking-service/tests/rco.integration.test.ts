import request from 'supertest'
import app from '../../../app'
import { db } from '../adapters/rco/db'
import { BookingError } from '../errors'
import * as service from '../service'

const now = new Date('2026-12-01T09:00:00.000Z')
const tomorrow = '2026-12-02'

const ids = {
  area: 0,
  laundry: 0,
  sauna: 0,
  householdA: 0,
  householdB: 0,
}

const insertId = async (
  table: string,
  idColumn: string,
  row: Record<string, unknown>
): Promise<number> => {
  const [inserted] = await db(table).insert(row, [idColumn])
  return Number(inserted[idColumn])
}

const addHousehold = async (rentalObjectCode: string, rightIds: number[]) => {
  const userId = await insertId('Users', 'PkUserNumber', {
    LastName: rentalObjectCode,
  })
  const householdId = await insertId('ZBookCardGroups', 'PkCardGroup', {
    FkUser: userId,
  })
  for (const rightId of rightIds) {
    await db('ZBookCardGroups_AccessGroups').insert({
      FkCardGroup: householdId,
      FkAccessGroup: rightId,
    })
  }
  return householdId
}

const seed = async () => {
  for (const table of [
    'ZBookArea',
    'ZBookCardGroups_AccessGroups',
    'ZBookCardGroups',
    'Users',
    'AccessGroups',
    'ZBookObjects',
    'ZBookObjectTypes',
    'Selections',
    'VElsBookingSchedules',
    'VElsDates',
  ]) {
    await db(table).del()
  }

  ids.area = await insertId('Selections', 'Number', {
    Name: 'Tvättstuga',
    Type: 3,
    Options: '¤wDayBookCount=31¤bName=Tvättstuga',
    RaSystem: 3,
  })
  const laundryType = await insertId('ZBookObjectTypes', 'PkObjectType', {
    Name: 'Tvätt',
    FkBookZone: ids.area,
    FkCategorie: 1,
    LocalId: 1,
  })
  const saunaType = await insertId('ZBookObjectTypes', 'PkObjectType', {
    Name: 'Bastu',
    FkBookZone: ids.area,
    FkCategorie: 3,
    LocalId: 2,
  })
  ids.laundry = await insertId('ZBookObjects', 'PkObject', {
    Name: 'Tvätt 1',
    Options: '¤wStopDateBegin=¤wStopDateEnd=',
    FkObjectType: laundryType,
    Unit: 8449,
    RaSystem: 3,
  })
  ids.sauna = await insertId('ZBookObjects', 'PkObject', {
    Name: 'Bastu',
    Options: '¤wStopDateBegin=20261224¤wStopDateEnd=20261226',
    FkObjectType: saunaType,
    Unit: 8449,
    RaSystem: 3,
  })

  const passes = [
    [7, 10],
    [10, 13],
    [13, 16],
    [16, 19],
    [19, 22],
  ]
  for (let day = 1; day <= 7; day++) {
    await db('VElsBookingSchedules').insert(
      passes.map(([start, end], index) => ({
        ExtraSchedule: 0,
        PkSelection: ids.area,
        DayNumber: day,
        SlotIndex: index,
        StartHour: start,
        StartMin: 0,
        EndHour: end,
        EndMin: 0,
        Bookable: 1,
      }))
    )
  }

  const right = await insertId('AccessGroups', 'Number', {
    NumberType: 3,
    Activedays: 'ABCDEFGHIJKL',
    Name: 'Tvättstuga',
    Blocked: 0,
    StartDate: '0',
    EndDate: '0',
    BookObjects: `${ids.laundry},${ids.sauna},`,
    AccessMonth: '8,0,8,0,0,0,',
    AccessMax: '2,0,1,0,0,0,',
  })
  ids.householdA = await addHousehold('123-456-78-0001', [right])
  ids.householdB = await addHousehold('123-456-78-0002', [right])
}

const rowsFor = (bookingId: number) =>
  db('ZBookArea').where('Number', bookingId)

const expectRejection = async (promise: Promise<unknown>, reason: string) => {
  await expect(promise).rejects.toBeInstanceOf(BookingError)
  await expect(promise).rejects.toMatchObject({ reason })
}

beforeEach(seed)

afterAll(async () => {
  await db.destroy()
})

describe('RCO booking against a database', () => {
  it('lists the objects the household may book', async () => {
    const objects = await service.getBookableObjects('123-456-78-0001', now)
    expect(objects.map((o) => o.name)).toEqual(['Bastu', 'Tvätt 1'])
  })

  it('reports an unknown rental object', async () => {
    await expectRejection(
      service.getBookableObjects('999-999-99-9999', now),
      'household-not-found'
    )
  })

  it('writes a booking row the way the panels do', async () => {
    const created = await service.createBooking(
      '123-456-78-0001',
      { objectId: ids.laundry, date: tomorrow, pass: 1 },
      now
    )

    expect(created).toMatchObject({
      objectId: ids.laundry,
      date: tomorrow,
      pass: 1,
      startsAt: '2026-12-02T09:00:00.000Z',
      endsAt: '2026-12-02T12:00:00.000Z',
    })
    const [row] = await rowsFor(created.id)
    expect(row).toMatchObject({
      Unit: 8449,
      FkBookObject: ids.laundry,
      FkCardGroup: ids.householdA,
      BookDate: '20261202',
      Pass: 1,
      Bits: 0,
      State: 1,
      IntervalId: null,
      RaStamp: '/20261201100000/ONECORE/20261201100000/ONECORE',
    })
  })

  it('shows the pass as own for the booker and taken for others', async () => {
    await service.createBooking(
      '123-456-78-0001',
      { objectId: ids.laundry, date: tomorrow, pass: 1 },
      now
    )

    const slotsA = await service.getSlots(
      '123-456-78-0001',
      ids.laundry,
      { from: tomorrow, to: tomorrow },
      now
    )
    const slotsB = await service.getSlots(
      '123-456-78-0002',
      ids.laundry,
      { from: tomorrow, to: tomorrow },
      now
    )
    expect(slotsA.map((s) => s.status)).toEqual([
      'free',
      'own',
      'free',
      'free',
      'free',
    ])
    expect(slotsB[1].status).toBe('taken')
  })

  it('refuses a pass that is already booked', async () => {
    await service.createBooking(
      '123-456-78-0001',
      { objectId: ids.laundry, date: tomorrow, pass: 1 },
      now
    )
    await expectRejection(
      service.createBooking(
        '123-456-78-0002',
        { objectId: ids.laundry, date: tomorrow, pass: 1 },
        now
      ),
      'slot-taken'
    )
  })

  it('lets only one of two simultaneous bookings of a pass through', async () => {
    const results = await Promise.allSettled([
      service.createBooking(
        '123-456-78-0001',
        { objectId: ids.laundry, date: tomorrow, pass: 2 },
        now
      ),
      service.createBooking(
        '123-456-78-0002',
        { objectId: ids.laundry, date: tomorrow, pass: 2 },
        now
      ),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(
      await db('ZBookArea').where({ BookDate: '20261202', Pass: 2 })
    ).toHaveLength(1)
  })

  it('enforces the limit on upcoming bookings per category', async () => {
    for (const pass of [0, 1]) {
      await service.createBooking(
        '123-456-78-0001',
        { objectId: ids.laundry, date: tomorrow, pass },
        now
      )
    }
    await expectRejection(
      service.createBooking(
        '123-456-78-0001',
        { objectId: ids.laundry, date: tomorrow, pass: 2 },
        now
      ),
      'concurrent-limit-reached'
    )
    await service.createBooking(
      '123-456-78-0001',
      { objectId: ids.sauna, date: tomorrow, pass: 2 },
      now
    )
  })

  it('refuses booking an object during its stop dates', async () => {
    await expectRejection(
      service.createBooking(
        '123-456-78-0001',
        { objectId: ids.sauna, date: '2026-12-24', pass: 0 },
        now
      ),
      'object-closed'
    )
  })

  it('lists and cancels the household bookings', async () => {
    const created = await service.createBooking(
      '123-456-78-0001',
      { objectId: ids.laundry, date: tomorrow, pass: 3 },
      now
    )
    expect(
      (await service.getHouseholdBookings('123-456-78-0001', now)).map(
        (b) => b.id
      )
    ).toEqual([created.id])

    await expectRejection(
      service.cancelBooking('123-456-78-0002', created.id, now),
      'booking-not-found'
    )
    await service.cancelBooking('123-456-78-0001', created.id, now)
    expect(await rowsFor(created.id)).toHaveLength(0)
  })

  it('refuses to cancel a booking the panel has started', async () => {
    const created = await service.createBooking(
      '123-456-78-0001',
      { objectId: ids.laundry, date: tomorrow, pass: 4 },
      now
    )
    await db('ZBookArea').where('Number', created.id).update({ Bits: 128 })
    await expectRejection(
      service.cancelBooking('123-456-78-0001', created.id, now),
      'booking-started'
    )
    expect(await rowsFor(created.id)).toHaveLength(1)
  })

  it('lists a pass that runs past midnight until it ends', async () => {
    await db('VElsBookingSchedules').insert(
      [1, 2, 3, 4, 5, 6, 7].map((day) => ({
        ExtraSchedule: 0,
        PkSelection: ids.area,
        DayNumber: day,
        SlotIndex: 5,
        StartHour: 22,
        StartMin: 0,
        EndHour: 2,
        EndMin: 0,
        Bookable: 1,
      }))
    )
    const created = await service.createBooking(
      '123-456-78-0001',
      { objectId: ids.laundry, date: '2026-12-01', pass: 5 },
      now
    )

    const afterMidnight = new Date('2026-12-01T23:30:00.000Z')
    expect(
      (
        await service.getHouseholdBookings('123-456-78-0001', afterMidnight)
      ).map((b) => b.id)
    ).toEqual([created.id])

    const afterEnd = new Date('2026-12-02T01:30:00.000Z')
    expect(
      await service.getHouseholdBookings('123-456-78-0001', afterEnd)
    ).toEqual([])
  })

  it('lists a booking whose pass is missing from the schedule without times', async () => {
    const [inserted] = await db('ZBookArea').insert(
      {
        Unit: 8449,
        FkBookObject: ids.laundry,
        FkCardGroup: ids.householdA,
        BookDate: '20261203',
        Pass: 9,
        Bits: 0,
        State: 1,
      },
      ['Number']
    )

    expect(
      await service.getHouseholdBookings('123-456-78-0001', now)
    ).toMatchObject([
      { id: inserted.Number, pass: 9, startsAt: null, endsAt: null },
    ])
  })

  it('treats a right with an unreadable end date as blocked', async () => {
    await db('AccessGroups').update({ EndDate: '2026-12-31' })
    expect(await service.getBookableObjects('123-456-78-0001', now)).toEqual([])
  })

  it('maps rejections to HTTP statuses', async () => {
    const response = await request(app.callback())
      .post('/households/123-456-78-0001/bookings')
      .send({ objectId: ids.laundry, date: '2020-01-01', pass: 0 })
    expect(response.status).toBe(422)
    expect(response.body).toMatchObject({ reason: 'outside-booking-window' })

    const invalid = await request(app.callback())
      .post('/households/123-456-78-0001/bookings')
      .send({ objectId: ids.laundry, date: '2026-02-30', pass: 0 })
    expect(invalid.status).toBe(400)

    const unknown = await request(app.callback()).get(
      '/households/999-999-99-9999/bookings'
    )
    expect(unknown.status).toBe(404)
    expect(unknown.body).toMatchObject({ reason: 'household-not-found' })
  })
})
