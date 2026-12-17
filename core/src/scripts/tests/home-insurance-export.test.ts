import { homeInsuranceExportFileName } from '../home-insurance-export'

describe(homeInsuranceExportFileName, () => {
  it('names the file with the day the export covers', () => {
    // The CronJob fires at 23:59 UTC, already 00:59 on 2 December in Sweden.
    expect(homeInsuranceExportFileName(new Date('2026-12-01T23:59:00Z'))).toBe(
      'NyMimer_Hemforsakring_2026-12-01.xlsx'
    )
  })
})
