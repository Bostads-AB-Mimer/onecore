import ExcelJS from 'exceljs'

import { createExcelExport } from '../../src/excel'

const readSheet = async (buffer: Buffer) => {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer)
  return workbook.getWorksheet('Sheet')
}

const build = (freezeHeaderRow?: boolean) =>
  createExcelExport({
    sheetName: 'Sheet',
    columns: [{ header: 'Id', key: 'id', style: { numFmt: '@' } }],
    data: [{ id: '102-003-99-0001' }],
    rowMapper: (row) => row,
    freezeHeaderRow,
  })

describe(createExcelExport, () => {
  it('freezes the header row when asked to', async () => {
    const sheet = await readSheet(await build(true))

    expect(sheet!.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
  })

  it('does not freeze the header row by default', async () => {
    const sheet = await readSheet(await build())

    expect(sheet!.views?.[0]?.state).not.toBe('frozen')
  })

  it('keeps a text-formatted value as text', async () => {
    const sheet = await readSheet(await build())

    const cell = sheet!.getRow(2).getCell(1)
    expect(cell.type).toBe(ExcelJS.ValueType.String)
    expect(cell.numFmt).toBe('@')
  })
})
