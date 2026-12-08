import KoaRouter from '@koa/router'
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

// Semicolon-separated with a BOM, so Swedish Excel opens it in columns with
// å, ä and ö intact.
const BOM = String.fromCharCode(0xfeff)

export const toCsv = (header: string[], rows: string[][]) =>
  BOM +
  [header, ...rows]
    .map((row) =>
      row
        .map((cell) =>
          /[";\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
        )
        .join(';')
    )
    .join('\r\n')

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
   *       starting with 000-). A semicolon-separated CSV with the columns
   *       Hyres-ID, Adress, Typ and Stadsdel.
   *     tags:
   *       - Lease service
   *     responses:
   *       '200':
   *         description: The list as a CSV file.
   *         content:
   *           text/csv:
   *             schema:
   *               type: string
   *       '500':
   *         description: The parking spaces could not be read from Tenfast.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/lists/securitas', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await leasingAdapter.getParkingSpaceList()

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: 'Could not read parking spaces', ...metadata }
      return
    }

    const date = today()
    ctx.status = 200
    ctx.set('Content-Type', 'text/csv; charset=utf-8')
    ctx.set(
      'Content-Disposition',
      `attachment; filename="securitas-${date}.csv"`
    )
    ctx.body = toCsv(
      ['Hyres-ID', 'Adress', 'Typ', 'Stadsdel'],
      securitasRows(result.data, date)
    )
  })
}
