import fs from 'fs'
import path from 'path'
import { logger } from '@onecore/utilities'
import config from '../common/config'
import { getHomeInsuranceExport } from '../adapters/leasing-adapter'
import { convertHomeInsuranceToXlsx } from '../processes/reports/converters/excelConverter'
import * as sftpAdapter from '../adapters/sftp-adapter'

// Länsförsäkringar expects the file name to carry the date the export covers.
// The CronJob runs at 23:59 UTC, after midnight in Sweden, so the UTC date
// (not the Swedish one) is the day that just ended.
export const homeInsuranceExportFileName = (now: Date) =>
  `NyMimer_Hemforsakring_${now.toISOString().slice(0, 10)}.xlsx`

export async function handleHomeInsuranceExport() {
  const fileName = homeInsuranceExportFileName(new Date())

  logger.info('Starting home insurance export')

  const result = await getHomeInsuranceExport()
  if (!result.ok) {
    throw new Error(`Failed to fetch home insurance export: ${result.err}`)
  }

  const rows = result.data
  logger.info({ rowCount: rows.length }, 'Fetched home insurance rows')

  const xlsxBuffer = await convertHomeInsuranceToXlsx(rows)

  if (process.env['LOCAL_OUTPUT']) {
    const outputPath = path.resolve(process.env['LOCAL_OUTPUT'], fileName)
    fs.writeFileSync(outputPath, xlsxBuffer)
    logger.info(
      { outputPath, rowCount: rows.length },
      'Home insurance export written locally'
    )
  } else {
    await sftpAdapter.uploadFile(
      xlsxBuffer,
      fileName,
      config.homeInsurance.sftp
    )
    logger.info(
      { fileName, rowCount: rows.length },
      'Home insurance export complete'
    )
  }
}

if (require.main === module) {
  handleHomeInsuranceExport().catch((err) => {
    logger.error(err, 'Home insurance export failed')
    throw err
  })
}
