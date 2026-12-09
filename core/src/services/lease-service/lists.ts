import KoaRouter from '@koa/router'
import ExcelJs from 'exceljs'
import { generateRouteMetadata, logger } from '@onecore/utilities'

import * as leasingAdapter from '../../adapters/leasing-adapter'
import * as communicationAdapter from '../../adapters/communication-adapter'
import * as propertyBaseAdapter from '../../adapters/property-base-adapter'
import type { ApartmentListItem } from '../../adapters/leasing-adapter'
import type { ParkingSpaceListItem } from '../../adapters/leasing-adapter/rental-objects'

// Types and code prefixes Securitas does not patrol: visitor parking, the
// centre's parking, disabled parking and test objects.
const SECURITAS_EXCLUDED_TYPES = [
  'Besöksparkering',
  'Parkering Centrumanläggning',
  'Parkeringsplats för rörelsehindrade',
]
const SECURITAS_EXCLUDED_PREFIXES = ['000-']

// sv-SE formats a date as yyyy-mm-dd.
const swedishDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
})

/** Today's date in Sweden (yyyy-mm-dd), so a list sent just after midnight is dated today. */
export const swedishToday = (now: Date = new Date()) => swedishDay.format(now)

const normalizeEmail = (value: string) => value.trim().toLowerCase()

// A request leasing rejects is the caller's fault (400); anything else is ours.
const statusFor = (err: 'invalid-request' | 'unknown') =>
  err === 'invalid-request' ? 400 : 500

/** Parking spaces vacant up to and including today, minus the exclusions. */
export const securitasRows = (spaces: ParkingSpaceListItem[], date: string) =>
  spaces
    .filter(
      (space) =>
        space.vacantFrom !== null &&
        space.vacantFrom <= date &&
        !SECURITAS_EXCLUDED_TYPES.includes(space.type) &&
        !SECURITAS_EXCLUDED_PREFIXES.some((prefix) =>
          space.rentalObjectCode.startsWith(prefix)
        )
    )
    .sort((a, b) => a.rentalObjectCode.localeCompare(b.rentalObjectCode))
    .map((space) => [
      space.rentalObjectCode,
      space.address,
      space.type,
      space.district,
    ])

// Student lists: vacant (no new lease signed), also those vacant later on.
const STUDENT_APARTMENT_CATEGORY = 'STUD'
const STANDARD_CATEGORY = 'STD'
// Parking types left out of Bostads Västerås' student list, as agreed with
// the business.
const STUDENT_PARKING_EXCLUDED_TYPES = [
  'Besöksparkering',
  'Motorcykelgarage',
  'Parkeringsplats för rörelsehindrade',
]
// KVV area (kvartersvärdsområde) of Mimer Student: the student area.
const STUDENT_KVV_AREA_CODE = '61150'

const byRentalId = <T extends { rentalObjectCode: string }>(a: T, b: T) =>
  a.rentalObjectCode.localeCompare(b.rentalObjectCode)

/** A rental block (uthyrningsspärr) on a rental object, dates yyyy-mm-dd. */
export type StudentBlock = {
  rentalId: string
  fromDate: string
  toDate: string | null
  reason: string
}

// What the student lists show of an apartment or a parking space.
type VacancyItem = Pick<
  ApartmentListItem,
  | 'rentalObjectCode'
  | 'address'
  | 'type'
  | 'estate'
  | 'area'
  | 'vacantFrom'
  | 'lastLeaseEnd'
  | 'preferredMoveOut'
>

const nextDay = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().split('T')[0]
}

// The day after the last lease ended, also when that is in the past.
const vacancyStart = (item: VacancyItem) =>
  item.lastLeaseEnd ? nextDay(item.lastLeaseEnd) : (item.vacantFrom ?? '')

// Like Xpand: vacant from the vacancy start, but never before a block over it
// is over, also one that has already ended: Xpand gives 2026-12-01 for a lease
// ending 2026-09-30 with a block from 2026-10-06 to 2026-11-30. Objects with
// a block without an end never get here.
const studentVacantFrom = (
  item: VacancyItem,
  blocks: StudentBlock[]
): string => {
  let day = vacancyStart(item)
  for (const block of blocks) {
    if (block.toDate && block.toDate >= day) day = nextDay(block.toDate)
  }
  return day
}

// Swedish decimal comma with two decimals, as Xpand shows BOA.
const areaCell = (area: number | null) =>
  area === null ? '' : area.toFixed(2).replace('.', ',')

// Active rental blocks per rental id, earliest first.
const groupBlocks = (blocks: StudentBlock[]) => {
  const byRentalId = new Map<string, StudentBlock[]>()
  for (const block of [...blocks].sort((a, b) =>
    a.fromDate.localeCompare(b.fromDate)
  )) {
    const list = byRentalId.get(block.rentalId) ?? []
    list.push(block)
    byRentalId.set(block.rentalId, list)
  }
  return byRentalId
}

/**
 * Rows with the columns of Bostads Västerås' lists from Xpand, sorted by
 * rental id. Of an object's blocks, those ending on or after its vacancy
 * start count, and the earliest is shown. An object with a block without an
 * end can never be let, so it is left out.
 */
const xpandVacancyRows = (items: VacancyItem[], blocks: StudentBlock[]) => {
  const blocksByRentalId = groupBlocks(blocks)
  const blockedForGood = new Set(
    blocks.filter((block) => block.toDate === null).map((b) => b.rentalId)
  )
  const lettable = items.filter(
    (item) => !blockedForGood.has(item.rentalObjectCode)
  )
  return lettable.sort(byRentalId).map((item) => {
    const start = vacancyStart(item)
    const own = (blocksByRentalId.get(item.rentalObjectCode) ?? []).filter(
      (block) => block.toDate === null || block.toDate >= start
    )
    const shown = own[0]
    return [
      item.rentalObjectCode,
      item.address,
      item.type,
      studentVacantFrom(item, own),
      item.preferredMoveOut ?? '',
      shown?.fromDate ?? '',
      shown?.toDate ?? '',
      shown?.reason ?? '',
      item.estate,
      areaCell(item.area),
    ]
  })
}

// The columns of Bostads Västerås' lists from Xpand.
const XPAND_VACANCY_HEADER = [
  'Hyresid',
  'Benämning',
  'Typ',
  'Ledig fr.o.m',
  'Önskad avflyttning',
  'Uthyrningsspärr fr.o.m.',
  'Uthyrningsspärr t.o.m.',
  'Spärranledning',
  'Fastighet, Fastighetsbeteckning',
  'Bostad.BOA',
]

// Vacant student apartments, also those vacant from a later date.
const vacantStudentApartments = (apartments: ApartmentListItem[]) =>
  apartments.filter(
    (apartment) =>
      apartment.category === STUDENT_APARTMENT_CATEGORY &&
      apartment.vacantFrom !== null
  )

/** Rows of the vacant student apartments. */
export const studentApartmentRows = (
  apartments: ApartmentListItem[],
  blocks: StudentBlock[]
) => xpandVacancyRows(vacantStudentApartments(apartments), blocks)

/**
 * The rental blocks of the given objects that end on or after the earliest
 * vacancy start, or never, dates yyyy-mm-dd, or null if they cannot be read.
 */
const getStudentBlocks = async (
  items: VacancyItem[]
): Promise<StudentBlock[] | null> => {
  if (items.length === 0) return []
  const earliestStart = items
    .map(vacancyStart)
    .reduce((a, b) => (b < a ? b : a))
  const result = await propertyBaseAdapter.getRentalBlocksForRentalIds(
    items.map((item) => item.rentalObjectCode),
    earliestStart
  )
  if (!result.ok) return null

  return result.data.flatMap((block) => {
    const rentalId = block.rentalId?.trim()
    if (!rentalId || !block.fromDate) return []
    return [
      {
        rentalId,
        fromDate: block.fromDate.slice(0, 10),
        toDate: block.toDate ? block.toDate.slice(0, 10) : null,
        reason: block.blockReason?.trim() ?? '',
      },
    ]
  })
}

// Vacant standard parking spaces among the given rental ids (the student
// area), also those vacant from a later date.
const vacantStudentParkingSpaces = (
  spaces: ParkingSpaceListItem[],
  rentalIdsInArea: string[]
) => {
  const inArea = new Set(rentalIdsInArea)
  return spaces.filter(
    (space) =>
      space.category === STANDARD_CATEGORY &&
      !STUDENT_PARKING_EXCLUDED_TYPES.includes(space.type) &&
      space.vacantFrom !== null &&
      inArea.has(space.rentalObjectCode)
  )
}

/** Rows of the vacant parking spaces in the student area. */
export const studentParkingRows = (
  spaces: ParkingSpaceListItem[],
  rentalIdsInArea: string[],
  blocks: StudentBlock[]
) =>
  xpandVacancyRows(vacantStudentParkingSpaces(spaces, rentalIdsInArea), blocks)

const XLSX_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

// Email text agreed with the business; Swedish because Securitas reads it.
const SECURITAS_EMAIL_BODY = [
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

// Swedish because Bostads Västerås reads it.
const studentEmailBody = (what: string) =>
  [
    'Hej!',
    '',
    `Här kommer listan på Mimers ${what}.`,
    '',
    'Önskar er en fin dag!',
    '',
    'Med vänlig hälsning,',
    'Bostads AB Mimer',
  ].join('\n')

type ListDefinition = {
  sheetName: string
  header: string[]
  fileStem: string
  subject: (date: string) => string
  body: string
  // The reason given when the list's data cannot be read.
  unavailableReason: 'parking-spaces-unavailable' | 'list-unavailable'
  // The rows for the given day, or null if a source could not be read.
  rows: (date: string) => Promise<string[][] | null>
}

const LISTS: Record<string, ListDefinition> = {
  securitas: {
    sheetName: 'Securitas',
    header: ['Hyres-ID', 'Adress', 'Typ', 'Stadsdel'],
    fileStem: 'securitas',
    subject: (date) => `Securitas – lediga bilplatser ${date}`,
    body: SECURITAS_EMAIL_BODY,
    unavailableReason: 'parking-spaces-unavailable',
    rows: async (date) => {
      const spaces = await leasingAdapter.getParkingSpaceList()
      return spaces.ok ? securitasRows(spaces.data, date) : null
    },
  },
  'student-apartments': {
    sheetName: 'Studentlägenheter',
    header: XPAND_VACANCY_HEADER,
    fileStem: 'studentlagenheter',
    subject: (date) => `Lediga studentlägenheter ${date}`,
    body: studentEmailBody('lediga studentlägenheter'),
    unavailableReason: 'list-unavailable',
    rows: async () => {
      const apartments = await leasingAdapter.getApartmentList()
      if (!apartments.ok) return null
      // Blocks only for the few vacant ones: reading every block is slow.
      const vacant = vacantStudentApartments(apartments.data)
      const blocks = await getStudentBlocks(vacant)
      // Never a partial list: without blocks the vacancy dates could be wrong.
      return blocks ? xpandVacancyRows(vacant, blocks) : null
    },
  },
  'student-parking': {
    sheetName: 'Studentbilplatser',
    header: XPAND_VACANCY_HEADER,
    fileStem: 'studentbilplatser',
    subject: (date) => `Lediga bilplatser studentområde ${date}`,
    body: studentEmailBody('lediga bilplatser i studentområdet'),
    unavailableReason: 'list-unavailable',
    rows: async () => {
      const [spaces, area] = await Promise.all([
        leasingAdapter.getParkingSpaceList(),
        propertyBaseAdapter.getRentalIdsInKvvArea(STUDENT_KVV_AREA_CODE),
      ])
      // The student area is expected to exist: a missing one is our fault.
      if (!area.ok)
        logger.error(
          { kvvAreaCode: STUDENT_KVV_AREA_CODE, err: area.err },
          'lists.student-parking: could not read the student area'
        )
      // Never a partial list: without the area every space would drop out.
      if (!spaces.ok || !area.ok) return null
      const vacant = vacantStudentParkingSpaces(spaces.data, area.data)
      const blocks = await getStudentBlocks(vacant)
      return blocks ? xpandVacancyRows(vacant, blocks) : null
    },
  },
}

/**
 * One sheet with a bold, frozen header row. Every cell is text ('@'), so
 * Excel never reads a rental id like 102-003-99-0001 as a number or a date.
 */
export const toXlsx = async (
  sheetName: string,
  header: string[],
  rows: string[][]
): Promise<Buffer> => {
  const workbook = new ExcelJs.Workbook()
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  })

  sheet.columns = header.map((title, i) => ({
    header: title,
    width: Math.min(
      50,
      Math.max(12, title.length, ...rows.map((row) => row[i].length)) + 2
    ),
    style: { numFmt: '@' },
  }))
  sheet.addRows(rows)
  sheet.getRow(1).font = { bold: true }

  return Buffer.from(await workbook.xlsx.writeBuffer())
}

/** A list for the given day, as the xlsx file that is downloaded and sent. */
const buildListFile = async (
  list: ListDefinition,
  date: string
): Promise<
  | { ok: true; data: { buffer: Buffer; filename: string; rowCount: number } }
  | { ok: false }
> => {
  const rows = await list.rows(date)
  if (!rows) return { ok: false }

  return {
    ok: true,
    data: {
      buffer: await toXlsx(list.sheetName, list.header, rows),
      filename: `${list.fileStem}-${date}.xlsx`,
      rowCount: rows.length,
    },
  }
}

// The list the route names, or null after answering 404.
const findList = (
  ctx: KoaRouter.RouterContext,
  metadata: object
): { id: string; definition: ListDefinition } | null => {
  const id = ctx.params.listId
  const definition = Object.hasOwn(LISTS, id) ? LISTS[id] : undefined
  if (!definition) {
    ctx.status = 404
    ctx.body = { error: 'Unknown list', reason: 'unknown-list', ...metadata }
    return null
  }
  return { id, definition }
}

const unavailable = (list: ListDefinition, metadata: object) => ({
  error: 'Could not read the list',
  reason: list.unavailableReason,
  ...metadata,
})

const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

// Who is logged in, as shown next to a changed setting.
const currentUserName = (ctx: KoaRouter.RouterContext): string | null =>
  ctx.state.user?.name?.trim() ||
  ctx.state.user?.preferred_username?.trim() ||
  null

export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /lists/{listId}:
   *   get:
   *     summary: Download a list
   *     description: |
   *       An xlsx file with today's list. X-Row-Count gives the number of rows
   *       below the header.
   *       - securitas: parking spaces vacant up to and including today,
   *         without Besöksparkering, Parkering Centrumanläggning,
   *         Parkeringsplats för rörelsehindrade and test objects (000-).
   *         Columns Hyres-ID, Adress, Typ, Stadsdel.
   *       - student-apartments: vacant student apartments (category STUD), also
   *         those vacant from a later date, with the columns of Bostads
   *         Västerås' Xpand list: Hyresid, Benämning, Typ, Ledig fr.o.m,
   *         Önskad avflyttning, Uthyrningsspärr fr.o.m./t.o.m.,
   *         Spärranledning, Fastighet and Bostad.BOA. Ledig fr.o.m is the
   *         day after the last lease ended, or after a rental block that
   *         ends later, also one that has already ended, which is shown.
   *         Objects with a rental block without an end are left out.
   *       - student-parking: vacant standard parking spaces (category STD) in
   *         the student KVV area 61150, without Besöksparkering,
   *         Motorcykelgarage and Parkeringsplats för rörelsehindrade, also
   *         those vacant from a later date, with the same columns, Ledig
   *         fr.o.m and block rule as student-apartments.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: listId
   *         required: true
   *         schema:
   *           type: string
   *           enum: [securitas, student-apartments, student-parking]
   *     responses:
   *       '200':
   *         description: The list as an xlsx file.
   *         headers:
   *           X-Row-Count:
   *             schema:
   *               type: integer
   *         content:
   *           application/vnd.openxmlformats-officedocument.spreadsheetml.sheet:
   *             schema:
   *               type: string
   *               format: binary
   *       '404':
   *         description: Unknown list (reason unknown-list).
   *       '500':
   *         description: |
   *           The list's data could not be read (reason
   *           parking-spaces-unavailable for securitas, otherwise
   *           list-unavailable).
   *     security:
   *       - bearerAuth: []
   */
  router.get('/lists/:listId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const list = findList(ctx, metadata)
    if (!list) return

    const file = await buildListFile(list.definition, swedishToday())
    if (!file.ok) {
      ctx.status = 500
      ctx.body = unavailable(list.definition, metadata)
      return
    }

    ctx.status = 200
    ctx.set('Content-Type', XLSX_TYPE)
    ctx.set(
      'Content-Disposition',
      `attachment; filename="${file.data.filename}"`
    )
    ctx.set('X-Row-Count', String(file.data.rowCount))
    ctx.body = file.data.buffer
  })

  /**
   * @swagger
   * /lists/{listId}/settings:
   *   get:
   *     summary: Who a list is sent to
   *     description: |
   *       The saved recipient, and who changed it last and when. All three
   *       are null when no recipient has been saved yet.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: listId
   *         required: true
   *         schema:
   *           type: string
   *           enum: [securitas, student-apartments, student-parking]
   *     responses:
   *       '200':
   *         description: The settings.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     recipient:
   *                       type: string
   *                       nullable: true
   *                     updatedBy:
   *                       type: string
   *                       nullable: true
   *                     updatedAt:
   *                       type: string
   *                       format: date-time
   *                       nullable: true
   *       '400':
   *         description: Leasing rejected the request (reason invalid-request).
   *       '404':
   *         description: Unknown list (reason unknown-list).
   *       '500':
   *         description: The settings could not be read (reason unknown).
   *     security:
   *       - bearerAuth: []
   */
  router.get('/lists/:listId/settings', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const list = findList(ctx, metadata)
    if (!list) return

    const result = await leasingAdapter.getListSettings(list.id)

    if (!result.ok) {
      ctx.status = statusFor(result.err)
      ctx.body = {
        error: 'Could not read list settings',
        reason: result.err,
        ...metadata,
      }
      return
    }

    ctx.status = 200
    ctx.body = {
      content: {
        recipient: result.data?.recipient ?? null,
        updatedBy: result.data?.updatedBy ?? null,
        updatedAt: result.data?.updatedAt ?? null,
      },
      ...metadata,
    }
  })

  /**
   * @swagger
   * /lists/{listId}/settings:
   *   put:
   *     summary: Change who a list is sent to
   *     description: |
   *       Saves the recipient (trimmed, lower case) with the logged-in user
   *       as the one who changed it.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: listId
   *         required: true
   *         schema:
   *           type: string
   *           enum: [securitas, student-apartments, student-parking]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [recipient]
   *             properties:
   *               recipient:
   *                 type: string
   *     responses:
   *       '200':
   *         description: The saved settings.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     recipient:
   *                       type: string
   *                       nullable: true
   *                     updatedBy:
   *                       type: string
   *                       nullable: true
   *                     updatedAt:
   *                       type: string
   *                       format: date-time
   *                       nullable: true
   *       '400':
   *         description: |
   *           Not a valid e-mail address (reason invalid-email), or leasing
   *           rejected the request (reason invalid-request).
   *       '404':
   *         description: Unknown list (reason unknown-list).
   *       '500':
   *         description: The settings could not be saved.
   *     security:
   *       - bearerAuth: []
   */
  router.put('/lists/:listId/settings', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const list = findList(ctx, metadata)
    if (!list) return

    const body = ctx.request.body as { recipient?: unknown } | undefined
    const recipient =
      typeof body?.recipient === 'string' ? normalizeEmail(body.recipient) : ''

    if (!isValidEmail(recipient)) {
      ctx.status = 400
      ctx.body = {
        error: 'Not a valid e-mail address',
        reason: 'invalid-email',
        ...metadata,
      }
      return
    }

    const result = await leasingAdapter.updateListSettings(list.id, {
      recipient,
      updatedBy: currentUserName(ctx),
    })

    if (!result.ok) {
      ctx.status = statusFor(result.err)
      ctx.body = {
        error: 'Could not save list settings',
        reason: result.err,
        ...metadata,
      }
      return
    }

    ctx.status = 200
    ctx.body = {
      content: {
        recipient: result.data.recipient,
        updatedBy: result.data.updatedBy,
        updatedAt: result.data.updatedAt,
      },
      ...metadata,
    }
  })

  /**
   * @swagger
   * /lists/{listId}/send:
   *   post:
   *     summary: Send a list by e-mail
   *     description: |
   *       Mails today's list as an xlsx file to the saved recipient.
   *       The request names the recipient the user confirmed; if a colleague
   *       has saved another one since, nothing is sent (409 recipient-changed).
   *       The list only ever goes to the saved recipient.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: listId
   *         required: true
   *         schema:
   *           type: string
   *           enum: [securitas, student-apartments, student-parking]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [recipient]
   *             properties:
   *               recipient:
   *                 type: string
   *     responses:
   *       '200':
   *         description: The list was sent.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     recipient:
   *                       type: string
   *                     rowCount:
   *                       type: integer
   *                     filename:
   *                       type: string
   *       '400':
   *         description: The confirmed recipient is missing (reason invalid-request).
   *       '404':
   *         description: Unknown list (reason unknown-list).
   *       '409':
   *         description: |
   *           No recipient is saved (reason no-recipient), or the saved one is
   *           not the confirmed one (reason recipient-changed).
   *       '500':
   *         description: |
   *           The settings or the list's data could not be read, or the e-mail
   *           could not be sent (reason unknown, parking-spaces-unavailable,
   *           list-unavailable or send-failed).
   *     security:
   *       - bearerAuth: []
   */
  router.post('/lists/:listId/send', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const list = findList(ctx, metadata)
    if (!list) return

    const body = ctx.request.body as { recipient?: unknown } | undefined
    if (typeof body?.recipient !== 'string') {
      ctx.status = 400
      ctx.body = {
        error: 'The confirmed recipient is missing',
        reason: 'invalid-request',
        ...metadata,
      }
      return
    }

    const settings = await leasingAdapter.getListSettings(list.id)
    if (!settings.ok) {
      ctx.status = statusFor(settings.err)
      ctx.body = {
        error: 'Could not read list settings',
        reason: settings.err,
        ...metadata,
      }
      return
    }
    if (!settings.data) {
      ctx.status = 409
      ctx.body = {
        error: 'No recipient is saved',
        reason: 'no-recipient',
        ...metadata,
      }
      return
    }
    // The user confirmed one address; never mail another one that a
    // colleague saved in the meantime.
    if (normalizeEmail(body.recipient) !== settings.data.recipient) {
      ctx.status = 409
      ctx.body = {
        error: 'The recipient has changed since it was confirmed',
        reason: 'recipient-changed',
        ...metadata,
      }
      return
    }

    const date = swedishToday()
    const file = await buildListFile(list.definition, date)
    if (!file.ok) {
      ctx.status = 500
      ctx.body = unavailable(list.definition, metadata)
      return
    }

    const recipient = settings.data.recipient
    const sent = await communicationAdapter.sendEmail({
      to: recipient,
      subject: list.definition.subject(date),
      body: list.definition.body,
      attachments: [{ data: file.data.buffer, name: file.data.filename }],
    })
    if (!sent.ok) {
      ctx.status = 500
      ctx.body = {
        error: 'Could not send the list',
        reason: 'send-failed',
        ...metadata,
      }
      return
    }

    ctx.status = 200
    ctx.body = {
      content: {
        recipient,
        rowCount: file.data.rowCount,
        filename: file.data.filename,
      },
      ...metadata,
    }
  })
}
