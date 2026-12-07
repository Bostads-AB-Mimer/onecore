import fs from 'node:fs'
import z from 'zod'
import {
  errorMessage,
  errorName,
  loggedAxios as axios,
  logger,
} from '@onecore/utilities'
import {
  economy,
  Invoice,
  InvoicePaymentEvent,
  MiscellaneousInvoice,
  RentInvoiceRow,
  SyncContactToEconomyPayload,
  SyncContactToEconomyUndoSchema,
  type SyncContactToEconomyUndo,
  SubmitMiscellaneousInvoiceErrorCodes,
  XledgerContact,
  XledgerProject,
  schemas,
} from '@onecore/types'

import config from '../../common/config'
import { AdapterResult } from './../types'
import { AxiosError } from 'axios'

export async function getInvoicePdf(
  ocr: string
): Promise<
  AdapterResult<
    { data: Buffer; contentDisposition: string },
    'not-found' | 'unknown'
  >
> {
  const response = await axios.get(
    `${config.economyService.url}/invoices/${encodeURIComponent(ocr)}/pdf`,
    { responseType: 'arraybuffer', validateStatus: () => true }
  )

  if (response.status === 404) return { ok: false, err: 'not-found' }
  if (response.status !== 200) {
    logger.error(
      { ocr, status: response.status },
      'economy-adapter.getInvoicePdf'
    )
    return { ok: false, err: 'unknown' }
  }

  return {
    ok: true,
    data: {
      data: Buffer.from(response.data),
      contentDisposition: response.headers['content-disposition'] ?? '',
    },
  }
}

const InvoiceFileNotFoundBodySchema = z.object({
  reason: z.enum(['invoice-not-found', 'file-not-found']),
})

// The PDF Xledger keeps for an invoice, e.g. a miscellaneous invoice.
export async function getInvoiceFile(
  invoiceNumber: string
): Promise<
  AdapterResult<Buffer, 'invoice-not-found' | 'file-not-found' | 'unknown'>
> {
  try {
    const response = await axios.get(
      `${config.economyService.url}/invoices/${encodeURIComponent(invoiceNumber)}/file`,
      { responseType: 'arraybuffer', validateStatus: () => true }
    )

    if (response.status === 404) {
      const body = InvoiceFileNotFoundBodySchema.parse(
        JSON.parse(Buffer.from(response.data).toString('utf-8'))
      )
      return { ok: false, err: body.reason }
    }

    if (response.status !== 200) {
      logger.error(
        { invoiceNumber, status: response.status },
        'economy-adapter.getInvoiceFile'
      )
      return { ok: false, err: 'unknown' }
    }

    return { ok: true, data: Buffer.from(response.data) }
  } catch (err: unknown) {
    logger.error(
      { invoiceNumber, error: errorMessage(err) },
      'economy-adapter.getInvoiceFile'
    )
    return { ok: false, err: 'unknown' }
  }
}

export async function getInvoiceByInvoiceId(
  invoiceId: string
): Promise<AdapterResult<Invoice, 'not-found' | 'unknown'>> {
  try {
    const response = await axios.get(
      `${config.economyService.url}/invoices/${invoiceId}`,
      { validateStatus: () => true }
    )

    if (response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }

    logger.error(
      { status: response.status },
      'economy-adapter.getInvoiceByInvoiceId'
    )
    return { ok: false, err: 'unknown' }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getInvoiceByInvoiceId')
    return { ok: false, err: 'unknown' }
  }
}

export async function getInvoiceByOcr(
  ocr: string
): Promise<AdapterResult<Invoice, 'not-found' | 'unknown'>> {
  try {
    const response = await axios.get(
      `${config.economyService.url}/invoices/by-ocr/${encodeURIComponent(ocr)}`,
      { validateStatus: () => true }
    )

    if (response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }

    logger.error({ status: response.status }, 'economy-adapter.getInvoiceByOcr')
    return { ok: false, err: 'unknown' }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getInvoiceByOcr')
    return { ok: false, err: 'unknown' }
  }
}

export async function getInvoicePaymentEvents(
  invoiceId: string
): Promise<AdapterResult<InvoicePaymentEvent[], 'unknown' | 'not-found'>> {
  try {
    const response = await axios.get(
      `${config.economyService.url}/invoices/${invoiceId}/payment-events`,
      { validateStatus: () => true }
    )

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }
    if (response.status === 404) {
      return { ok: false, err: 'not-found', statusCode: 404 }
    }

    logger.error(
      { status: response.status },
      'economy-adapter.getInvoicePaymentEvents'
    )
    return { ok: false, err: 'unknown', statusCode: 500 }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getInvoicePaymentEvents')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export async function getInvoicesByContactCode(
  contactCode: string,
  filters?: { from?: Date }
): Promise<AdapterResult<Invoice[], GetInvoicesByContactCodeError>> {
  const url = `${config.economyService.url}/invoices/bycontactcode/${contactCode}`
  try {
    const response = await axios.get(url, {
      params: filters,
      validateStatus: () => true,
    })

    if (response.status === 404) {
      return { ok: false, err: 'not-found', statusCode: 404 }
    }

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }

    // The invoice source is temporarily down. Economy has already logged it
    // as an error, so a warning is enough here.
    if (response.status === 503) {
      logger.warn(
        { status: response.status },
        'economy-adapter.getInvoicesByContactCode: invoice source unavailable'
      )
      return { ok: false, err: 'unavailable', statusCode: 503 }
    }

    logger.error(
      { status: response.status },
      'economy-adapter.getInvoicesByContactCode'
    )
    return { ok: false, err: 'unknown', statusCode: response.status }
  } catch (err: unknown) {
    logger.error(
      { error: errorMessage(err) },
      'economy-adapter.getInvoicesByContactCode'
    )
    return { ok: false, err: 'unknown' }
  }
}

export type GetInvoicesByContactCodeError =
  'not-found' | 'unavailable' | 'unknown'

export type ImportInvoicesError = 'partial-upload' | 'export-failed' | 'unknown'

/**
 * Exports the next batch of rental invoice accounting for a company.
 * For 'partial-upload', `detail` lists the files that reached Xledger; for
 * 'export-failed', `detail` is the reason given by the economy service.
 */
export async function importInvoices(
  companyId: string
): Promise<AdapterResult<economy.ImportInvoicesResponse, ImportInvoicesError>> {
  try {
    const response = await axios.post(
      `${config.economyService.url}/accounting/import-invoices/${encodeURIComponent(companyId)}`,
      undefined,
      // Handle every status here instead of relying on the process-wide
      // axios default set by leasing-adapter.
      { validateStatus: () => true }
    )

    if (response.status === 200) {
      return {
        ok: true,
        data: economy.ImportInvoicesResponseSchema.parse(response.data),
      }
    }

    const errorBody = economy.ImportInvoicesErrorResponseSchema.safeParse(
      response.data
    )
    logger.error(
      { status: response.status, error: errorBody.data?.error },
      'economy-adapter.importInvoices'
    )

    if (!errorBody.success) {
      return { ok: false, err: 'unknown', statusCode: response.status }
    }

    return {
      ok: false,
      err: errorBody.data.error,
      statusCode: response.status,
      detail:
        errorBody.data.error === 'partial-upload'
          ? (errorBody.data.uploadedFiles ?? []).join(', ')
          : errorBody.data.reason,
    }
  } catch (err: unknown) {
    logger.error({ error: errorMessage(err) }, 'economy-adapter.importInvoices')
    return { ok: false, err: 'unknown' }
  }
}

export type GetInvoiceRecipientsMissingAsCustomersError =
  'unknown-company' | 'tenfast-failed' | 'xledger-failed' | 'unknown'

/**
 * Lists the external recipients of a company's unexported invoices that are
 * missing as customers in the economy system. `detail` is the reason given
 * by the economy service.
 */
export async function getInvoiceRecipientsMissingAsCustomers(
  companyId: string
): Promise<
  AdapterResult<
    economy.InvoiceRecipientsMissingAsCustomersResponse,
    GetInvoiceRecipientsMissingAsCustomersError
  >
> {
  try {
    const response = await axios.get(
      `${config.economyService.url}/accounting/invoice-recipients/${encodeURIComponent(companyId)}/missing-customers`,
      { validateStatus: () => true }
    )

    if (response.status === 200) {
      return {
        ok: true,
        data: economy.InvoiceRecipientsMissingAsCustomersResponseSchema.parse(
          response.data
        ),
      }
    }

    const errorBody =
      economy.InvoiceRecipientsMissingAsCustomersErrorResponseSchema.safeParse(
        response.data
      )
    logger.error(
      { status: response.status, error: errorBody.data?.error },
      'economy-adapter.getInvoiceRecipientsMissingAsCustomers'
    )

    if (!errorBody.success) {
      return { ok: false, err: 'unknown', statusCode: response.status }
    }

    return {
      ok: false,
      err: errorBody.data.error,
      statusCode: response.status,
      detail: errorBody.data.reason,
    }
  } catch (err: unknown) {
    logger.error(
      { error: errorMessage(err) },
      'economy-adapter.getInvoiceRecipientsMissingAsCustomers'
    )
    return { ok: false, err: 'unknown' }
  }
}

export async function getInvoicesSentToDebtCollection(
  contactCode: string,
  from?: Date
): Promise<AdapterResult<Invoice[], GetInvoicesByContactCodeError>> {
  const invoicesResult = await getInvoicesByContactCode(contactCode, { from })
  if (!invoicesResult.ok) {
    return {
      ok: false,
      err: invoicesResult.err,
      statusCode: invoicesResult.statusCode,
    }
  }

  // reference is the paying contact's code: cmctc.cmctckod from Xpand,
  // subledger.code from Xledger. The endpoint also returns invoices for
  // shared leases paid by a co-holder, which must not count here. Compared
  // case-insensitively: the lookup itself accepts any casing, and a mismatch
  // here would fail open (no invoices = credit check passes).
  const normalize = (code: string) => code.trim().toUpperCase()
  const isPaidBy = (invoice: Invoice) =>
    normalize(invoice.reference) === normalize(contactCode)

  const hasDebtCollection = invoicesResult.data.filter((invoice: Invoice) => {
    return invoice.sentToDebtCollection !== undefined && isPaidBy(invoice)
  })

  return { ok: true, data: hasDebtCollection }
}

export async function getMiscellaneousInvoiceDataForLease(
  rentalId: string
): Promise<
  AdapterResult<{ costCentre: string; propertyCode: string }, 'unknown'>
> {
  const url = `${config.economyService.url}/invoices/miscellaneous/${rentalId}`
  const response = await axios.get(url)
  if (response.status === 200) {
    return { ok: true, data: response.data.content }
  }

  return { ok: false, err: 'unknown' }
}

export async function submitMiscellaneousInvoice(
  invoice: any,
  attachment: any
): Promise<
  AdapterResult<
    Array<{ node: { dbId: number } }>,
    SubmitMiscellaneousInvoiceErrorCodes
  >
> {
  const formData = new FormData()

  if (attachment) {
    const fileBuffer = fs.readFileSync(attachment.filepath)

    formData.append(
      'attachment',
      new Blob([fileBuffer]),
      attachment.originalFilename
    )
  }

  formData.append('invoice', JSON.stringify(invoice))

  try {
    const url = `${config.economyService.url}/miscellaneous-invoices`
    const response = await axios.postForm(url, formData, {
      // Resolve on 4xx so error bodies from economy can be inspected. Matches
      // the repo-wide axios default (see leasing-adapter) without depending on
      // that module having been imported.
      validateStatus: (status) => status >= 200 && status < 500,
    })

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }

    if (
      response.status === 404 &&
      response.data?.type ===
        SubmitMiscellaneousInvoiceErrorCodes.XledgerCustomerNotFound
    ) {
      return {
        ok: false,
        err: SubmitMiscellaneousInvoiceErrorCodes.XledgerCustomerNotFound,
        statusCode: 404,
      }
    }

    logger.error(
      { status: response.status },
      'economy-adapter.submitMiscellaneousInvoice'
    )
    return { ok: false, err: SubmitMiscellaneousInvoiceErrorCodes.Unknown }
  } catch (err: unknown) {
    logger.error({ err }, 'economy-adapter.submitMiscellaneousInvoice')
    return { ok: false, err: SubmitMiscellaneousInvoiceErrorCodes.Unknown }
  }
}

export async function getInvoices({
  from,
  to,
  remainingAmountGreaterThan,
}: {
  from?: Date
  to?: Date
  remainingAmountGreaterThan?: number
}): Promise<AdapterResult<Invoice[], 'unknown'>> {
  try {
    const pageSize = 500
    let after: string | undefined = undefined
    let allInvoices: Invoice[] = []
    let hasNextPage = true

    while (hasNextPage) {
      const response: any = await axios.get(
        `${config.economyService.url}/invoices`,
        {
          params: { from, to, remainingAmountGreaterThan, after, pageSize },
        }
      )

      if (response.status === 200) {
        const { content, pageInfo } = response.data.content
        allInvoices = allInvoices.concat(content)
        hasNextPage = pageInfo?.hasNextPage
        after = pageInfo?.endCursor
      } else {
        logger.error({ status: response.status }, 'economy-adapter.getInvoices')
        return { ok: false, err: 'unknown', statusCode: 500 }
      }
    }

    return { ok: true, data: allInvoices }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getInvoices')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export async function getMiscellaneousInvoices({
  from,
  to,
  after,
  pageSize,
}: {
  from?: Date
  to?: Date
  after?: string
  pageSize?: number
}): Promise<
  AdapterResult<
    {
      content: MiscellaneousInvoice[]
      pageInfo: { hasNextPage: boolean; endCursor?: string }
    },
    'unknown'
  >
> {
  try {
    const response = await axios.get(
      `${config.economyService.url}/miscellaneous-invoices`,
      { params: { from, to, after, pageSize } }
    )

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }

    logger.error(
      { status: response.status },
      'economy-adapter.getMiscellaneousInvoices'
    )
    return { ok: false, err: 'unknown', statusCode: 500 }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getMiscellaneousInvoices')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export async function getRentInvoiceRows(
  invoiceIds: string[]
): Promise<AdapterResult<RentInvoiceRow[], 'unknown'>> {
  try {
    const pageSize = 500
    let allRows: RentInvoiceRow[] = []
    for (let i = 0; i < invoiceIds.length; i += pageSize) {
      const batch = invoiceIds.slice(i, i + pageSize)
      const response = await axios.post(
        `${config.economyService.url}/rent-invoice-rows/batch`,
        { invoiceIds: batch }
      )
      if (response.status === 200) {
        allRows = allRows.concat(response.data.content)
      } else {
        logger.error(
          { status: response.status },
          'economy-adapter.getRentInvoiceRows'
        )
        return { ok: false, err: 'unknown', statusCode: 500 }
      }
    }
    return { ok: true, data: allRows }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getRentInvoiceRows')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export async function deferInvoice(params: {
  invoiceId: string
  endDate: string
  madeByEmail: string
  reason: string
}): Promise<AdapterResult<true, economy.DeferralErrorCode | 'unknown'>> {
  try {
    const response = await axios.put(
      `${config.economyService.url}/invoices/${params.invoiceId}/deferral`,
      {
        endDate: params.endDate,
        madeByEmail: params.madeByEmail,
        reason: params.reason,
      },
      { validateStatus: () => true }
    )

    if (response.status === 200) {
      return { ok: true, data: true }
    }

    const code = response.data?.code
    if (economy.isDeferralErrorCode(code)) {
      if (response.status === 404 && code === 'invoice-not-found') {
        return { ok: false, err: 'invoice-not-found', statusCode: 404 }
      }
      if (response.status === 422 && code === 'invoice-not-eligible') {
        return { ok: false, err: 'invoice-not-eligible', statusCode: 422 }
      }
      if (response.status === 500 && code === 'tenfast-failed') {
        return { ok: false, err: 'tenfast-failed', statusCode: 500 }
      }
      if (response.status === 500 && code === 'xledger-failed') {
        return { ok: false, err: 'xledger-failed', statusCode: 500 }
      }
    }

    logger.error({ status: response.status }, 'economy-adapter.deferInvoice')
    return { ok: false, err: 'unknown', statusCode: response.status }
  } catch (err: unknown) {
    logger.error(err, 'economy-adapter.deferInvoice')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export async function getContacts(): Promise<
  AdapterResult<XledgerContact[], 'unknown'>
> {
  const url = `${config.economyService.url}/contacts`
  const response = await axios.get(url)
  if (response.status === 200) {
    return { ok: true, data: response.data.content }
  }

  return { ok: false, err: 'unknown' }
}

export async function getProjects(): Promise<
  AdapterResult<XledgerProject[], 'unknown'>
> {
  const url = `${config.economyService.url}/projects`
  const response = await axios.get(url)
  if (response.status === 200) {
    return { ok: true, data: response.data.content }
  }

  return { ok: false, err: 'unknown' }
}

export async function getPaymentEvents(
  matchIds: number[]
): Promise<AdapterResult<InvoicePaymentEvent[], 'unknown'>> {
  try {
    const pageSize = 500
    let allEvents: InvoicePaymentEvent[] = []
    for (let i = 0; i < matchIds.length; i += pageSize) {
      const batch = matchIds.slice(i, i + pageSize)
      const response = await axios.post(
        `${config.economyService.url}/payment-events/batch`,
        { matchIds: batch }
      )
      if (response.status === 200) {
        allEvents = allEvents.concat(response.data.content)
      } else {
        logger.error(
          { status: response.status },
          'economy-adapter.getPaymentEvents'
        )
        return { ok: false, err: 'unknown', statusCode: 500 }
      }
    }
    return { ok: true, data: allEvents }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getPaymentEvents')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

type InvoiceDetails = {
  invoiceId: string
  details: { leaseId: string; costCentre: string | null }[]
}

export async function getLeaseDetailsForInvoices(
  invoiceIds: string[]
): Promise<AdapterResult<InvoiceDetails[], 'unknown'>> {
  try {
    const pageSize = 500
    let allLeaseDetails: InvoiceDetails[] = []
    for (let i = 0; i < invoiceIds.length; i += pageSize) {
      const batch = invoiceIds.slice(i, i + pageSize)
      const response = await axios.post(
        `${config.economyService.url}/lease-details/batch`,
        { invoiceIds: batch }
      )
      if (response.status === 200) {
        allLeaseDetails = allLeaseDetails.concat(response.data.content)
      } else {
        logger.error(
          { status: response.status },
          'economy-adapter.getLeaseDetailsForInvoice'
        )
        return { ok: false, err: 'unknown', statusCode: 500 }
      }
    }
    return { ok: true, data: allLeaseDetails }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getLeaseDetailsForInvoice')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export async function processIMD(
  csv: string
): Promise<
  AdapterResult<
    z.infer<typeof economy.ProcessIMDResponseSchema>,
    'invalid-csv' | 'unknown'
  >
> {
  try {
    const response = await axios.post(
      `${config.economyService.url}/imd/process`,
      { csv }
    )

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }

    if (response.status === 400) {
      return { ok: false, err: 'invalid-csv', statusCode: 400 }
    }

    logger.error({ status: response.status }, 'economy-adapter.processIMD')
    return { ok: false, err: 'unknown', statusCode: response.status }
  } catch (err) {
    logger.error(err, 'economy-adapter.processIMD')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export async function getInvoiceChannels(
  recipients: economy.LookupRecipient[]
): Promise<AdapterResult<economy.ChannelLookupResponse, string>> {
  try {
    const response = await axios.post(
      `${config.economyService.url}/invoice-channels`,
      {
        recipients,
      }
    )

    if (response.status === 200) {
      const parsed = economy.ChannelLookupResponseSchema.safeParse(
        response.data.content
      )
      if (!parsed.success) {
        logger.error(
          parsed.error,
          'Failed to parse invoice channel lookup response'
        )
        return { ok: false, err: 'schema-error' }
      }

      return {
        ok: true,
        data: parsed.data,
      }
    }
    logger.error(
      { status: response.status },
      'economy-adapter.getInvoiceChannels'
    )
    return { ok: false, err: 'unknown', statusCode: response.status }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getInvoiceChannels')
    if (err instanceof AxiosError) {
      return { ok: false, err: err.response?.data.message }
    }

    return { ok: false, err: 'unknown' }
  }
}

const AutogiroConsentSchema = z.object({
  payerSSN: z.string(),
  status: z.enum(['ACTIVE', 'MANUAL']),
})

type AutogiroConsent = z.infer<typeof AutogiroConsentSchema>

export async function getAutogiroConsent(
  nationalRegistrationNumber: string
): Promise<AdapterResult<AutogiroConsent, 'not-found' | 'unknown'>> {
  try {
    const response = await axios.get(
      `${config.economyService.url}/autogiro-consent/${nationalRegistrationNumber}`
    )

    if (response.status === 200) {
      const parsed = AutogiroConsentSchema.parse(response.data.content)
      return { ok: true, data: parsed }
    }

    if (response.status === 404) {
      return { ok: false, err: 'not-found', statusCode: 404 }
    }

    logger.error(
      { status: response.status },
      'economy-adapter.getAutogiroConsent'
    )
    return { ok: false, err: 'unknown', statusCode: response.status }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getAutogiroConsent')
    return { ok: false, err: 'unknown' }
  }
}

const PaymentsSinceResultSchema = z.object({
  events: schemas.v1.PaymentSyncEventSchema.array(),
  lastCursor: z.string().nullable(),
})

export type PaymentsSinceResult = z.infer<typeof PaymentsSinceResultSchema>

export async function getLatestPaymentCursor(): Promise<
  AdapterResult<string | null, 'unknown'>
> {
  try {
    const response = await axios.get(
      `${config.economyService.url}/payments/latest-cursor`
    )

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }
    logger.error(
      { status: response.status },
      'economy-adapter.getLatestPaymentCursor'
    )
    return { ok: false, err: 'unknown', statusCode: response.status }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getLatestPaymentCursor')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export async function getPaymentsSince(
  afterCursor: string
): Promise<AdapterResult<PaymentsSinceResult, 'unknown'>> {
  try {
    const response = await axios.get(
      `${config.economyService.url}/payments/since`,
      { params: { after: afterCursor } }
    )

    if (response.status === 200) {
      const parsed = PaymentsSinceResultSchema.parse(response.data.content)
      return { ok: true, data: parsed }
    }

    logger.error(
      { status: response.status },
      'economy-adapter.getPaymentsSince'
    )
    return { ok: false, err: 'unknown', statusCode: response.status }
  } catch (err: any) {
    logger.error(err, 'economy-adapter.getPaymentsSince')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export type RecordInvoicePaymentError =
  'not-found' | 'payment-rejected' | 'unknown'

/**
 * 'payment-rejected' means the invoice can never take the payment (it is
 * credited or voided); `detail` says why.
 */
export async function recordInvoicePayment(
  invoiceId: string,
  payment: { amount: number; dateTime: Date; method: string }
): Promise<AdapterResult<null, RecordInvoicePaymentError>> {
  try {
    const response = await axios.post(
      `${config.economyService.url}/invoices/${encodeURIComponent(invoiceId)}/payments`,
      {
        amount: payment.amount,
        dateTime: payment.dateTime.toISOString(),
        method: payment.method,
      },
      // Handle every status here instead of relying on the process-wide
      // axios default set by leasing-adapter.
      { validateStatus: () => true }
    )

    if (response.status === 200) {
      return { ok: true, data: null }
    }
    if (response.status === 404) {
      return { ok: false, err: 'not-found', statusCode: 404 }
    }
    if (response.status === 409) {
      const body = economy.RecordPaymentRejectedResponseSchema.safeParse(
        response.data
      )
      if (body.success) {
        return {
          ok: false,
          err: 'payment-rejected',
          statusCode: 409,
          detail: body.data.reason,
        }
      }
    }

    logger.error(
      { status: response.status },
      'economy-adapter.recordInvoicePayment'
    )
    return { ok: false, err: 'unknown', statusCode: response.status }
  } catch (err: unknown) {
    logger.error(
      { error: errorMessage(err) },
      'economy-adapter.recordInvoicePayment'
    )
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

/**
 * Relation writes wait on this upsert synchronously before answering the
 * caseworker, so it may not hang for as long as the OS allows.
 */
const SYNC_CONTACT_TIMEOUT_MS = 30_000

export async function syncContactToEconomy(
  contactCode: string,
  contactData: Omit<SyncContactToEconomyPayload, 'contactCode'>,
  options?: { create?: boolean }
): Promise<
  AdapterResult<
    { skipped: boolean; undo?: SyncContactToEconomyUndo | null },
    'sync-failed' | 'unknown'
  >
> {
  const payload: SyncContactToEconomyPayload = {
    contactCode,
    ...contactData,
  }

  try {
    const response = await axios.post(
      `${config.economyService.url}/customers/${contactCode}/sync${options?.create ? `?create=${options.create}` : ''}`,
      payload,
      {
        timeout: SYNC_CONTACT_TIMEOUT_MS,
        // leasing-adapter makes every 4xx resolve on the shared axios instance
        validateStatus: (status) => status >= 200 && status < 300,
      }
    )
    const undo = SyncContactToEconomyUndoSchema.nullable().safeParse(
      response.data?.undo
    )
    return {
      ok: true,
      data: {
        skipped: response.data?.skipped === true,
        ...(undo.success && { undo: undo.data }),
      },
    }
  } catch (err) {
    logger.error(
      {
        contactCode,
        status: axios.isAxiosError(err) ? err.response?.status : undefined,
        errorName: errorName(err),
        message: errorMessage(err),
      },
      'economy-adapter.syncContactToEconomy'
    )
    if (axios.isAxiosError(err) && err.response) {
      return {
        ok: false,
        err: 'sync-failed',
        statusCode: err.response.status,
      }
    }
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export const undoContactSyncInEconomy = async (
  contactCode: string,
  undo: SyncContactToEconomyUndo
): Promise<AdapterResult<null, 'not-found' | 'sync-failed' | 'unknown'>> => {
  const result = await syncContactToEconomy(contactCode, undo.previous)
  if (!result.ok) return result
  return result.data.skipped
    ? { ok: false, err: 'not-found' }
    : { ok: true, data: null }
}
