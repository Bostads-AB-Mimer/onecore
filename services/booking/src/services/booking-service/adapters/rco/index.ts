import { Knex } from 'knex'
import { logger } from '@onecore/utilities'
import { db } from './db'
import {
  fromRcoDate,
  isUnsetRcoDate,
  parseLimitList,
  parseNumberList,
  parseOptions,
  positiveIntegerOption,
  slotMinutes,
  toRcoDate,
} from './format'
import {
  AccessRight,
  BookingObject,
  HouseholdBooking,
  NewBooking,
  ObjectBooking,
  ScheduleSlot,
  SpecialDay,
} from '../../types'

const BOOKING_RIGHTS_GROUP_TYPE = 3
const NEW_BOOKING_BITS = 0
const NEW_BOOKING_STATE = 1
const DEFAULT_HORIZON_DAYS = 31
const LOCK_GRANTED_MIN_RESULT = 0

export class LockNotGrantedError extends Error {
  constructor(resource: string) {
    super(`Could not lock ${resource}`)
    this.name = 'LockNotGrantedError'
  }
}

type AccessRightRow = {
  id: number
  activeDays: string | null
  blocked: number | null
  startDate: string | null
  endDate: string | null
  bookObjects: string | null
  accessMonth: string | null
  accessMax: string | null
}

type BookingObjectRow = {
  id: number
  name: string | null
  unit: number | null
  raSystem: number | null
  options: string | null
  category: number | null
  areaId: number
  areaName: string | null
  areaOptions: string | null
}

type ScheduleRow = {
  areaId: number
  dayNumber: number
  pass: number
  startHour: number
  startMin: number
  endHour: number
  endMin: number
  bookable: number | null
}

type SpecialDayRow = {
  raSystem: number
  calendarDate: string
  dayNumber: number
}

type ObjectBookingRow = {
  id: number
  householdId: number | null
  objectId: number
  bookDate: string
  pass: number
  bits: number | null
}

type HouseholdBookingRow = ObjectBookingRow & {
  objectName: string | null
  raSystem: number | null
  category: number | null
  areaId: number | null
}

type LockResultRow = { result: number }

const toAccessRight = (row: AccessRightRow): AccessRight => {
  const validFrom = fromRcoDate(row.startDate)
  const validTo = fromRcoDate(row.endDate)
  const unreadableDate =
    (!isUnsetRcoDate(row.startDate) && validFrom === null) ||
    (!isUnsetRcoDate(row.endDate) && validTo === null)
  if (unreadableDate) {
    logger.warn({ accessGroup: row.id }, 'rcoAdapter.unreadableRightDate')
  }
  return {
    objectIds: parseNumberList(row.bookObjects),
    activeDays: row.activeDays ?? '',
    blocked: (row.blocked ?? 0) !== 0 || unreadableDate,
    validFrom,
    validTo,
    monthLimits: parseLimitList(row.accessMonth),
    concurrentLimits: parseLimitList(row.accessMax),
  }
}

const toBookingObject = (row: BookingObjectRow): BookingObject => {
  const options = parseOptions(row.options)
  const areaOptions = parseOptions(row.areaOptions)
  return {
    id: row.id,
    name: row.name?.trim() ?? '',
    unit: row.unit ?? 0,
    raSystem: row.raSystem ?? 0,
    category: row.category ?? 0,
    areaId: row.areaId,
    areaName: row.areaName?.trim() ?? '',
    horizonDays:
      positiveIntegerOption(areaOptions, 'wDayBookCount') ??
      DEFAULT_HORIZON_DAYS,
    closedFrom: fromRcoDate(options.get('wStopDateBegin') ?? null),
    closedTo: fromRcoDate(options.get('wStopDateEnd') ?? null),
  }
}

const toScheduleSlot = (row: ScheduleRow): ScheduleSlot => {
  const { start, end } = slotMinutes(
    row.startHour,
    row.startMin,
    row.endHour,
    row.endMin
  )
  return {
    areaId: row.areaId,
    dayNumber: row.dayNumber,
    pass: row.pass,
    start,
    end,
    bookable: (row.bookable ?? 0) !== 0,
  }
}

const toObjectBooking = (row: ObjectBookingRow): ObjectBooking | null => {
  const date = fromRcoDate(row.bookDate)
  return date
    ? {
        id: row.id,
        householdId: row.householdId,
        objectId: row.objectId,
        date,
        pass: row.pass,
        bits: row.bits ?? 0,
      }
    : null
}

const toHouseholdBooking = (
  row: HouseholdBookingRow
): HouseholdBooking | null => {
  const base = toObjectBooking(row)
  return base
    ? {
        ...base,
        objectName: row.objectName?.trim() ?? '',
        raSystem: row.raSystem,
        category: row.category,
        areaId: row.areaId,
      }
    : null
}

const isPresent = <T>(value: T | null): value is T => value !== null

export const getHouseholdIds = async (
  rentalObjectCode: string,
  conn: Knex = db
): Promise<number[]> => {
  try {
    const rows = await conn('Users as u')
      .join('ZBookCardGroups as cg', 'cg.FkUser', 'u.PkUserNumber')
      .where('u.LastName', rentalObjectCode)
      .select<{ householdId: number }[]>('cg.PkCardGroup as householdId')
    return rows.map((row) => row.householdId)
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.getHouseholdIds')
    throw err
  }
}

export const getAccessRights = async (
  householdId: number,
  conn: Knex = db
): Promise<AccessRight[]> => {
  try {
    const rows = await conn('ZBookCardGroups_AccessGroups as l')
      .join('AccessGroups as ag', 'ag.Number', 'l.FkAccessGroup')
      .where('l.FkCardGroup', householdId)
      .andWhere('ag.NumberType', BOOKING_RIGHTS_GROUP_TYPE)
      .select<AccessRightRow[]>(
        'ag.Number as id',
        'ag.Activedays as activeDays',
        'ag.Blocked as blocked',
        'ag.StartDate as startDate',
        'ag.EndDate as endDate',
        conn.raw('cast(ag.BookObjects as nvarchar(max)) as bookObjects'),
        'ag.AccessMonth as accessMonth',
        'ag.AccessMax as accessMax'
      )
    return rows.map(toAccessRight)
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.getAccessRights')
    throw err
  }
}

export const getObjects = async (
  objectIds: number[],
  conn: Knex = db
): Promise<BookingObject[]> => {
  if (objectIds.length === 0) return []
  try {
    const rows = await conn('ZBookObjects as o')
      .join('ZBookObjectTypes as t', 't.PkObjectType', 'o.FkObjectType')
      .join('Selections as s', 's.Number', 't.FkBookZone')
      .whereIn('o.PkObject', objectIds)
      .select<BookingObjectRow[]>(
        'o.PkObject as id',
        'o.Name as name',
        'o.Unit as unit',
        'o.RaSystem as raSystem',
        conn.raw('cast(o.Options as nvarchar(max)) as options'),
        't.FkCategorie as category',
        's.Number as areaId',
        's.Name as areaName',
        conn.raw('cast(s.Options as nvarchar(max)) as areaOptions')
      )
    return rows.map(toBookingObject)
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.getObjects')
    throw err
  }
}

export const getSchedules = async (
  areaIds: number[],
  conn: Knex = db
): Promise<ScheduleSlot[]> => {
  if (areaIds.length === 0) return []
  try {
    const rows = await conn('VElsBookingSchedules')
      .whereIn('PkSelection', areaIds)
      .andWhere((q) => q.where('ExtraSchedule', 0).orWhereNull('ExtraSchedule'))
      .select<ScheduleRow[]>(
        'PkSelection as areaId',
        'DayNumber as dayNumber',
        'SlotIndex as pass',
        'StartHour as startHour',
        'StartMin as startMin',
        'EndHour as endHour',
        'EndMin as endMin',
        'Bookable as bookable'
      )
    return rows.map(toScheduleSlot)
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.getSchedules')
    throw err
  }
}

export const getSpecialDays = async (
  raSystems: number[],
  from: string,
  to: string,
  conn: Knex = db
): Promise<SpecialDay[]> => {
  if (raSystems.length === 0) return []
  try {
    const rows = await conn('VElsDates')
      .whereIn('RaSystem', raSystems)
      .whereBetween('CalendarDate', [toRcoDate(from), toRcoDate(to)])
      .select<SpecialDayRow[]>(
        'RaSystem as raSystem',
        'CalendarDate as calendarDate',
        'DayNumber as dayNumber'
      )
    return rows
      .map((row) => {
        const date = fromRcoDate(row.calendarDate)
        return date
          ? { raSystem: row.raSystem, date, dayNumber: row.dayNumber }
          : null
      })
      .filter(isPresent)
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.getSpecialDays')
    throw err
  }
}

const objectBookingColumns = [
  'a.Number as id',
  'a.FkCardGroup as householdId',
  'a.FkBookObject as objectId',
  'a.BookDate as bookDate',
  'a.Pass as pass',
  'a.Bits as bits',
]

export const getObjectBookings = async (
  objectId: number,
  from: string,
  to: string,
  conn: Knex = db
): Promise<ObjectBooking[]> => {
  try {
    const rows = await conn('ZBookArea as a')
      .where('a.FkBookObject', objectId)
      .whereBetween('a.BookDate', [toRcoDate(from), toRcoDate(to)])
      .select<ObjectBookingRow[]>(objectBookingColumns)
    return rows.map(toObjectBooking).filter(isPresent)
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.getObjectBookings')
    throw err
  }
}

export const getHouseholdBookings = async (
  householdId: number,
  from: string,
  conn: Knex = db
): Promise<HouseholdBooking[]> => {
  try {
    const rows = await conn('ZBookArea as a')
      .leftJoin('ZBookObjects as o', 'o.PkObject', 'a.FkBookObject')
      .leftJoin('ZBookObjectTypes as t', 't.PkObjectType', 'o.FkObjectType')
      .where('a.FkCardGroup', householdId)
      .andWhere('a.BookDate', '>=', toRcoDate(from))
      .select<HouseholdBookingRow[]>(
        ...objectBookingColumns,
        'o.Name as objectName',
        'o.RaSystem as raSystem',
        't.FkCategorie as category',
        't.FkBookZone as areaId'
      )
    return rows.map(toHouseholdBooking).filter(isPresent)
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.getHouseholdBookings')
    throw err
  }
}

export const getBooking = async (
  bookingId: number,
  conn: Knex = db
): Promise<ObjectBooking | null> => {
  try {
    const row = await conn('ZBookArea as a')
      .where('a.Number', bookingId)
      .first<ObjectBookingRow | undefined>(objectBookingColumns)
    return row ? toObjectBooking(row) : null
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.getBooking')
    throw err
  }
}

export const insertBooking = async (
  booking: NewBooking,
  conn: Knex
): Promise<number> => {
  try {
    const [inserted] = await conn('ZBookArea').insert(
      {
        Unit: booking.unit,
        FkBookObject: booking.objectId,
        FkCardGroup: booking.householdId,
        BookDate: toRcoDate(booking.date),
        Pass: booking.pass,
        Bits: NEW_BOOKING_BITS,
        State: NEW_BOOKING_STATE,
        IntervalId: null,
        RaStamp: booking.raStamp,
      },
      ['Number'],
      { includeTriggerModifications: true }
    )
    return inserted.Number
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.insertBooking')
    throw err
  }
}

export const deleteUnstartedBooking = async (
  bookingId: number,
  householdId: number,
  conn: Knex = db
): Promise<number> => {
  try {
    return await conn('ZBookArea')
      .where('Number', bookingId)
      .andWhere('FkCardGroup', householdId)
      .andWhere('Bits', NEW_BOOKING_BITS)
      .del()
  } catch (err: unknown) {
    logger.error({ err }, 'rcoAdapter.deleteUnstartedBooking')
    throw err
  }
}

export const isUnstarted = (booking: ObjectBooking) =>
  booking.bits === NEW_BOOKING_BITS

const acquireLock = async (
  trx: Knex.Transaction,
  resource: string,
  timeoutMs: number
) => {
  const rows = await trx.raw<LockResultRow[]>(
    `declare @result int;
     exec @result = sp_getapplock @Resource = ?, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = ?;
     select @result as result;`,
    [resource, timeoutMs]
  )
  if ((rows[0]?.result ?? -1) < LOCK_GRANTED_MIN_RESULT) {
    throw new LockNotGrantedError(resource)
  }
}

export const inLockedTransaction = async <T>(
  resources: string[],
  timeoutMs: number,
  work: (trx: Knex.Transaction) => Promise<T>
): Promise<T> => {
  let workFailed = false
  try {
    return await db.transaction(async (trx) => {
      for (const resource of resources) {
        await acquireLock(trx, resource, timeoutMs)
      }
      try {
        return await work(trx)
      } catch (err: unknown) {
        workFailed = true
        throw err
      }
    })
  } catch (err: unknown) {
    if (!workFailed && !(err instanceof LockNotGrantedError)) {
      logger.error({ err }, 'rcoAdapter.inLockedTransaction')
    }
    throw err
  }
}
