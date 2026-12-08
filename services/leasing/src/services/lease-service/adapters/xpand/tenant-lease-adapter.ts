import {
  Lease,
  Contact,
  WaitingList,
  WaitingListType,
  leasing,
} from '@onecore/types'

import {
  contactDetailsMode,
  escapeLike,
  logger,
  paginateKnex,
  PaginatedResponse,
  placeholderEmailAddress,
  placeholderPhoneNumber,
} from '@onecore/utilities'
import { Knex } from 'knex'
import { Context } from 'koa'
import { AdapterResult } from '../types'
import { xpandDb } from './xpandDb'
import { XPAND_HYOBT_AVTALSMALL } from './lease-search-adapter'
import { trimRow } from '../utils'
import { leaseTypes } from '../../../../constants/leaseTypes'
import transformFromXPandDb from '../../helpers/transformFromXPandDb'

interface GetLeasesOptions {
  includeUpcomingLeases: boolean
  includeTerminatedLeases: boolean
  includeRentInfo?: boolean // defaults to true for backwards compatibility
  includeNonTenantLeases?: boolean
  includeNonTenantContacts?: boolean
}

type PartialLease = {
  leaseId: Lease['leaseId']
  leaseStartDate: Lease['leaseStartDate']
  lastDebitDate: Lease['lastDebitDate']
  terminationDate: Lease['terminationDate']
}

// Xpand queue (bkkty.bkktyben) for the internal parking space queue.
const PARKING_SPACE_QUEUE_NAME = 'Bilplats (intern)'
// Xpand lease contact type (hyavk.keyhyakt) for the lease holder.
const LEASE_HOLDER_CONTACT_TYPE = 'INNEHAVARE'

const calculateQueuePoints = (queueTime: Date): number => {
  const stripDate = (date: Date): Date => {
    return new Date(
      Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
    )
  }

  return (
    (stripDate(new Date()).getTime() - stripDate(queueTime).getTime()) /
    (1000 * 3600 * 24)
  )
}

const getParkingSpaceWaitingList = (
  rows: Array<any>
): WaitingList | undefined => {
  const parkingSpaceQueueTime =
    rows
      .filter((r) => r.queueName == PARKING_SPACE_QUEUE_NAME)
      .map((r) => r.queueTime)
      .shift() ?? undefined

  if (parkingSpaceQueueTime)
    return {
      queueTime: parkingSpaceQueueTime,
      queuePoints: calculateQueuePoints(parkingSpaceQueueTime),
      type: WaitingListType.ParkingSpace,
    }
}

const getHousingWaitingList = (rows: Array<any>): WaitingList | undefined => {
  const housingQueueTime =
    rows
      .filter((r) => r.queueName == 'Bostad')
      .map((r) => r.queueTime)
      .shift() ?? undefined

  if (housingQueueTime)
    return {
      queueTime: housingQueueTime,
      queuePoints: calculateQueuePoints(housingQueueTime),
      type: WaitingListType.Housing,
    }
}

const getStorageWaitingList = (rows: Array<any>): WaitingList | undefined => {
  const storageQueueTime =
    rows
      .filter((r) => r.queueName == 'Förråd (intern)')
      .map((r) => r.queueTime)
      .shift() ?? undefined

  if (storageQueueTime)
    return {
      queueTime: storageQueueTime,
      queuePoints: calculateQueuePoints(storageQueueTime),
      type: WaitingListType.Storage,
    }
}

type ContactPhoneNumber = NonNullable<Contact['phoneNumbers']>[number]

const REDACTED = 'redacted'

const pickContactDetails = (
  contactCode: string,
  emailAddress: string | null | undefined,
  phoneNumbers: ContactPhoneNumber[],
  protectedIdentity: boolean
): { emailAddress: string | undefined; phoneNumbers: ContactPhoneNumber[] } => {
  const mode = contactDetailsMode()
  if (mode === 'real') {
    return {
      emailAddress:
        emailAddress == null || protectedIdentity ? undefined : emailAddress,
      phoneNumbers,
    }
  }
  if (mode === 'redacted' || protectedIdentity) {
    return {
      emailAddress: REDACTED,
      phoneNumbers: phoneNumbers.map((p) => ({ ...p, phoneNumber: REDACTED })),
    }
  }
  const code = contactCode.trim()
  return {
    emailAddress:
      emailAddress == null ? undefined : placeholderEmailAddress(code),
    phoneNumbers: phoneNumbers.map((p) => ({
      ...p,
      phoneNumber: placeholderPhoneNumber(code),
    })),
  }
}

const transformFromDbContact = (
  rows: Array<any>,
  phoneNumbers: any,
  leaseIds: string[],
  isTenant: boolean
): Contact => {
  const row = trimRow(rows[0])
  const protectedIdentity = row.protectedIdentity !== null
  const deceased = row.deceased !== null
  const emigrated = row.emigrated !== null
  const noAdvertising =
    row.noAdvertising == null ? false : row.noAdvertising !== 0

  const contact = {
    contactCode: row.contactCode,
    contactKey: row.contactKey,
    firstName: protectedIdentity ? undefined : row.firstName,
    lastName: protectedIdentity ? undefined : row.lastName,
    fullName: protectedIdentity ? undefined : row.fullName,
    leaseIds,
    nationalRegistrationNumber: protectedIdentity
      ? undefined
      : row.nationalRegistrationNumber,
    birthDate: protectedIdentity ? undefined : row.birthDate,
    ...(row.street || row.street2 || row.postalCode || row.city
      ? {
          address: {
            street: row.street,
            street2: row.street2,
            number: '',
            postalCode: row.postalCode,
            city: row.city,
          },
        }
      : {}),
    ...pickContactDetails(
      row.contactCode,
      row.emailAddress,
      phoneNumbers,
      protectedIdentity
    ),
    isTenant,
    parkingSpaceWaitingList: getParkingSpaceWaitingList(rows),
    housingWaitingList: getHousingWaitingList(rows),
    storageWaitingList: getStorageWaitingList(rows),
    specialAttention: !!row.specialAttention,
    protectedIdentity: protectedIdentity,
    deceased: deceased,
    emigrated: emigrated,
    noAdvertising: noAdvertising,
  }

  return contact
}

// TODO: NON-TENANT-CONTACTS
const getResidentialAreaByRentalPropertyId = async (
  rentalPropertyId: string
): Promise<AdapterResult<{ code: any; caption: any } | undefined, unknown>> => {
  try {
    const rows = await xpandDb
      .from('babya')
      .select('babya.code', 'babya.caption')
      .innerJoin('bafst', 'bafst.keybabya', 'babya.keybabya')
      .innerJoin('babuf', 'bafst.keycmobj', 'babuf.keyobjfst')
      .where('babuf.hyresid', rentalPropertyId)
      .limit(1)

    if (!rows?.length) {
      return { ok: true, data: undefined }
    }
    //remove whitespaces from xpand and return
    return {
      ok: true,
      data: {
        code: rows[0].code.replace(/\s/g, ''),
        caption: rows[0].caption.replace(/\s/g, ''),
      },
    }
  } catch (err) {
    logger.error(err, 'tenantLeaseAdapter.getResidentialAreaByRentalPropertyId')
    return { ok: false, err }
  }
}

// Xpand contact code prefixes: P = private person, F = company,
// K = municipal/public-sector customer (e.g. K010000 Västerås Stad).
// Both F and K count as companies when filtering search results.
const applyContactTypeFilter = (
  qb: Knex.QueryBuilder,
  contactType?: 'company' | 'person'
) => {
  if (contactType === 'company') {
    qb.andWhere((builder) => {
      builder
        .where('cmctc.cmctckod', 'like', 'F%')
        .orWhere('cmctc.cmctckod', 'like', 'K%')
    })
  } else if (contactType === 'person') {
    qb.andWhere('cmctc.cmctckod', 'like', 'P%')
  }
}

// Adds the role flags of each hit as EXISTS subqueries, so the roles come
// back in the same query as the hits instead of one lookup per contact.
// SQL Server compares the space-padded char codes ignoring trailing blanks.
//
// isTenant matches the customer page, which shows "Hyresgäst" only for a
// current or upcoming housing lease (parseLeasesForHousingContracts): a lease
// of a housing lease type that is not deleted, not a template, not annulled
// (makuldatum) and whose last debit day is not today or earlier. The dates are
// compared as days in SQL Server, so the app server's time zone can't shift them.
const selectContactSearchRoles = (qb: Knex.QueryBuilder) =>
  qb.select(
    xpandDb.raw(
      `CASE WHEN EXISTS (
        SELECT 1 FROM hyavk
        INNER JOIN hyobj ON hyobj.keyhyobj = hyavk.keyhyobj
        INNER JOIN hyhav ON hyhav.keyhyhav = hyobj.keyhyhav
        WHERE hyavk.keycmctc = cmctc.keycmctc AND hyavk.keyhyakt = ?
          AND hyhav.hyhavben IN (?, ?)
          AND hyobj.deletemark = 0
          AND hyobj.keyhyobt <> ?
          AND hyobj.makuldatum IS NULL
          AND (
            hyobj.sistadeb IS NULL
            OR CAST(hyobj.sistadeb AS date) > CAST(GETDATE() AS date)
          )
      ) THEN 1 ELSE 0 END as isTenant`,
      [
        LEASE_HOLDER_CONTACT_TYPE,
        leaseTypes.housingContract,
        leaseTypes.cooperativeTenancyContract,
        XPAND_HYOBT_AVTALSMALL,
      ]
    ),
    xpandDb.raw(
      `CASE WHEN EXISTS (
        SELECT 1 FROM bkqte
        INNER JOIN bkkty ON bkkty.keybkkty = bkqte.keybkkty
        WHERE bkqte.keycmctc = cmctc.keycmctc AND bkkty.bkktyben = ?
      ) THEN 1 ELSE 0 END as isParkingSpaceApplicant`,
      [PARKING_SPACE_QUEUE_NAME]
    )
  )

type ContactSearchHit = leasing.v1.ContactSearchHit

type ContactSearchRow = {
  contactCode: string
  fullName: string | null
  isTenant: number
  isParkingSpaceApplicant: number
  // Only selected by the phone number search; NULL in Xpand comes as null.
  nationalRegistrationNumber?: string | null
  // cmctc.lagsokt: set (not NULL) for a protected identity.
  protectedIdentity: unknown
}

const toContactSearchHit = (row: ContactSearchRow): ContactSearchHit => {
  // As in transformFromDbContact: a protected identity never shows its
  // name or national registration number.
  const protectedIdentity = row.protectedIdentity !== null
  return {
    contactCode: row.contactCode,
    // Core validates the response, so a NULL name must not fail the search.
    fullName: protectedIdentity ? '' : (row.fullName ?? ''),
    protectedIdentity,
    isTenant: row.isTenant === 1,
    isParkingSpaceApplicant: row.isParkingSpaceApplicant === 1,
    ...(!protectedIdentity &&
      row.nationalRegistrationNumber != null && {
        nationalRegistrationNumber: row.nationalRegistrationNumber,
      }),
  }
}

// A LIKE pattern for values that start with the user's input, which is
// escaped so %, _ and [ match literally. Use with `ESCAPE '\'`.
const startsWithPattern = (q: string) => `${escapeLike(q)}%`

const getContactsDataBySearchQuery = async (
  q: string,
  contactType?: 'company' | 'person'
): Promise<AdapterResult<ContactSearchHit[], 'internal-error'>> => {
  try {
    const isEmailSearch = q.includes('@')
    const isPhoneNumberSearch = /^[0+][\d\-+]*$/.test(q)

    const query = xpandDb
      .from('cmctc')
      .select(
        'cmctc.cmctckod as contactCode',
        'cmctc.cmctcben as fullName',
        'cmctc.lagsokt as protectedIdentity'
      )
      .modify(selectContactSearchRoles)
      .modify((qb) => applyContactTypeFilter(qb, contactType))
      // Never return contacts marked as deleted, whatever the search type.
      .where('cmctc.deletemark', '=', '0')
      .limit(10)

    if (isEmailSearch) {
      // Email search only
      query.where(
        'cmctc.keycmobj',
        'in',
        xpandDb
          .select('keycmobj')
          .from('cmeml')
          .whereRaw("cmemlben LIKE ? ESCAPE '\\'", [startsWithPattern(q)])
      )
    } else if (isPhoneNumberSearch) {
      query.select('cmctc.persorgnr as nationalRegistrationNumber').where(
        'cmctc.keycmobj',
        'in',
        xpandDb
          .select('keycmobj')
          .from('cmtel')
          .whereRaw("cmtelben LIKE ? ESCAPE '\\'", [startsWithPattern(q)])
      )
    } else {
      // Name/code/PNR search
      const searchTerms = q
        .trim()
        .split(/\s+/)
        .filter((word) => word.length > 0)
        .map((word) => `"${word}*"`)
        .join(' AND ')

      query.where((builder) => {
        builder.whereRaw("cmctc.cmctckod LIKE ? ESCAPE '\\'", [
          startsWithPattern(q),
        ])
        builder.orWhereRaw("cmctc.persorgnr LIKE ? ESCAPE '\\'", [
          startsWithPattern(q),
        ])
        if (searchTerms) {
          builder.orWhereRaw('CONTAINS(cmctc.cmctcben, ?)', [searchTerms])
        }
      })
    }

    const rows: ContactSearchRow[] = await query

    return {
      ok: true,
      data: rows.map(toContactSearchHit),
    }
  } catch (err) {
    logger.error({ err }, 'tenant-lease-adapter.getContactsDataBySearchQuery')
    return {
      ok: false,
      err: 'internal-error',
    }
  }
}

/**
 * Paginated contact search
 * @param q - Search query string
 * @param ctx - Koa context for pagination params
 * @returns Paginated response with contacts
 */
const searchContactsPaginated = async (
  q: string,
  ctx: Context
): Promise<PaginatedResponse<{ contactCode: string; fullName: string }>> => {
  const isEmailSearch = q.includes('@')
  const isPhoneNumberSearch = /^[0+][\d\-+]*$/.test(q)

  if (isEmailSearch) {
    const query = xpandDb
      .from('cmctc')
      .select('cmctc.cmctckod as contactCode', 'cmctc.cmctcben as fullName')
      .where(
        'cmctc.keycmobj',
        'in',
        xpandDb
          .select('keycmobj')
          .from('cmeml')
          .where('cmemlben', 'like', `${q}%`)
      )

    return paginateKnex(query, ctx)
  }

  if (isPhoneNumberSearch) {
    const query = xpandDb
      .from('cmctc')
      .select('cmctc.cmctckod as contactCode', 'cmctc.cmctcben as fullName')
      .where(
        'cmctc.keycmobj',
        'in',
        xpandDb
          .select('keycmobj')
          .from('cmtel')
          .where('cmtelben', 'like', `${q}%`)
      )
      .where('cmctc.deletemark', '=', '0')
      .orderBy('cmctc.cmctcben', 'asc')

    return paginateKnex(query, ctx)
  }

  // Split into terms - all must match name (AND), or match contactCode/persorgnr
  const searchTerms = q
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)

  const query = xpandDb
    .from('cmctc')
    .select('cmctc.cmctckod as contactCode', 'cmctc.cmctcben as fullName')
    .where('cmctc.deletemark', '=', '0')
    .where((builder) => {
      builder.where('cmctc.cmctckod', 'like', `${q}%`)
      builder.orWhere('cmctc.persorgnr', 'like', `${q}%`)
      // Name search - all terms must match
      builder.orWhere((builder) => {
        for (const term of searchTerms) {
          builder.where('cmctc.cmctcben', 'like', `%${term}%`)
        }
      })
    })
    .orderBy('cmctc.cmctcben', 'asc')

  return paginateKnex(query, ctx)
}

/**
 * Get contacts eligible for deceased/protected identity checks (paginated)
 * Returns person contacts that:
 * - Are not deleted
 * - Have contact code starting with 'P' (persons, not organizations)
 * - Have valid national registration numbers (not organizations, not test numbers, no letters)
 * - Are not already marked as deceased
 * - Have non-empty personnummer
 * - Have personnummer with valid length (10-12 digits)
 * - Are not samordningsnummer (coordination numbers with day > 31)
 *
 * @param ctx - Koa context for pagination params
 * @returns Paginated response with identity check contacts
 */
const getContactsForIdentityCheck = async (
  ctx: Context
): Promise<
  PaginatedResponse<{ contactCode: string; nationalRegistrationNumber: string }>
> => {
  const query = xpandDb
    .from('cmctc')
    .select(
      'cmctc.cmctckod as contactCode',
      'cmctc.persorgnr as nationalRegistrationNumber'
    )
    .where('cmctc.deletemark', '=', 0)
    .where('cmctc.cmctckod', 'like', 'P%')
    .whereNot('cmctc.persorgnr', 'like', '55%')
    .whereNot('cmctc.persorgnr', 'like', '1900%')
    .whereRaw("cmctc.persorgnr NOT LIKE '%[A-Za-z]%'")
    .whereNull('cmctc.avliden')
    .whereNot('cmctc.persorgnr', '=', '')
    .whereRaw('LEN(cmctc.persorgnr) >= 10')
    .whereRaw('LEN(cmctc.persorgnr) <= 12')
    .whereRaw('TRY_CAST(SUBSTRING(cmctc.persorgnr, 7, 2) AS INT) <= 31')
    .orderBy('cmctc.cmctckod', 'asc')

  return paginateKnex(query, ctx)
}

const getContactByNationalRegistrationNumber = async (
  nationalRegistrationNumber: string,
  includeTerminatedLeases: boolean,
  includeNonTenantLeases: boolean = false
) => {
  const rows = await getContactQuery().where({
    persorgnr: nationalRegistrationNumber,
  })

  if (rows && rows.length > 0) {
    const phoneNumbers = await getPhoneNumbersForContact(rows[0].keycmobj)
    const { leaseIds, isLeaseHolder } = await getLeaseIds(
      rows[0].contactKey,
      includeTerminatedLeases,
      includeNonTenantLeases
    )
    return transformFromDbContact(rows, phoneNumbers, leaseIds, isLeaseHolder)
  }

  return null
}

const getContactByContactCode = async (
  contactKey: string,
  includeTerminatedLeases: boolean,
  includeNonTenantLeases: boolean = false
): Promise<AdapterResult<Contact | null, unknown>> => {
  try {
    const rows = await getContactQuery().where({ cmctckod: contactKey })
    if (!rows?.length) {
      return { ok: true, data: null }
    }

    const phoneNumbers = await getPhoneNumbersForContact(rows[0].keycmobj)
    const { leaseIds, isLeaseHolder } = await getLeaseIds(
      rows[0].contactKey,
      includeTerminatedLeases,
      includeNonTenantLeases
    )

    const contact = transformFromDbContact(
      rows,
      phoneNumbers,
      leaseIds,
      isLeaseHolder
    )

    return {
      ok: true,
      data: contact,
    }
  } catch (err) {
    logger.error(err, 'tenantLeaseAdapter.getContactByContactCode')
    return { ok: false, err }
  }
}

const getContactByPhoneNumber = async (
  phoneNumber: string,
  includeTerminatedLeases: boolean,
  includeNonTenantLeases: boolean = false
) => {
  const keycmobj = await getContactForPhoneNumber(phoneNumber)
  if (keycmobj && keycmobj.length > 0) {
    const rows = await getContactQuery().where({
      'cmctc.keycmobj': keycmobj[0].keycmobj,
    })

    if (rows && rows.length > 0) {
      const phoneNumbers = await getPhoneNumbersForContact(rows[0].keycmobj)
      const { leaseIds, isLeaseHolder } = await getLeaseIds(
        rows[0].contactKey,
        includeTerminatedLeases,
        includeNonTenantLeases
      )
      return transformFromDbContact(rows, phoneNumbers, leaseIds, isLeaseHolder)
    }
  }
}

const getContactsByLeaseId = async (
  leaseId: string,
  includeNonTenantContacts: boolean = false
) => {
  const rows = await xpandDb
    .from('hyavk')
    .select(
      'hyavk.keycmctc as contactKey',
      'hyavk.keyhyakt as leaseContactType'
    )
    .innerJoin('hyobj', 'hyobj.keyhyobj', 'hyavk.keyhyobj')
    .where({ hyobjben: leaseId })

  let junctionRows = rows

  if (!includeNonTenantContacts) {
    junctionRows = junctionRows.filter(isLeaseHolderRelation)
  }

  const contacts = await Promise.all(
    junctionRows.map(async (row) => {
      const contactRows = await getContactQuery().where({
        'cmctc.keycmctc': row.contactKey,
      })

      if (contactRows && contactRows.length > 0) {
        const phoneNumbers = await getPhoneNumbersForContact(
          contactRows[0].keycmobj
        )
        const contact = transformFromDbContact(
          contactRows,
          phoneNumbers,
          [],
          false
        )
        return {
          ...contact,
          leaseContactType: (row.leaseContactType as string)?.trim(),
        }
      }
      return null
    })
  )

  return contacts.filter((c) => c !== null)
}

const getContactQuery = () => {
  return (
    xpandDb
      .from('cmctc')
      .select(
        'cmctc.cmctckod as contactCode',
        'cmctc.fnamn as firstName',
        'cmctc.enamn as lastName',
        'cmctc.cmctcben as fullName',
        'cmctc.persorgnr as nationalRegistrationNumber',
        'cmctc.birthdate as birthDate',
        'cmadr.adress1 as street',
        'cmadr.adress2 as street2',
        'cmadr.adress3 as postalCode',
        'cmadr.adress4 as city',
        'cmeml.cmemlben as emailAddress',
        'cmctc.keycmobj as keycmobj',
        'cmctc.keycmctc as contactKey',
        'bkkty.bkktyben as queueName',
        'bkqte.quetime as queueTime',
        'cmctc.lagsokt as protectedIdentity',
        'cmctc.utslag as specialAttention',
        'cmctc.avliden as deceased',
        'cmctc.konkurs as emigrated',
        'cmctc.blockinfo as noAdvertising'
      )
      .leftJoin('cmadr', function () {
        this.on('cmadr.keycode', '=', 'cmctc.keycmobj')
          .andOn(function () {
            this.onNull('cmadr.fdate').orOn(
              'cmadr.fdate',
              '<=',
              xpandDb.raw('CAST(GETDATE() AS DATE)')
            )
          })
          .andOn(function () {
            this.onNull('cmadr.tdate').orOn(
              'cmadr.tdate',
              '>=',
              xpandDb.raw('CAST(GETDATE() AS DATE)')
            )
          })
      })
      .leftJoin('cmeml', function () {
        this.on('cmeml.keycmobj', '=', 'cmctc.keycmobj').andOn(
          'cmeml.main',
          '=',
          xpandDb.raw('1')
        )
      })
      .leftJoin('bkqte', 'bkqte.keycmctc', 'cmctc.keycmctc')
      .leftJoin('bkkty', 'bkkty.keybkkty', 'bkqte.keybkkty')
      .where('cmctc.deletemark', '=', '0')
      // Sort addresses so that those with a non-null fdate come first (ordered by fdate ascending), and addresses with fdate = null come last.
      // This is to prioritize addresses with a defined start date.
      .orderByRaw(
        'CASE WHEN cmadr.fdate IS NULL THEN 1 ELSE 0 END, cmadr.fdate ASC'
      )
  )
}

const getPhoneNumbersForContact = async (keycmobj: string) => {
  let rows = await xpandDb
    .from('cmtel')
    .select(
      'cmtelben as phoneNumber',
      'keycmtet as type',
      'main as isMainNumber'
    )
    .where({ keycmobj: keycmobj })

  rows = rows.map((row) => {
    const trimmed = trimRow(row)
    // Xpand stores 'main' as a 0/1 bit — Contact.phoneNumbers declares a boolean
    return { ...trimmed, isMainNumber: Boolean(trimmed.isMainNumber) }
  })

  return rows
}

const getContactForPhoneNumber = async (phoneNumber: string) => {
  const rows = await xpandDb
    .from('cmtel')
    .select('keycmobj as keycmobj')
    .where({ cmtelben: phoneNumber })
  return rows
}

//todo: extend with type of lease? the type is found in hyhav.hyhavben
//todo: be able to filter on active contracts
const getLeaseIds = async (
  keycmctc: string,
  includeTerminatedLeases: boolean,
  includeNonTenantLeases: boolean = false
) => {
  const rows = await xpandDb
    .from('hyavk')
    .select(
      'hyobj.hyobjben as leaseId',
      'hyobj.fdate as leaseStartDate',
      'hyobj.sistadeb as lastDebitDate',
      'hyavk.keyhyakt as leaseContactType'
    )
    .innerJoin('hyobj', 'hyobj.keyhyobj', 'hyavk.keyhyobj')
    .where({ keycmctc: keycmctc })

  let leases = rows

  if (!includeTerminatedLeases) {
    leases = leases.filter(isLeaseActive)
  }

  if (!includeNonTenantLeases) {
    leases = leases.filter(isLeaseHolderRelation)
  }

  return {
    leaseIds: leases.map((x) => x.leaseId),
    isLeaseHolder: rows.some(isLeaseHolderRelation),
  }
}
// TODO: NON-TENANT-CONTACTS
const getLeases = async (leaseIds: string[]) => {
  const rows = await xpandDb
    .from('hyobj')
    .select(
      'hyobj.hyobjben as leaseId',
      'hyhav.hyhavben as leaseType',
      'hyobj.uppsagtav as noticeGivenBy',
      'hyobj.avtalsdat as contractDate',
      'hyobj.sistadeb as lastDebitDate',
      'hyobj.godkdatum as approvalDate',
      'hyobj.uppsdatum as noticeDate',
      'hyobj.fdate as fromDate',
      'hyobj.tdate as toDate',
      'hyobj.uppstidg as noticeTimeTenant',
      'hyobj.onskflytt AS preferredMoveOutDate',
      'hyobj.makuldatum AS terminationDate'
    )
    .innerJoin('hyhav', 'hyhav.keyhyhav', 'hyobj.keyhyhav')
    .whereIn('hyobj.hyobjben', leaseIds)

  return rows.map((row) => transformFromXPandDb.toLease(row, [], []))
}

const getContacts = async (contactCodes: string[]) => {
  const rows = await xpandDb
    .from('cmctc')
    .select(
      'cmctc.cmctckod as contactCode',
      'cmctc.fnamn as firstName',
      'cmctc.enamn as lastName',
      'cmctc.cmctcben as fullName',
      'cmctc.persorgnr as nationalRegistrationNumber',
      'cmctc.birthdate as birthDate',
      'cmadr.adress1 as street',
      'cmadr.adress3 as postalCode',
      'cmadr.adress4 as city',
      'cmeml.cmemlben as emailAddress',
      'cmtel.cmtelben as phoneNumber',
      'cmctc.keycmobj as keycmobj',
      'cmctc.keycmctc as contactKey',
      'cmctc.lagsokt as protectedIdentity',
      'cmctc.avliden as deceased',
      'cmctc.utslag as specialAttention',
      'cmctc.konkurs as emigrated',
      'cmctc.blockinfo as noAdvertising'
    )
    .leftJoin('cmadr', 'cmadr.keycode', 'cmctc.keycmobj')
    .leftJoin('cmeml', function () {
      this.on('cmeml.keycmobj', '=', 'cmctc.keycmobj').andOn(
        'cmeml.main',
        '=',
        xpandDb.raw('1')
      )
    })
    .leftJoin('cmtel', function () {
      this.on('cmtel.keycmobj', '=', 'cmctc.keycmobj').andOn(
        'cmtel.main',
        '=',
        xpandDb.raw('1')
      )
    })
    // Only include addresses where fdate is null or in the past, and tdate is null or in the future (i.e. currently valid)
    .where(function () {
      this.whereNull('cmadr.fdate').orWhere('cmadr.fdate', '<=', new Date())
    })
    .where(function () {
      this.whereNull('cmadr.tdate').orWhere('cmadr.tdate', '>=', new Date())
    })
    .where('cmctc.deletemark', '=', '0')
    .whereIn('cmctc.cmctckod', contactCodes)

  return rows.map((row: any): Contact => {
    const protectedIdentity = row.protectedIdentity !== null
    const deceased = row.deceased !== null
    const emigrated = row.emigrated !== null
    const noAdvertising =
      row.noAdvertising == null ? false : row.noAdvertising !== 0
    return {
      contactCode: row.contactCode,
      contactKey: row.contactKey,
      firstName: protectedIdentity ? undefined : row.firstName,
      lastName: protectedIdentity ? undefined : row.lastName,
      fullName: protectedIdentity ? undefined : row.fullName,
      nationalRegistrationNumber: protectedIdentity
        ? undefined
        : row.nationalRegistrationNumber,
      birthDate: protectedIdentity ? undefined : row.birthDate,
      address: {
        street: row.street,
        number: '',
        postalCode: row.postalCode,
        city: row.city,
      },
      ...pickContactDetails(
        row.contactCode,
        row.emailAddress,
        row.phoneNumber
          ? [
              {
                phoneNumber: row.phoneNumber,
                type: '',
                isMainNumber: true,
              },
            ]
          : [],
        protectedIdentity
      ),
      isTenant: false,
      specialAttention: !!row.specialAttention,
      protectedIdentity: protectedIdentity,
      deceased: deceased,
      emigrated: emigrated,
      noAdvertising: noAdvertising,
    }
  })
}
// END TODO: NON-TENANT-CONTACTS

const filterLeasesByOptions = (
  leases: Array<Lease>,
  options: GetLeasesOptions
) => {
  return leases
    .filter((lease) => !lease.leaseId.includes('M'))
    .filter((lease) => {
      if (options.includeTerminatedLeases && options.includeUpcomingLeases) {
        return true
      }

      if (!options.includeTerminatedLeases && !options.includeUpcomingLeases) {
        return isLeaseActive(lease)
      }

      if (options.includeTerminatedLeases && !options.includeUpcomingLeases) {
        return isLeaseActive(lease) || isLeaseTerminated(lease)
      }

      if (!options.includeTerminatedLeases && options.includeUpcomingLeases) {
        return isLeaseActive(lease) || isLeaseUpcoming(lease)
      }

      return false
    })
}

const isLeaseHolderRelation = (x: { leaseContactType: unknown }) =>
  (x.leaseContactType as string)?.trim() === LEASE_HOLDER_CONTACT_TYPE

const isLeaseActive = (lease: Lease | PartialLease): boolean => {
  return !isLeaseUpcoming(lease) && !isLeaseTerminated(lease)
}

const isLeaseUpcoming = (lease: Lease | PartialLease): boolean => {
  const { leaseStartDate } = lease
  const currentDate = formatDate(new Date())

  return currentDate < formatDate(leaseStartDate)
}

const isLeaseTerminated = (lease: Lease | PartialLease): boolean => {
  const { lastDebitDate, terminationDate } = lease
  const currentDate = formatDate(new Date())

  const isLastDebitDatePassed = lastDebitDate
    ? currentDate > formatDate(lastDebitDate)
    : false
  const isTerminationDatePassed = terminationDate
    ? currentDate > formatDate(terminationDate)
    : false

  return isLastDebitDatePassed || isTerminationDatePassed
}

const formatDate = (date: Date) => {
  return date.toISOString().split('T')[0]
}

/**
 * The ids (`<rental object code>/NN`) of every lease Xpand has on the rental
 * object, ended and voided (/NNM) ones included, so a lease created in Tenfast
 * can continue the numbering (AVTAL-612).
 */
const getLeaseIdsByRentalObjectCode = async (
  rentalObjectCode: string
): Promise<AdapterResult<string[], 'could-not-get-lease-ids'>> => {
  try {
    // [, % and _ are wildcards in a LIKE pattern. The pattern is cast to the
    // column's type: a string binding is sent as NVARCHAR, and comparing the
    // VARCHAR column with it converts the column on every row, so SQL Server
    // cannot use its index.
    const pattern = `${rentalObjectCode.replace(/[[%_]/g, '[$&]')}/%`
    const rows: Array<{ leaseId: string }> = await xpandDb
      .from('hyobj')
      .select('hyobj.hyobjben as leaseId')
      .whereRaw('hyobj.hyobjben LIKE CAST(? AS VARCHAR(60))', [pattern])

    return { ok: true, data: rows.map((row) => row.leaseId.trim()) }
  } catch (err) {
    logger.error(
      { err, rentalObjectCode },
      'tenantLeaseAdapter.getLeaseIdsByRentalObjectCode'
    )
    return { ok: false, err: 'could-not-get-lease-ids' }
  }
}

export {
  getLeaseIdsByRentalObjectCode,
  getLeases,
  getContactByNationalRegistrationNumber,
  getContactByContactCode,
  getContactByPhoneNumber,
  getContactForPhoneNumber,
  getContacts,
  filterLeasesByOptions,
  isLeaseActive,
  isLeaseUpcoming,
  isLeaseTerminated,
  getResidentialAreaByRentalPropertyId,
  getContactsDataBySearchQuery,
  searchContactsPaginated,
  getContactsForIdentityCheck,
  transformFromDbContact,
  getContactsByLeaseId,
}
