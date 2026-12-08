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
}
