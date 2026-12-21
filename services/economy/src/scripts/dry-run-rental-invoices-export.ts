import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { errorMessage } from '@onecore/utilities'

import { getRentalSpecificRules } from '@src/services/invoice-service/adapters/xpand-db-adapter'
import {
  createAccounting,
  exportRentalInvoicesAccounting,
  exportRentalInvoicesAccountingByOcr,
} from '@src/services/invoice-service/service'

/**
 * Dry run of the rental invoice accounting export. Creates the same files as
 * POST /accounting/import-invoices/:companyId, but writes them to a local temp
 * folder. Nothing is uploaded to Xledger or marked as exported in Tenfast.
 *
 * Usage: dry-run-rental-invoices-export <companyId> [ocrNumber ...]
 * Without OCR numbers it takes the first batch of invoices not yet exported.
 */
const FALLBACK_YEAR = '2026'
const YEAR_TO_CHECK = '2027'

const dryRun = async () => {
  const [companyId, ...ocrNumbers] = process.argv.slice(2)
  if (!companyId) {
    throw new Error('Usage: <companyId> [ocrNumber ...]')
  }

  const { exportedInvoices, skippedInvoices, errors } = ocrNumbers.length
    ? await exportRentalInvoicesAccountingByOcr(companyId, ocrNumbers)
    : await exportRentalInvoicesAccounting(companyId)

  console.log(
    `\nOK: ${exportedInvoices.length}, skipped (internal): ${skippedInvoices.length}, errors: ${errors.length}`
  )
  if (errors.length > 0) {
    console.table(errors)
  }
  if (exportedInvoices.length === 0) {
    return
  }

  const startingInYear = exportedInvoices.filter(
    (invoice) => invoice.fromDate.getFullYear().toString() === YEAR_TO_CHECK
  )
  console.log(
    `Invoices for ${YEAR_TO_CHECK}: ${startingInYear.length}, of which with round-off: ${startingInYear.filter((invoice) => invoice.roundoff).length}`
  )

  // The export reads rental object rules for the year of the invoice date, so
  // invoices dated in December don't use the fallback. Check it separately.
  const rentalIds = [
    ...new Set(
      exportedInvoices.flatMap((invoice) =>
        invoice.invoiceRows.flatMap((row) => row.rentalObject ?? [])
      )
    ),
  ]
  const [rules, fallbackRules] = await Promise.all([
    getRentalSpecificRules(rentalIds, YEAR_TO_CHECK),
    getRentalSpecificRules(rentalIds, FALLBACK_YEAR),
  ])
  const missing = rentalIds.filter((id) => !rules[id])
  const different = rentalIds.filter(
    (id) =>
      rules[id] &&
      (rules[id].costCode !== fallbackRules[id]?.costCode ||
        rules[id].property !== fallbackRules[id]?.property)
  )
  console.log(
    `Rental object rules for ${YEAR_TO_CHECK}: ${rentalIds.length} objects, ${missing.length} without a rule, ${different.length} different from ${FALLBACK_YEAR}`
  )
  if (missing.length > 0) {
    console.log('Without a rule:', missing.join(', '))
  }

  const { aggregateAccountingCsv, ledgerAccountingCsv } =
    await createAccounting(exportedInvoices)
  const directory = mkdtempSync(join(tmpdir(), 'rental-invoices-dry-run-'))
  writeFileSync(join(directory, 'gl.csv'), aggregateAccountingCsv.join('\n'))
  writeFileSync(join(directory, 'ar.csv'), ledgerAccountingCsv.join('\n'))
  console.log(`Files written to ${directory}`)
}

// The imported services keep database pools open, so exit explicitly.
/* eslint-disable n/no-process-exit */
dryRun()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error('Dry run failed:', errorMessage(err))
    process.exit(1)
  })
