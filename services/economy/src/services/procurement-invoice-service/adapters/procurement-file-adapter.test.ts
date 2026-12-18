import fs from 'fs/promises'
import path from 'path'
import SftpClient from 'ssh2-sftp-client'
import { XMLParser } from 'fast-xml-parser'
import {
  getNewProcurementInvoiceRows,
  getPeriodInfo,
  ProcurementFileReadError,
} from './procurement-file-adapter'

jest.mock('ssh2-sftp-client')

const invoice = (
  issueDate: string,
  start?: string,
  end?: string
): Parameters<typeof getPeriodInfo>[0] => ({
  IssueDate: issueDate,
  InvoicingPeriod:
    start === undefined && end === undefined
      ? undefined
      : { StartDateTime: start, EndDateTime: end },
})

describe('getPeriodInfo', () => {
  it('reads InvoicingPeriod from a parsed XML invoice', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:sfti:documents:BasicInvoice:1:0"
  xmlns:cbc="urn:oasis:names:tc:ubl:CommonBasicComponents:1:0">
  <cbc:IssueDate>2025-10-06</cbc:IssueDate>
  <InvoicingPeriod>
    <cbc:StartDateTime>2025-09-01T00:00:00</cbc:StartDateTime>
    <cbc:EndDateTime>2025-09-30T00:00:00</cbc:EndDateTime>
  </InvoicingPeriod>
</Invoice>`
    const parsed = new XMLParser({
      ignoreAttributes: false,
      removeNSPrefix: true,
    }).parse(xml)['Invoice']

    expect(getPeriodInfo(parsed)).toEqual({
      periodStart: '-1',
      numPeriods: '1',
    })
  })

  it('leaves period empty when the period is the invoice month', () => {
    expect(
      getPeriodInfo(
        invoice('2025-10-06', '2025-10-01T00:00:00', '2025-10-31T00:00:00')
      )
    ).toEqual({ periodStart: '', numPeriods: '' })
  })

  it('books a meter period starting two months back whole on the previous month', () => {
    // Arrange
    const meterPeriodInvoice = invoice(
      '2026-12-04',
      '2026-10-27T00:00:00',
      '2026-11-24T00:00:00'
    )

    // Act
    const periodInfo = getPeriodInfo(meterPeriodInvoice)

    // Assert
    expect(periodInfo).toEqual({ periodStart: '-1', numPeriods: '1' })
  })

  it.each([
    [
      'spans several earlier months',
      '2025-07-01T00:00:00',
      '2025-09-30T00:00:00',
    ],
    [
      'lies entirely further back',
      '2025-07-01T00:00:00',
      '2025-07-31T00:00:00',
    ],
    [
      'runs into the invoice month',
      '2025-09-15T00:00:00',
      '2025-10-03T00:00:00',
    ],
  ])(
    'books a period that %s whole on the previous month',
    (_case, start, end) => {
      // Arrange
      const earlierPeriodInvoice = invoice('2025-10-06', start, end)

      // Act
      const periodInfo = getPeriodInfo(earlierPeriodInvoice)

      // Assert
      expect(periodInfo).toEqual({ periodStart: '-1', numPeriods: '1' })
    }
  )

  it('handles a period in the previous year', () => {
    expect(
      getPeriodInfo(
        invoice('2026-01-05', '2025-12-01T00:00:00', '2025-12-31T00:00:00')
      )
    ).toEqual({ periodStart: '-1', numPeriods: '1' })
  })

  it('throws when InvoicingPeriod is missing', () => {
    expect(() => getPeriodInfo(invoice('2025-10-06'))).toThrow(
      'Missing or invalid InvoicingPeriod'
    )
  })

  it('throws when a date is missing or malformed', () => {
    expect(() =>
      getPeriodInfo(invoice('2025-10-06', '2025-09-01T00:00:00'))
    ).toThrow('Missing or invalid InvoicingPeriod')
    expect(() =>
      getPeriodInfo(invoice('2025-10-06', 'september', '2025-09-30'))
    ).toThrow('Missing or invalid InvoicingPeriod')
  })

  it('throws when the period ends before it starts', () => {
    expect(() =>
      getPeriodInfo(invoice('2025-10-06', '2025-09-30', '2025-09-01'))
    ).toThrow('Missing or invalid InvoicingPeriod')
  })
})

describe('getNewProcurementInvoiceRows', () => {
  const validXml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:sfti:documents:BasicInvoice:1:0"
  xmlns:cac="urn:sfti:CommonAggregateComponents:1:0"
  xmlns:cbc="urn:oasis:names:tc:ubl:CommonBasicComponents:1:0">
  <ID>225134707226</ID>
  <cbc:IssueDate>2025-10-06</cbc:IssueDate>
  <TaxTotal><cbc:TotalTaxAmount amountCurrencyID="SEK">25.00</cbc:TotalTaxAmount></TaxTotal>
  <LegalTotal><cbc:TaxInclusiveTotalAmount amountCurrencyID="SEK">125.00</cbc:TaxInclusiveTotalAmount></LegalTotal>
  <Delivery><cac:DeliveryAddress><cac:ID>935999000007243110</cac:ID></cac:DeliveryAddress></Delivery>
  <PaymentMeans><cbc:DuePaymentDate>2025-10-31</cbc:DuePaymentDate></PaymentMeans>
  <cac:InvoiceLine><cbc:Note>Vatten (Vatten/Avlopp)</cbc:Note></cac:InvoiceLine>
  <cac:InvoiceLine><cbc:Note>Vatten (Vatten/Avlopp)</cbc:Note></cac:InvoiceLine>
  <InvoicingPeriod>
    <cbc:StartDateTime>2025-09-01T00:00:00</cbc:StartDateTime>
    <cbc:EndDateTime>2025-09-30T00:00:00</cbc:EndDateTime>
  </InvoicingPeriod>
</Invoice>`
  const withoutPeriod = validXml.replace(
    /<InvoicingPeriod>[\s\S]*<\/InvoicingPeriod>/,
    ''
  )
  const files: Record<string, string> = {
    'valid.xml': validXml,
    'no-period.xml': withoutPeriod,
    'no-issue-date.xml': validXml.replace(
      /<cbc:IssueDate>.*<\/cbc:IssueDate>/,
      ''
    ),
    'no-facility.xml': validXml.replace(/<Delivery>.*<\/Delivery>/, ''),
    'text-facility.xml': validXml.replace(
      '935999000007243110',
      'Vallonvägen 15'
    ),
    'id-with-attribute.xml': validXml.replace(
      '<ID>225134707226</ID>',
      '<ID schemeID="X">225134707226</ID>'
    ),
    'not-invoice.xml': '<Other />',
  }

  beforeEach(() => {
    jest
      .spyOn(fs, 'readFile')
      .mockImplementation(
        async (filePath) => files[path.basename(String(filePath))]
      )
    ;(SftpClient as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn(),
      end: jest.fn(),
      fastGet: jest.fn(),
      list: jest.fn(async () => Object.keys(files).map((name) => ({ name }))),
    }))
  })

  afterEach(() => jest.restoreAllMocks())

  it('returns rows for valid files and reports the ones that fail', async () => {
    const result = await getNewProcurementInvoiceRows()

    expect(result.filenames).toEqual(Object.keys(files))
    expect(result.rows).toHaveLength(2)
    expect(result.invoiceNumbersByFile).toEqual({
      'valid.xml': '225134707226',
      'no-period.xml': '225134707226',
      'no-issue-date.xml': '225134707226',
      'no-facility.xml': '225134707226',
      'text-facility.xml': '225134707226',
    })
    expect(result.rows[1]).toMatchObject({
      periodStart: '-1',
      numPeriods: '1',
    })
    expect(result.failedFiles).toEqual({
      'no-period.xml': 'Missing or invalid InvoicingPeriod in XML invoice',
      'no-issue-date.xml': 'Missing or invalid IssueDate in XML invoice',
      'no-facility.xml': 'Missing or invalid facility id in XML invoice',
      'text-facility.xml': 'Missing or invalid facility id in XML invoice',
      'id-with-attribute.xml':
        'Missing or invalid invoice number (ID) in XML invoice',
      'not-invoice.xml': 'No Invoice element in XML file',
    })
  })
})

describe('getNewProcurementInvoiceRows invoice lines', () => {
  const xml = (lines: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:sfti:documents:BasicInvoice:1:0"
  xmlns:cac="urn:sfti:CommonAggregateComponents:1:0"
  xmlns:cbc="urn:oasis:names:tc:ubl:CommonBasicComponents:1:0">
  <ID>226166859521</ID>
  <cbc:IssueDate>2026-11-10</cbc:IssueDate>
  <TaxTotal><cbc:TotalTaxAmount amountCurrencyID="SEK">37500.00</cbc:TotalTaxAmount></TaxTotal>
  <LegalTotal><cbc:TaxInclusiveTotalAmount amountCurrencyID="SEK">187500.00</cbc:TaxInclusiveTotalAmount></LegalTotal>
  <Delivery><cac:DeliveryAddress><cac:ID>735999137000000001</cac:ID></cac:DeliveryAddress></Delivery>
  <PaymentMeans><cbc:DuePaymentDate>2026-12-10</cbc:DuePaymentDate></PaymentMeans>
  ${lines}
  <InvoicingPeriod>
    <cbc:StartDateTime>2026-10-01T00:00:00</cbc:StartDateTime>
    <cbc:EndDateTime>2026-10-31T00:00:00</cbc:EndDateTime>
  </InvoicingPeriod>
</Invoice>`

  const files: Record<string, string> = {
    'single-line.xml': xml(
      '<cac:InvoiceLine><cbc:Note>Fjärrvärme (Energi)</cbc:Note></cac:InvoiceLine>'
    ),
    // Shape of a one-off connection fee: one line with a description, no Note
    'no-note.xml': xml(
      '<cac:InvoiceLine><cac:Item><cbc:Description>Anslutningsavgift</cbc:Description></cac:Item></cac:InvoiceLine>'
    ),
    'no-lines.xml': xml(''),
  }

  beforeEach(() => {
    jest
      .spyOn(fs, 'readFile')
      .mockImplementation(
        async (filePath) => files[path.basename(String(filePath))]
      )
    ;(SftpClient as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn(),
      end: jest.fn(),
      fastGet: jest.fn(),
      list: jest.fn(async () => Object.keys(files).map((name) => ({ name }))),
    }))
  })

  afterEach(() => jest.restoreAllMocks())

  it('reads an invoice with a single invoice line', async () => {
    const result = await getNewProcurementInvoiceRows()

    expect(result.filenames).toEqual(Object.keys(files))
    expect(result.failedFiles['single-line.xml']).toBeUndefined()
    expect(result.rows).toHaveLength(2)
    expect(result.rows[0]).toMatchObject({
      invoiceNumber: 226166859521,
      account: '2460',
      totalAmount: -187500,
    })
    expect(result.rows[1]).toMatchObject({
      account: '4621',
      totalAmount: 187500,
      vatCode: '1',
      periodStart: '-1',
      numPeriods: '1',
    })
  })

  it('reports invoices without lines or without a Note on the first line', async () => {
    const result = await getNewProcurementInvoiceRows()

    expect(result.failedFiles).toEqual({
      'no-lines.xml': 'No invoice lines in XML invoice',
      'no-note.xml':
        'Could not determine invoice type from xml (first invoice line has no Note)',
    })
  })
})

describe('getNewProcurementInvoiceRows read errors', () => {
  beforeEach(() => {
    ;(SftpClient as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn(),
      end: jest.fn(),
      fastGet: jest.fn(),
      list: jest.fn(async () => [{ name: 'a.xml' }]),
    }))
  })

  afterEach(() => jest.restoreAllMocks())

  it('stops with a read error when a file cannot be read from disk', async () => {
    // Arrange
    jest.spyOn(fs, 'readFile').mockRejectedValue(new Error('ENOSPC'))

    // Act
    const result = getNewProcurementInvoiceRows()

    // Assert
    await expect(result).rejects.toThrow(ProcurementFileReadError)
    await expect(result).rejects.toMatchObject({ filename: 'a.xml' })
  })

  it('stops with a read error when a file is not well-formed XML', async () => {
    // Arrange
    jest
      .spyOn(fs, 'readFile')
      .mockResolvedValue('<Invoice><ID>225134707226</ID><cbc:Issue')

    // Act
    const result = getNewProcurementInvoiceRows()

    // Assert
    await expect(result).rejects.toThrow(ProcurementFileReadError)
  })
})
