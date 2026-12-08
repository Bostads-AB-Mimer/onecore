import KoaRouter from '@koa/router'
import ExcelJs from 'exceljs'
import { generateRouteMetadata } from '@onecore/utilities'

import * as leasingAdapter from '../../adapters/leasing-adapter'
import type { ParkingSpaceListItem } from '../../adapters/leasing-adapter/rental-objects'

// Types and code prefixes Securitas does not patrol: visitor parking, the
// centre's parking, disabled parking and test objects.
const SECURITAS_EXCLUDED_TYPES = [
  'Besöksparkering',
  'Parkering Centrumanläggning',
  'Parkeringsplats för rörelsehindrade',
]
const SECURITAS_EXCLUDED_PREFIXES = ['000-']

const today = () => new Date().toISOString().split('T')[0]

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

const XLSX_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const SECURITAS_HEADER = ['Hyres-ID', 'Adress', 'Typ', 'Stadsdel']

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

/** The Securitas list for the given day, as the xlsx file that is downloaded and sent. */
export const buildSecuritasFile = async (
  date: string
): Promise<
  | { ok: true; data: { buffer: Buffer; filename: string; rowCount: number } }
  | { ok: false }
> => {
  const result = await leasingAdapter.getParkingSpaceList()
  if (!result.ok) return { ok: false }

  const rows = securitasRows(result.data, date)
  return {
    ok: true,
    data: {
      buffer: await toXlsx('Securitas', SECURITAS_HEADER, rows),
      filename: `securitas-${date}.xlsx`,
      rowCount: rows.length,
    },
  }
}

const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

// Who is logged in, as shown next to a changed setting.
const currentUserName = (ctx: KoaRouter.RouterContext): string | null =>
  ctx.state.user?.name?.trim() ||
  ctx.state.user?.preferred_username?.trim() ||
  null

export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /lists/securitas:
   *   get:
   *     summary: Download the Securitas list
   *     description: |
   *       Parking spaces vacant up to and including today, read straight from
   *       Tenfast, without Besöksparkering, Parkering Centrumanläggning,
   *       Parkeringsplats för rörelsehindrade and test objects (rental ids
   *       starting with 000-). An xlsx file (sheet Securitas) with the columns
   *       Hyres-ID, Adress, Typ and Stadsdel. X-Row-Count gives the number of
   *       rows below the header.
   *     tags:
   *       - Lease service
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
   *       '500':
   *         description: The parking spaces could not be read from Tenfast.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/lists/securitas', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const file = await buildSecuritasFile(today())

    if (!file.ok) {
      ctx.status = 500
      ctx.body = { error: 'Could not read parking spaces', ...metadata }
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
   * /lists/securitas/settings:
   *   get:
   *     summary: Who the Securitas list is sent to
   *     description: |
   *       The saved recipient, and who changed it last and when. All three
   *       are null when no recipient has been saved yet.
   *     tags:
   *       - Lease service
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
   *       '500':
   *         description: The settings could not be read.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/lists/securitas/settings', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await leasingAdapter.getListSettings('securitas')

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: 'Could not read list settings', ...metadata }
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
   * /lists/securitas/settings:
   *   put:
   *     summary: Change who the Securitas list is sent to
   *     description: |
   *       Saves the recipient (trimmed, lower case) with the logged-in user
   *       as the one who changed it.
   *     tags:
   *       - Lease service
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
   *         description: Not a valid e-mail address.
   *       '500':
   *         description: The settings could not be saved.
   *     security:
   *       - bearerAuth: []
   */
  router.put('/lists/securitas/settings', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = ctx.request.body as { recipient?: unknown } | undefined
    const recipient =
      typeof body?.recipient === 'string'
        ? body.recipient.trim().toLowerCase()
        : ''

    if (!isValidEmail(recipient)) {
      ctx.status = 400
      ctx.body = { error: 'Ogiltig e-postadress', ...metadata }
      return
    }

    const result = await leasingAdapter.updateListSettings('securitas', {
      recipient,
      updatedBy: currentUserName(ctx),
    })

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: 'Could not save list settings', ...metadata }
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
}
