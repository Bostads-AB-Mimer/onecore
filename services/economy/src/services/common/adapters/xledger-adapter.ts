import fs from 'node:fs'
import { randomUUID } from 'crypto'
import dayjs from 'dayjs'
import SftpClient from 'ssh2-sftp-client'
import { Readable } from 'stream'
import { gql } from 'graphql-request'
import {
  Invoice,
  InvoicePaymentEvent,
  InvoiceTransactionType,
  MiscellaneousInvoice,
  MiscellaneousInvoiceArticle,
  MiscellaneousInvoiceBaseItem,
  PaymentStatus,
  PaymentSyncEvent,
  SubmitMiscellaneousInvoiceErrorCodes,
  XledgerContact,
  XledgerProject,
} from '@onecore/types'
import { logger, loggedAxios as axios } from '@onecore/utilities'
import { match, P } from 'ts-pattern'
import { z } from 'zod'

import config from '../../../common/config'
import { AdapterResult, InvoiceDataRow } from '../../../common/types'
import { InvoiceWithAccounting } from '@src/common/types/typesv2'

const XledgerAuthHeader = {
  Authorization: 'token ' + config.xledger.apiToken,
}

const axiosOptions = {
  method: 'POST',
  headers: {
    'Content-type': 'application/json',
    ...XledgerAuthHeader,
  },
}

const TransactionSourceDbId = {
  AR: 797,
  SO: 600,
  OS: 3536,
}
interface XledgerResponse {
  status: 'ok' | 'retry' | 'error' | 'insufficient-credits'
  data: any
  query?: string
}

interface XledgerGraphQlQuery {
  query: string
  variables?: Record<string, any>
}

const getCallerFromError = (error: Error) => {
  return error.stack
    ?.split('\n')[4]
    .trim()
    .replace('at async ', '')
    .split(' ')[0]
}

const stringifyGraphQlQuery = (query: XledgerGraphQlQuery) =>
  `Query: ${query.query}${query.variables ? `\nVariables: ${JSON.stringify(query.variables, null, 2)}` : ''}`

// Bounds retry storms. Capped attempts, jittered backoff, a request timeout and a concurrency cap.
export const xledgerRequestPolicy = { ...config.xledger.requestPolicy }

// Test-only override; production values come from config.
export const setXledgerRequestPolicy = (
  policy: Partial<typeof xledgerRequestPolicy>
) => Object.assign(xledgerRequestPolicy, policy)

// Exponential backoff capped at maxDelayMs, then scaled by a random factor
// in [0.5, 1.5) so the effective ceiling is 1.5 * maxDelayMs.
export const retryDelayMs = (attempt: number, random = Math.random) => {
  const { baseDelayMs, maxDelayMs } = xledgerRequestPolicy
  const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1))
  return Math.round(exponential * (0.5 + random()))
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Thrown when Xledger could not be reached or answered that it is down, so
 * callers can tell "try again later" apart from other failures.
 */
export class XledgerUnavailableError extends Error {
  constructor(readonly status?: number) {
    super(`Xledger unavailable${status ? ` (status ${status})` : ''}`)
    this.name = 'XledgerUnavailableError'
  }
}

/**
 * Thrown when the hourly Xledger API credits are used up. Requests are not
 * sent until resetAt (at most a minute ahead, see CREDIT_BREAKER_MAX_HOLD_MS),
 * so a write never reached Xledger and can be sent again after resetAt.
 * Extends XledgerUnavailableError since callers should treat it as "try again
 * later".
 */
export class XledgerInsufficientCreditsError extends XledgerUnavailableError {
  constructor(readonly resetAt: Date) {
    super()
    this.name = 'XledgerInsufficientCreditsError'
    this.message = `Xledger API credits exhausted until ${resetAt.toISOString()}`
  }
}

const INSUFFICIENT_CREDITS_CODE = 'BAD_REQUEST.INSUFFICIENT_CREDITS'
// The breaker holds for at most this long, even when Xledger gives a later
// reset time. Xledger can restore credits before the hourly reset (e.g. when
// its support resets them manually), so economy probes Xledger again after a
// minute instead of sitting out the hour. A minute still stops nearly every
// request during an outage and logs the outage at most once a minute.
const CREDIT_BREAKER_MAX_HOLD_MS = 60 * 1000
// Xledger puts the reset time only in the message text, e.g. "Insufficient
// credits. Your credits will reset at 2026-12-16T09:37:16Z. ...". It is read
// as data only; whether the breaker trips is decided by the error code.
const RESET_AT_PATTERN = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/

let creditsResetAt: Date | null = null
// True while the one request testing the credits after a hold waits for Xledger's answer.
let creditProbeInFlight = false

// Test-only reset of the credit breaker.
export const resetXledgerCreditBreaker = () => {
  creditsResetAt = null
  creditProbeInFlight = false
}

// The time the breaker holds until while it is open, otherwise null.
const creditBreakerOpenUntil = (now = new Date()): Date | null =>
  creditsResetAt && now < creditsResetAt ? creditsResetAt : null

type CreditBreakerTurn =
  { kind: 'call'; isProbe: boolean } | { kind: 'held'; resetAt: Date }

// After a hold, one request goes to Xledger as a probe and the others fail fast until it
// answers, so credits that are still exhausted cost one failed request per hold.
const takeCreditBreakerTurn = (now = new Date()): CreditBreakerTurn => {
  if (!creditsResetAt) return { kind: 'call', isProbe: false }
  if (now < creditsResetAt || creditProbeInFlight) {
    return { kind: 'held', resetAt: creditsResetAt }
  }
  creditProbeInFlight = true
  return { kind: 'call', isProbe: true }
}

const closeCreditBreaker = () => {
  creditsResetAt = null
  logger.info({}, 'Xledger API credits available again')
}

// Holds until the reset time Xledger gives, but never longer than
// CREDIT_BREAKER_MAX_HOLD_MS. A reset time that is missing, unreadable or
// already passed (clock skew or a slow response) holds for the full minute.
const parseCreditsResetAt = (message: unknown, now = new Date()): Date => {
  const maxHoldUntil = now.getTime() + CREDIT_BREAKER_MAX_HOLD_MS
  const match =
    typeof message === 'string' ? RESET_AT_PATTERN.exec(message) : null
  const parsed = match ? new Date(match[0]) : null
  if (!parsed || isNaN(parsed.getTime()) || parsed <= now) {
    return new Date(maxHoldUntil)
  }
  return new Date(Math.min(parsed.getTime(), maxHoldUntil))
}

const openCreditBreaker = (message: unknown): Date => {
  const now = new Date()
  const openUntil = creditBreakerOpenUntil(now)
  const resetAt = parseCreditsResetAt(message, now)
  // While the breaker is open, never move its end backwards: a request that
  // was in flight may come back with an earlier time. Once it has expired, a
  // new opening starts a fresh hold.
  const holdUntil = openUntil && openUntil > resetAt ? openUntil : resetAt
  creditsResetAt = holdUntil
  // Requests already in flight may all come back with this error; log once
  // per opening, so at most about once a minute.
  if (!openUntil) {
    logger.error(
      { resetAt: holdUntil.toISOString() },
      `Xledger API credits exhausted, not calling Xledger until ${holdUntil.toISOString()}`
    )
  }
  return holdUntil
}

const RETRY_ERROR_CODES = new Set([
  'BAD_REQUEST.BURST_RATE_LIMIT_REACHED',
  'BAD_REQUEST.BURST_LIMIT_REACHED',
  'BAD_REQUEST.CONCURRENCY_LIMIT_REACHED',
])

// Xledger is down or the request never reached it. 504 is left out since it
// may also mean a slow query, and retrying that only adds load.
const UNAVAILABLE_STATUSES = new Set([502, 503])
const UNAVAILABLE_CODES = new Set(['ECONNREFUSED', 'ECONNRESET'])

const getUnavailableStatus = (
  err: unknown
): { status?: number } | undefined => {
  if (!axios.isAxiosError(err)) return undefined
  const status = err.response?.status
  if (status !== undefined) {
    return UNAVAILABLE_STATUSES.has(status) ? { status } : undefined
  }
  return err.code && UNAVAILABLE_CODES.has(err.code) ? {} : undefined
}

// Only reads are retried. A write may already have been applied when Xledger
// (or a gateway in front of it) answers with an error, so a retry could, for
// example, create a miscellaneous invoice twice. Every write in this adapter
// is a GraphQL mutation or a file upload.
const isRead = (query: XledgerGraphQlQuery, attachment?: unknown) =>
  !attachment && !/^\s*mutation\b/.test(query.query)

let inFlight = 0
const waiting: Array<() => void> = []

const acquireSlot = async () => {
  if (inFlight < xledgerRequestPolicy.maxConcurrency) {
    inFlight++
    return
  }
  await new Promise<void>((resolve) => waiting.push(resolve))
}

// Hands the slot straight to the next waiter so inFlight never overshoots.
const releaseSlot = () => {
  const next = waiting.shift()
  if (next) next()
  else inFlight--
}

const makeXledgerRequest = async (
  query: XledgerGraphQlQuery,
  attachment?: any // TODO formidable file PersistentFileStorage
): Promise<any> => {
  const { maxAttempts, unavailableMaxAttempts } = xledgerRequestPolicy
  let unavailableAttempts = 0

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await acquireSlot()
    let result: XledgerResponse | undefined
    let isProbe = false
    try {
      // Checked after acquiring the slot so queued requests and retries are
      // also stopped once another request has tripped the breaker.
      const turn = takeCreditBreakerTurn()
      if (turn.kind === 'held') {
        logger.debug(
          { resetAt: turn.resetAt.toISOString() },
          'Xledger API credits exhausted, skipping request'
        )
        throw new XledgerInsufficientCreditsError(turn.resetAt)
      }
      isProbe = turn.isProbe
      result = await makeXledgerHttpRequest(query, attachment)
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.code === 'ECONNABORTED') {
        logger.warn(
          { attempt, timeoutMs: xledgerRequestPolicy.timeoutMs, inFlight },
          `Xledger request timed out\n${stringifyGraphQlQuery(query)}`
        )
      }
      const unavailable = getUnavailableStatus(err)
      if (!unavailable) throw err

      unavailableAttempts++
      const retryable = isRead(query, attachment)
      const isLast =
        !retryable ||
        unavailableAttempts >= unavailableMaxAttempts ||
        attempt === maxAttempts
      logger.warn(
        {
          attempt: unavailableAttempts,
          maxAttempts: unavailableMaxAttempts,
          status: unavailable.status,
          code: axios.isAxiosError(err) ? err.code : undefined,
          retryable,
        },
        !retryable
          ? 'Xledger unavailable, not retrying a write since it may have been applied'
          : isLast
            ? 'Xledger unavailable, giving up'
            : 'Xledger unavailable, waiting and retrying'
      )
      // A write may have been applied, so it must not look like "try again later".
      if (!retryable) throw err
      if (isLast) throw new XledgerUnavailableError(unavailable.status)
    } finally {
      // A probe without an answer (timeout, network) proves nothing: the next request probes instead.
      if (isProbe) creditProbeInFlight = false
      releaseSlot()
    }

    // No result means Xledger was unavailable and we try again.
    if (!result) {
      await sleep(retryDelayMs(unavailableAttempts))
      continue
    }

    if (result.status === 'insufficient-credits') {
      throw new XledgerInsufficientCreditsError(openCreditBreaker(result.data))
    }

    // Any other answer to the probe means Xledger accepts requests again, except a burst
    // limit, which says nothing about credits: the retry then probes again.
    if (isProbe && result.status !== 'retry') closeCreditBreaker()

    if (result.status === 'ok') {
      return result.data
    }

    if (result.status === 'retry') {
      const isLast = attempt === maxAttempts
      logger.warn(
        { attempt, maxAttempts, inFlight, queueLength: waiting.length },
        isLast
          ? 'Xledger rate limit exceeded, giving up'
          : 'Xledger rate limit exceeded, waiting and retrying'
      )
      if (!isLast) await sleep(retryDelayMs(attempt))
      continue
    }

    const error = new Error(
      result.data.map((error: any) => error.message).join('\n')
    )
    logger.error(
      { err: error },
      `Error making Xledger request\n${stringifyGraphQlQuery(query)}\n(${getCallerFromError(error)})`
    )
    throw error
  }

  throw new Error(`Xledger rate limit exceeded after ${maxAttempts} attempts`)
}

// Xledger's special top-level query field reporting what a request cost in API
// credits, the credits left in the current one-hour window and when the window
// resets. GraphQL does not allow it in a mutation, so add it to queries only.
const rateLimitSelection = 'rateLimit { cost remaining resetAt }'

// Xledger's docs name the fields but not their types, so accept any primitive
// and log it as received; the logs then show the real types.
const RateLimitPrimitive = z.union([z.number(), z.string(), z.null()])
const RateLimitSchema = z.object({
  cost: RateLimitPrimitive,
  remaining: RateLimitPrimitive,
  resetAt: RateLimitPrimitive,
})

// Logs the credit cost of one query. It never throws, so the rateLimit part
// can never break the query result. A missing rateLimit is skipped; one with
// an unexpected shape is logged raw at debug level.
const logXledgerQueryCost = (caller: string, response: unknown) => {
  const body = z
    .object({ data: z.object({ rateLimit: z.unknown() }) })
    .safeParse(response)
  const rawRateLimit = body.success ? body.data.data.rateLimit : undefined
  if (rawRateLimit === undefined || rawRateLimit === null) return

  const rateLimit = RateLimitSchema.safeParse(rawRateLimit)
  if (!rateLimit.success) {
    logger.debug(
      { caller, rateLimit: rawRateLimit },
      'Xledger query cost: unexpected rateLimit shape'
    )
    return
  }

  const { cost, remaining, resetAt } = rateLimit.data
  logger.info({ caller, cost, remaining, resetAt }, 'Xledger query cost')
}

const makeXledgerHttpRequest = async (
  query: XledgerGraphQlQuery,
  attachment?: any
): Promise<XledgerResponse> => {
  let result: axios.AxiosResponse

  if (attachment) {
    const formData = new FormData()

    const fileBuffer = fs.readFileSync(attachment.filepath)
    formData.append(
      attachment.originalFilename,
      new Blob([fileBuffer]),
      attachment.originalFilename
    )
    formData.append('content', JSON.stringify(query))

    result = await axios.postForm(`${config.xledger.url}`, formData, {
      headers: {
        ...XledgerAuthHeader,
      },
      timeout: xledgerRequestPolicy.timeoutMs,
    })
  } else {
    result = await axios(`${config.xledger.url}`, {
      data: query,
      ...axiosOptions,
      timeout: xledgerRequestPolicy.timeoutMs,
    })
  }

  if (result.status === 200) {
    if (result.data && result.data.errors) {
      if (RETRY_ERROR_CODES.has(result.data.errors[0].code)) {
        return { status: 'retry', data: {} }
      } else if (result.data.errors[0].code === INSUFFICIENT_CREDITS_CODE) {
        return {
          status: 'insufficient-credits',
          data: result.data.errors[0].message,
        }
      } else {
        return { status: 'error', data: result.data.errors, query: query.query }
      }
    } else {
      return { status: 'ok', data: result.data, query: query.query }
    }
  } else {
    return { status: 'error', data: result.data.errors, query: query.query }
  }
}

const dateFromString = (dateString: string): Date => {
  return new Date(Date.parse(dateString))
}

const dateToGraphQlDateString = (date: Date): string => {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  return `${year}-${month > 9 ? month : `0${month}`}-${day > 9 ? day : `0${day}`}`
}

const dateFromXledgerDateString = (xledgerDateString: string): Date => {
  const dateString =
    xledgerDateString.substring(0, 4) +
    '-' +
    xledgerDateString.substring(4, 6) +
    '-' +
    xledgerDateString.substring(6, 8)

  return dateFromString(dateString)
}

const dateToXledgerDateString = (date: Date): string => {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  return `${year}-${month > 9 ? month : `0${month}`}-${day > 9 ? day : `0${day}`}`
}

// Extract deferment date from description like "Anstånd till 2025-12-31"
export const getDefermentDate = (
  description: string | undefined
): Date | undefined => {
  if (!description) return undefined
  const match = description.match(/Anstånd till (\d{4}-\d{2}-\d{2})/)
  if (match && match[1]) {
    return new Date(match[1])
  }
  return undefined
}

export type ParsedXledgerInvoice = {
  invoice: Invoice
  defermentEndDate?: Date
}

/*
 * If invoice is "ströfaktura", then the field "paymentReference"
 * will be present and point to the original invoice.
 * If invoice number ends with "K" we get the original invoice by simply
 * removing the "K" from the invoice number.
 */
function getInvoiceCredit(invoiceNode: any): Invoice['credit'] {
  return match(invoiceNode)
    .with({ paymentReference: P.string }, (data) => ({
      originalInvoiceId: data.paymentReference,
    }))
    .with({ invoiceNumber: P.string.endsWith('K') }, (v) => ({
      originalInvoiceId: v.invoiceNumber.replace('K', ''),
    }))
    .otherwise(() => null)
}

const transformToInvoice = (invoiceData: any): ParsedXledgerInvoice => {
  const InvoiceTypeMap: Record<number, Invoice['type']> = {
    600: 'Other',
    797: 'Regular',
    3536: 'Regular',
  }

  // Match "Sergel Inkasso" and optionally a space followed by an 8-digit date string
  const debtCollectionRegex = /Sergel Inkasso(?: (?<date>\d{8}))?/

  let sentToDebtCollection: Date | undefined

  if (typeof invoiceData.node.text === 'string') {
    const match = (invoiceData.node.text as string).match(debtCollectionRegex)

    if (match) {
      if (match.groups?.date) {
        const date = dateFromXledgerDateString(match.groups.date)

        if (date.toString() !== 'Invalid Date') {
          sentToDebtCollection = date
        } else {
          logger.warn(
            `Invalid debt collection date in invoice description: ${invoiceData.node.text}`
          )
        }
      } else {
        // Sent to inkasso from Xpand, set to expiration date
        sentToDebtCollection = dateFromString(invoiceData.node.dueDate)
      }
    }
  }

  const defermentEndDate = getDefermentDate(invoiceData.node.text)

  const invoice: Omit<Invoice, 'paymentStatus'> = {
    invoiceId: invoiceData.node.invoiceNumber,
    leaseIds: [],
    reference: invoiceData.node.subledger.code,
    amount: parseFloat(invoiceData.node.amount),
    invoiceDate: dateFromString(invoiceData.node.invoiceDate),
    fromDate: dateFromString(invoiceData.node.period.fromDate),
    toDate: dateFromString(invoiceData.node.period.toDate),
    expirationDate: dateFromString(invoiceData.node.dueDate),
    debitStatus: 0,
    transactionType: InvoiceTransactionType.Rent,
    transactionTypeName: randomUUID(),
    paidAmount:
      parseFloat(invoiceData.node.amount) -
      parseFloat(invoiceData.node.invoiceRemaining),
    remainingAmount: parseFloat(invoiceData.node.invoiceRemaining),
    type: InvoiceTypeMap[invoiceData.node.headerTransactionSourceDbId],
    description: invoiceData.node.text ?? undefined,
    sentToDebtCollection,
    source: 'next',
    invoiceRows: [],
    invoiceFileUrl: invoiceData.node.invoiceFile?.url,
    credit: getInvoiceCredit(invoiceData.node),
    accountCode: invoiceData.node.account?.code,
    costCentre: invoiceData.node.glDimension?.glObject1?.code,
  }

  // TODO? handle overpaid invoices (negative remainingAmount)?
  // TODO? DO we want a unique status for invoices paid after due date?
  function getPaymentStatus(
    invoice: Omit<Invoice, 'paymentStatus'>,
    defermentEndDate?: Date
  ) {
    if (!invoice.remainingAmount || invoice.remainingAmount <= 0) {
      return PaymentStatus.Paid
    }

    const now = new Date()
    const overdueDate = defermentEndDate ?? invoice.expirationDate

    if (overdueDate && now > dayjs(overdueDate).endOf('day').toDate()) {
      return PaymentStatus.Overdue
    }
    if (invoice.remainingAmount < invoice.amount) {
      return PaymentStatus.PartlyPaid
    }

    return PaymentStatus.Unpaid
  }

  const invoiceWithPaymentStatus = {
    ...invoice,
    paymentStatus: getPaymentStatus(invoice, defermentEndDate),
  }

  return {
    invoice: invoiceWithPaymentStatus,
    ...(defermentEndDate && { defermentEndDate }),
  }
}

export interface XledgerCustomer {
  contactCode: string
  address: {
    street: string
    postalCode: string
    city: string
  }
  fullName: string
  nationalRegistrationNumber: string
  phoneNumber?: string
}

const transformToContact = (contactData: any): XledgerContact => {
  return {
    dbId: contactData.dbId,
    fullName: contactData.name,
    firstName: contactData.firstName,
    lastName: contactData.lastName,
    phoneNumber: contactData.phone,
    email: contactData.email,
  }
}

const transformToProject = (projectData: any): XledgerProject => {
  return {
    code: projectData.code,
    description: projectData.description,
  }
}

const transformToCustomer = (customerData: any): XledgerCustomer => {
  return {
    contactCode: customerData.code,
    address: {
      street: customerData.address.streetAddress,
      postalCode: customerData.address.zipCode,
      city: customerData.address.place,
    },
    fullName: customerData.description,
    nationalRegistrationNumber: customerData.company.companyNumber,
    phoneNumber: customerData.phone,
  }
}

export const getCustomer = async (contactCode: string) => {
  const query = {
    query: gql`{
      customers(first: 1, filter: { code: "${escapeGraphQLString(contactCode)}" }) {
        edges {
          node {
            code
            description
            dbId
            companyDbId
            address {
              streetAddress
              streetNumber
              zipCode
              place
            }
            email
            modifiedAt
          }
        }
      }
    }`,
  }

  const result = await makeXledgerRequest(query)

  if (result.data?.errors) {
    logger.error({ error: result.data.errors[0] }, 'Error querying Xledger')
  }

  return result.data?.customers?.edges?.[0]?.node ?? null
}

const escapeGraphQLString = (value: string): string =>
  value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

export interface XledgerCustomerData {
  contactCode: string
  fullName: string
  address: {
    street: string
    postalCode: string
    city: string
  }
  emailAddress?: string
}

export const addCustomer = async (contact: XledgerCustomerData) => {
  // Each customer in Xledger must be connected to a company, so we need to create that first
  const companyQuery = {
    query: gql`
      mutation AddCompany {
        addCompanies(
          inputs: [
            {
              node: {
                description: ${JSON.stringify(contact.fullName)}
              }
            }
          ]
        ) {
          edges {
            node {
              dbId
            }
          }
        }
      }
    `,
  }

  const companyResult = await makeXledgerRequest(companyQuery)
  const companyDbId = companyResult.data.addCompanies.edges[0].node.dbId

  const customerQuery = {
    query: gql`
      mutation AddCustomer {
        addCustomers(inputs: [
          {
            node: {
              company: {
                dbId: ${companyDbId}
              },
              code: "${escapeGraphQLString(contact.contactCode)}",
              description: "${escapeGraphQLString(contact.fullName)}",
              streetAddress: "${escapeGraphQLString(contact.address?.street || '')}",
              zipCode: "${escapeGraphQLString(contact.address?.postalCode || '')}",
              place: "${escapeGraphQLString(contact.address?.city || '')}"
            }
          }
        ]) {
          edges {
            node {
              dbId
            }
          }
        }
      }
    `,
  }

  const customerResult = await makeXledgerRequest(customerQuery)

  return customerResult.data.addCustomers.edges[0].node.dbId
}

const customerHasChanged = (xledgerCustomer: any, dbCustomer: any) => {
  if (
    xledgerCustomer.description != dbCustomer.FullName ||
    xledgerCustomer.email != dbCustomer.Email ||
    xledgerCustomer.address.streetAddress != dbCustomer.Street ||
    xledgerCustomer.address.zipCode != dbCustomer.PostalCode ||
    xledgerCustomer.address.place != dbCustomer.City
  ) {
    return true
  } else {
    return false
  }
}

export const updateCustomer = async (
  existingCustomer: any,
  customerPayload: XledgerCustomerData
) => {
  if (customerHasChanged(existingCustomer, customerPayload)) {
    const query = {
      query: gql`
        mutation UpdateCustomer {
          updateCustomers(inputs: [
            {
              node: {
                dbId: "${existingCustomer.dbId}",
                description: "${escapeGraphQLString(customerPayload.fullName)}",
                streetAddress: "${escapeGraphQLString(customerPayload.address?.street || '')}",
                zipCode: "${escapeGraphQLString(customerPayload.address?.postalCode || '')}",
                place: "${escapeGraphQLString(customerPayload.address?.city || '')}",
                email: "${escapeGraphQLString(customerPayload.emailAddress || '')}"
              }
            }
          ]) {
            edges {
              node {
                dbId
              }
            }
          }
        }
      `,
    }

    const customerResult = await makeXledgerRequest(query)

    return customerResult.data.updateCustomers.edges[0].node.dbId
  } else {
    logger.info(
      {},
      `Customer ${customerPayload.contactCode} not changed, skipping`
    )
  }
}

// A customer's Xledger dbId never changes once created, so successful
// lookups are cached to save API credits. Misses are not cached since the
// customer may be created later. Bounded; the oldest entry is evicted first.
// Entries expire after 24 hours so a customer removed and recreated in
// Xledger is picked up.
const CUSTOMER_DB_ID_CACHE_MAX_SIZE = 10_000
const CUSTOMER_DB_ID_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const customerDbIdCache = new Map<string, { dbId: string; expiresAt: number }>()

// Test-only reset of the customer dbId cache.
export const clearXledgerCustomerDbIdCache = () => customerDbIdCache.clear()

const getCustomerDbId = async (contactCode: string): Promise<string | null> => {
  const cached = customerDbIdCache.get(contactCode)
  if (cached && cached.expiresAt > Date.now()) return cached.dbId
  // Deleted so a fresh entry goes to the end of the eviction order.
  if (cached) customerDbIdCache.delete(contactCode)

  const query = {
    query: gql`{
      customers (first: 1, filter: { code: "${escapeGraphQLString(contactCode)}" }) {
        edges {
          node {
            code
            description
            dbId
          }
        }
      }
      ${rateLimitSelection}
    }`,
  }

  const result = await makeXledgerRequest(query)
  logXledgerQueryCost('getCustomerDbId', result)

  const dbId = result.data?.customers?.edges?.[0]?.node?.dbId ?? null
  if (dbId !== null) {
    if (customerDbIdCache.size >= CUSTOMER_DB_ID_CACHE_MAX_SIZE) {
      // Maps iterate in insertion order, so the first key is the oldest.
      const oldest = customerDbIdCache.keys().next().value
      if (oldest !== undefined) customerDbIdCache.delete(oldest)
    }
    customerDbIdCache.set(contactCode, {
      dbId,
      expiresAt: Date.now() + CUSTOMER_DB_ID_CACHE_TTL_MS,
    })
  }
  return dbId
}

export const getCustomers = async (
  contactCodes: string[],
  after?: string
): Promise<XledgerCustomer[]> => {
  const query = {
    query: gql`
      query ($first: Int!, $filter: Customer_Filter, $after: String) {
        customers(first: $first, filter: $filter, after: $after) {
          edges {
            cursor
            node {
              code
              description
              phone
              address {
                streetAddress
                zipCode
                place
              }
              company {
                companyNumber
              }
            }
          }
          pageInfo {
            hasNextPage
          }
        }
      }
    `,
    variables: {
      first: 100,
      filter: {
        code_in: contactCodes,
      },
      after: after,
    },
  }

  const result = await makeXledgerRequest(query)

  if (!result.data && result.data.errors) {
    logger.error({ error: result.data.errors[0] }, 'Error querying Xledger')
  }

  const customers = result.data.customers.edges.map((e: any) =>
    transformToCustomer(e.node)
  )

  if (result.data.customers.pageInfo.hasNextPage) {
    const lastEdge = result.data.customers.edges.at(-1)
    const nextCustomers = await getCustomers(contactCodes, lastEdge.cursor)
    customers.push(...nextCustomers)
  }

  return customers
}

const CUSTOMER_CODE_CHUNK_SIZE = 100

export const getExistingCustomerCodes = async (
  contactCodes: string[]
): Promise<string[]> => {
  const query = gql`
    query ($first: Int!, $filter: Customer_Filter, $after: String) {
      customers(first: $first, filter: $filter, after: $after) {
        edges {
          cursor
          node {
            code
          }
        }
        pageInfo {
          hasNextPage
        }
      }
    }
  `
  const existing: string[] = []

  for (let i = 0; i < contactCodes.length; i += CUSTOMER_CODE_CHUNK_SIZE) {
    const chunk = contactCodes.slice(i, i + CUSTOMER_CODE_CHUNK_SIZE)
    let after: string | undefined

    for (;;) {
      const result = await makeXledgerRequest({
        query,
        variables: {
          first: CUSTOMER_CODE_CHUNK_SIZE,
          filter: { code_in: chunk },
          after,
        },
      })

      const {
        edges,
        pageInfo,
      }: {
        edges: { cursor: string; node: { code: string } }[]
        pageInfo: { hasNextPage: boolean }
      } = result.data.customers
      existing.push(...edges.map((edge) => String(edge.node.code).trim()))

      if (!pageInfo.hasNextPage || edges.length === 0) break
      after = edges[edges.length - 1].cursor
    }
  }

  return existing
}

export const getProjects = async (
  after?: string
): Promise<XledgerProject[]> => {
  const query = {
    query: gql`
      query ($first: Int, $after: String) {
        projects(first: $first, after: $after) {
          edges {
            cursor
            node {
              code
              description
            }
          }
          pageInfo {
            hasNextPage
          }
        }
      }
    `,
    variables: {
      first: 100,
      after: after,
    },
  }

  const result = await makeXledgerRequest(query)

  if (!result.data && result.data.errors) {
    logger.error({ error: result.data.errors[0] }, 'Error querying Xledger')
  }

  const projects = result.data.projects.edges.map((e: any) =>
    transformToProject(e.node)
  )

  if (result.data.projects.pageInfo.hasNextPage) {
    const lastEdge = result.data.projects.edges.at(-1)
    const nextProjects = await getProjects(lastEdge.cursor)
    projects.push(...nextProjects)
  }

  return projects
}

export const getContacts = async (
  after?: string
): Promise<XledgerContact[]> => {
  const query = {
    query: gql`
      query ($first: Int, $after: String) {
        contacts(first: $first, after: $after) {
          edges {
            cursor
            node {
              dbId
              name
              firstName
              lastName
              phone
              email
            }
          }
          pageInfo {
            hasNextPage
          }
        }
      }
    `,
    variables: {
      first: 100,
      after: after,
    },
  }

  const result = await makeXledgerRequest(query)

  if (!result.data && result.data.errors) {
    logger.error({ error: result.data.errors[0] }, 'Error querying Xledger')
  }

  const contacts = result.data.contacts.edges.map((e: any) =>
    transformToContact(e.node)
  )

  if (result.data.contacts.pageInfo.hasNextPage) {
    const lastEdge = result.data.contacts.edges.at(-1)
    const nextContacts = await getContacts(lastEdge.cursor)
    contacts.push(...nextContacts)
  }

  return contacts
}

const invoiceNodeFragment = `
  invoiceNumber
  invoiceRemaining
  invoiceAmount
  dueDate
  amount
  invoiceDate
  text
  matchId
  headerTransactionSourceDbId
  paymentReference
  subledger {
    code
    description
  }
  period {
    fromDate
    toDate
  }
  account {
    code
  }
  slTransactionType {
    name
  }
  invoiceFile {
    url
  }
  glDimension {
    glObject1 {
      code
    }
  }
`

/*
 * The invoice fields transformToInvoice reads, for the per-page lookups behind
 * a contact's invoice list (getInvoicesByContactCode and
 * getInvoicesByInvoiceNumbers). Xledger charges API credits per field and
 * sub-selection requested, so this leaves out invoiceAmount, matchId,
 * subledger.description and slTransactionType, which transformToInvoice never
 * reads, and glDimension. Without glDimension these invoices have no
 * costCentre: no caller of the invoice list reads it (checked in this repo and
 * in Mina sidor). The bosociala report reads costCentre, but it gets its
 * invoices from getInvoices, which keeps the full fragment.
 *
 * A field that transformToInvoice (or anything else on these two paths) starts
 * reading must be added here as well as to invoiceNodeFragment, or these
 * lookups silently return invoices without it.
 */
const invoiceListNodeFragment = `
  invoiceNumber
  invoiceRemaining
  dueDate
  amount
  invoiceDate
  text
  headerTransactionSourceDbId
  paymentReference
  subledger {
    code
  }
  period {
    fromDate
    toDate
  }
  account {
    code
  }
  invoiceFile {
    url
  }
`

export async function getInvoicePaymentEvents(
  invoiceMatchId: string
): Promise<InvoicePaymentEvent[]> {
  const query = {
    query: gql`{
      arTransactions(first: 25, filter: { matchId: ${invoiceMatchId} }) {
        edges {
          node {
            matchId
            invoiceNumber
            amount
            text
            paymentDate
            slTransactionType {
              name
            }
            transactionHeader {
              postedDate
              transactionSource {
                code
              }
            }
          }
        }
      }
     }`,
  }

  const result = await makeXledgerRequest(query)
  if (!result.data?.arTransactions?.edges) {
    return []
  }

  const filtered = result.data.arTransactions.edges.filter(
    (edge: any) =>
      (edge.node.transactionHeader.transactionSource.code !== 'AR' &&
        edge.node.transactionHeader.transactionSource.code !== 'OS') ||
      (edge.node.transactionHeader.transactionSource.code === 'AR' &&
        edge.node.slTransactionType?.name === 'CREDIT_MEMO')
  )

  return filtered
    .map((edge: any) => mapToInvoicePaymentEvent(edge.node))
    .sort(
      (a: InvoicePaymentEvent, b: InvoicePaymentEvent) =>
        new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime()
    )
}

export async function getAllInvoicePaymentEvents(
  invoiceMatchIds: number[],
  after?: string
): Promise<InvoicePaymentEvent[]> {
  const query = {
    query: gql`
      query ($after: String, $matchIds: [Int!]) {
        arTransactions(
          first: 1000
          after: $after
          filter: { matchId_in: $matchIds }
        ) {
          edges {
            cursor
            node {
              matchId
              invoiceNumber
              amount
              text
              paymentDate
              slTransactionType {
                name
              }
              transactionHeader {
                postedDate
                transactionSource {
                  code
                }
              }
            }
          }
          pageInfo {
            hasNextPage
          }
        }
      }
    `,
    variables: {
      matchIds: invoiceMatchIds,
      after: after ?? null,
    },
  }

  const result = await makeXledgerRequest(query)

  if (!result.data?.arTransactions) {
    return []
  }
  const filtered = result.data.arTransactions.edges.filter(
    (edge: any) =>
      (edge.node.transactionHeader.transactionSource.code !== 'AR' &&
        edge.node.transactionHeader.transactionSource.code !== 'OS') ||
      (edge.node.transactionHeader.transactionSource.code === 'AR' &&
        edge.node.slTransactionType?.name === 'CREDIT_MEMO')
  )

  const events = filtered.map((e: any) => mapToInvoicePaymentEvent(e.node))

  if (result.data.arTransactions.pageInfo.hasNextPage) {
    const lastEdge = result.data.arTransactions.edges.at(-1)
    const nextEvents = await getAllInvoicePaymentEvents(
      invoiceMatchIds,
      lastEdge.cursor
    )
    events.push(...nextEvents)
  }

  return events
}

// headerTransactionSourceDbId values for payment types (used in GraphQL filter):
// OCR = 5205, BAA = 49334581, BA = 611

export async function getLatestPaymentCursor(): Promise<string | null> {
  const query = {
    query: gql`
      query {
        arTransactions(
          last: 1
          filter: { headerTransactionSourceDbId_in: [5205, 49334581, 611] }
        ) {
          edges {
            cursor
          }
        }
      }
    `,
  }

  const result = await makeXledgerRequest(query)
  const edges = result.data?.arTransactions?.edges
  return edges?.length > 0 ? edges[0].cursor : null
}

export interface PaymentsSinceResult {
  events: PaymentSyncEvent[]
  lastCursor: string | null
}

export async function getPaymentsSince(
  afterCursor: string
): Promise<PaymentsSinceResult> {
  return fetchPaymentsPage({ after: afterCursor })
}

async function fetchPaymentsPage(params: {
  after: string
}): Promise<PaymentsSinceResult> {
  const query = {
    query: gql`
      query ($after: String) {
        arTransactions(
          first: 1000
          after: $after
          filter: { headerTransactionSourceDbId_in: [5205, 49334581, 611] }
        ) {
          edges {
            cursor
            node {
              matchId
              invoiceNumber
              extIdentifier
              amount
              text
              paymentDate
              lastPaymentDate
              invoiceAmount
              invoiceRemaining
              transactionHeader {
                transactionNumber
                postedDate
                transactionSource {
                  dbId
                  code
                  description
                }
              }
            }
          }
          pageInfo {
            hasNextPage
          }
        }
      }
    `,
    variables: { after: params.after },
  }

  const result = await makeXledgerRequest(query)

  logger.info(
    {
      after: params.after,
      hasData: !!result.data?.arTransactions,
      edgesCount: result.data?.arTransactions?.edges?.length ?? 0,
      hasNextPage: result.data?.arTransactions?.pageInfo?.hasNextPage,
    },
    'xledger-adapter.fetchPaymentsPage: response'
  )

  if (!result.data?.arTransactions?.edges) {
    return { events: [], lastCursor: null }
  }

  const edges = result.data.arTransactions.edges
  const lastCursor: string | null =
    edges.length > 0 ? edges.at(-1).cursor : null

  const events = edges
    .map((e: any) => mapToPaymentSyncEvent(e.node, e.cursor))
    .filter((e: PaymentSyncEvent | null): e is PaymentSyncEvent => e !== null)

  if (result.data.arTransactions.pageInfo.hasNextPage && lastCursor) {
    const next = await fetchPaymentsPage({ after: lastCursor })
    return { events: [...events, ...next.events], lastCursor: next.lastCursor }
  }

  return { events, lastCursor }
}

function mapToInvoicePaymentEvent(event: any): InvoicePaymentEvent {
  return {
    type: event.transactionHeader.transactionSource.code,
    invoiceId: event.invoiceNumber,
    matchId: event.matchId,
    amount: parseFloat(event.amount),
    paymentDate: event.transactionHeader.postedDate
      ? new Date(event.transactionHeader.postedDate)
      : new Date(event.paymentDate),
    text: event.text,
    transactionSourceCode: event.transactionHeader.transactionSource.code,
    slTransactionType: event.slTransactionType?.name ?? null,
  }
}

// Resolves the invoice ID for payment sync based on source type per Magnus at View:
// - OCR: original invoice is in extIdentifier
// - BAA: original invoice is in invoiceNumber (extIdentifier also works)
// - BA: may lack invoice reference — returns null so the event can be skipped
function resolvePaymentSyncInvoiceId(event: any): string | null {
  const code: string = event.transactionHeader.transactionSource.code
  if (code === 'OCR') return event.extIdentifier ?? null
  if (code === 'BAA') return event.invoiceNumber ?? event.extIdentifier ?? null
  return event.invoiceNumber ?? event.extIdentifier ?? null
}

function mapToPaymentSyncEvent(
  event: any,
  cursor: string
): PaymentSyncEvent | null {
  const invoiceId = resolvePaymentSyncInvoiceId(event)
  if (!invoiceId) {
    logger.info(
      {
        matchId: event.matchId,
        code: event.transactionHeader.transactionSource.code,
      },
      'xledger-adapter: skipping payment with no resolvable invoice reference'
    )
    return null
  }

  return {
    slTransactionType: event.slTransactionType?.name ?? null,
    type: event.transactionHeader.transactionSource.code,
    invoiceId,
    matchId: event.matchId,
    amount: parseFloat(event.amount),
    paymentDate: event.transactionHeader.postedDate
      ? new Date(event.transactionHeader.postedDate)
      : new Date(event.paymentDate),
    text: event.text,
    transactionSourceCode: event.transactionHeader.transactionSource.code,
    cursor,
  }
}

export const getInvoicesByContactCode = async (
  contactCode: string,
  filters?: { from?: Date }
): Promise<ParsedXledgerInvoice[] | null> => {
  const xledgerId = await getCustomerDbId(contactCode)

  if (!xledgerId) {
    logger.error(
      { contactCode },
      'Could not find customer with contact code in Xledger'
    )
    return null
  }

  const fromDateFilter = filters?.from
    ? `, invoiceDate_gte: "${dateToXledgerDateString(filters.from)}"`
    : ''

  const query = {
    query: `{
      arTransactions(
        first: 100,
        filter: {
          subledgerDbId: ${xledgerId},
          headerTransactionSourceDbId_in: [600, 797, 3536]${fromDateFilter}
        }
      )
      {
        edges {
          node {
            ${invoiceListNodeFragment}
          }
        }
      }
      ${rateLimitSelection}
    }`,
  }

  const result = await makeXledgerRequest(query)
  logXledgerQueryCost('getInvoicesByContactCode', result)

  return result.data?.arTransactions?.edges?.map(transformToInvoice) ?? []
}

// Smallest page an invoice-number lookup asks for. A truncated result fills its
// page, so one with fewer rows than this cannot have been truncated.
export const INVOICE_NUMBER_LOOKUP_MIN_PAGE_SIZE = 10

/*
 * Fetches invoices by invoice number, regardless of which customer they are
 * billed to. Used to enrich invoices that were found via a shared lease in
 * Xpand (MIM-1160) — those belong to another paying contact, so the
 * contact-scoped lookup above cannot reach them. The headerTransactionSourceDbId
 * filter is required: without it the same invoice number also matches payment
 * and credit transaction rows.
 */
export const getInvoicesByInvoiceNumbers = async (
  invoiceNumbers: string[]
): Promise<ParsedXledgerInvoice[]> => {
  const CHUNK_SIZE = 50
  // One invoice number can match several transaction rows (e.g. a regular row
  // plus a loss row on account 1529), so the page size must be above the
  // number of invoice numbers — Xledger truncates at `first` without reporting
  // it. Three rows per number covers the usual regular row plus a loss row, and
  // the budget is shared by the whole chunk. If the source filter grows to
  // match more rows per invoice, check this again; the warning below logs a
  // lookup that fills the page. Keep `first` small and sized per chunk:
  // Xledger charges API credits by the number of rows requested, not returned,
  // and most lookups are for a few numbers. The floor of 10 keeps a small
  // margin for a single number with extra rows.
  const ROWS_PER_INVOICE_NUMBER = 3
  const invoices: ParsedXledgerInvoice[] = []

  for (let i = 0; i < invoiceNumbers.length; i += CHUNK_SIZE) {
    const chunk = invoiceNumbers.slice(i, i + CHUNK_SIZE)
    const pageSize = Math.max(
      chunk.length * ROWS_PER_INVOICE_NUMBER,
      INVOICE_NUMBER_LOOKUP_MIN_PAGE_SIZE
    )

    // Invoice numbers are passed as GraphQL variables, never interpolated
    // into the query document.
    const query = {
      query: gql`
        query($filter: ARTransaction_Filter, $first: Int) {
          arTransactions(first: $first, filter: $filter) {
            edges {
              node {
                ${invoiceListNodeFragment}
              }
            }
          }
          ${rateLimitSelection}
        }
      `,
      variables: {
        first: pageSize,
        filter: {
          invoiceNumber_in: chunk,
          headerTransactionSourceDbId_in: [
            TransactionSourceDbId.SO,
            TransactionSourceDbId.AR,
            TransactionSourceDbId.OS,
          ],
        },
      },
    }

    try {
      const result = await makeXledgerRequest(query)
      logXledgerQueryCost('getInvoicesByInvoiceNumbers', result)
      const edges = result.data?.arTransactions?.edges ?? []

      if (edges.length >= pageSize) {
        logger.warn(
          { invoiceNumbers: chunk.length, returnedRows: edges.length },
          'Xledger invoice-number lookup hit the page size, results may be truncated'
        )
      }

      invoices.push(...edges.map(transformToInvoice))
    } catch (err: unknown) {
      logger.error(
        { err, invoiceNumbers: chunk.length },
        'adapter.getInvoicesByInvoiceNumbers'
      )
      throw err
    }
  }

  return invoices
}

export const getInvoices = async (from?: Date, to?: Date) => {
  const query = {
    query: gql`
      query($from: String, $to: String) {
        arTransactions(
          first: 10000,
          filter: {
            invoiceDate_gte: $from
            invoiceDate_lt: $to
            headerTransactionSourceDbId_in: [600, 797, 3536]
          }
        ) {
          edges {
            node {
              ${invoiceNodeFragment}
            }
          }
        }
      }
    `,
    variables: {
      from: from ? dateToGraphQlDateString(from) : null,
      to: to ? dateToGraphQlDateString(to) : null,
    },
  }

  const result = await makeXledgerRequest(query)
  return (
    result.data?.arTransactions?.edges.map(
      (e: any) => transformToInvoice(e).invoice
    ) ?? []
  )
}

export const getAllInvoicesWithMatchIds = async ({
  from,
  to,
  after,
  remainingAmountGreaterThan,
  pageSize,
}: {
  from?: Date
  to?: Date
  after?: string
  remainingAmountGreaterThan?: number
  pageSize?: number
}): Promise<{
  content: Invoice[]
  pageInfo: { hasNextPage: boolean; endCursor?: string }
}> => {
  const query = {
    query: gql`
      query($after: String, $filter: ARTransaction_Filter, $first: Int) {
        arTransactions(
          first: $first
          after: $after
          filter: $filter
        ) {
          edges {
            node {
              ${invoiceNodeFragment}
              matchId
            }
            cursor
          }
          pageInfo {
            hasNextPage
          }
        }
      }
    `,
    variables: {
      after: after ?? null,
      first: pageSize ?? 100,
      filter: {
        invoiceDate_gte: from ? dateToGraphQlDateString(from) : undefined,
        invoiceDate_lte: to ? dateToGraphQlDateString(to) : undefined,
        headerTransactionSourceDbId_in: [
          TransactionSourceDbId.AR,
          TransactionSourceDbId.OS,
        ],
        invoiceRemaining_gt: remainingAmountGreaterThan,
      },
    },
  }
  const result = await makeXledgerRequest(query)

  if (!result.data?.arTransactions) {
    return { content: [], pageInfo: { hasNextPage: false } }
  }

  const invoicesWithMatchIds: Invoice[] = result.data.arTransactions.edges.map(
    (e: any): Invoice => {
      const { invoice } = transformToInvoice(e)
      return {
        ...invoice,
        matchId: e.node.matchId,
      }
    }
  )

  const lastEdge = result.data.arTransactions.edges.at(-1)
  const endCursor = lastEdge?.cursor
  const pageInfo = {
    hasNextPage: result.data.arTransactions.pageInfo.hasNextPage,
    endCursor,
  }

  return { content: invoicesWithMatchIds, pageInfo }
}

export async function getInvoiceByInvoiceNumber(
  invoiceNumber: string
): Promise<ParsedXledgerInvoice | null> {
  const q = {
    query: gql`
      query ($invoiceNumber: String!) {
        arTransactions(
          first: 1
          filter: {
            invoiceNumber: $invoiceNumber
            headerTransactionSourceDbId_in: [600, 797, 3536]
          }
        ) {
          edges {
            node {
              ${invoiceNodeFragment}
            }
          }
        }
      }
    `,
    variables: { invoiceNumber },
  }

  try {
    const result = await makeXledgerRequest(q)

    if (!result.data.arTransactions?.edges) {
      return null
    }

    const [parsed] =
      result.data?.arTransactions.edges.map(transformToInvoice) ?? []
    return parsed ?? null
  } catch (err) {
    logger.error(err, 'Error getting invoice from Xledger')
    throw err
  }
}

/*
 * Downloads the PDF Xledger keeps for an invoice (e.g. a miscellaneous
 * invoice). invoiceFile.url is a link Xledger hands out that opens without an
 * Xledger login, so no auth header is sent with it.
 */
export async function getInvoiceFile(
  invoiceNumber: string
): Promise<
  AdapterResult<Buffer, 'invoice-not-found' | 'file-not-found' | 'unknown'>
> {
  let parsed: ParsedXledgerInvoice | null
  try {
    parsed = await getInvoiceByInvoiceNumber(invoiceNumber)
  } catch {
    // getInvoiceByInvoiceNumber has already logged the failure.
    return { ok: false, err: 'unknown' }
  }
  if (!parsed) return { ok: false, err: 'invoice-not-found' }

  const fileUrl = parsed.invoice.invoiceFileUrl
  if (!fileUrl) return { ok: false, err: 'file-not-found' }

  try {
    const response = await axios.get(fileUrl, {
      responseType: 'arraybuffer',
      timeout: xledgerRequestPolicy.timeoutMs,
      validateStatus: () => true,
    })

    if (response.status === 404) return { ok: false, err: 'file-not-found' }
    if (response.status !== 200) {
      logger.error(
        { invoiceNumber, status: response.status },
        'xledger-adapter.getInvoiceFile'
      )
      return { ok: false, err: 'unknown' }
    }

    return { ok: true, data: Buffer.from(response.data) }
  } catch (err: unknown) {
    logger.error({ err, invoiceNumber }, 'xledger-adapter.getInvoiceFile')
    return { ok: false, err: 'unknown' }
  }
}

export async function getInvoiceMatchId(invoiceNumber: string) {
  const q = {
    query: gql`
      query ($invoiceNumber: String!) {
        arTransactions(
          first: 1
          filter: {
            invoiceNumber: $invoiceNumber
            headerTransactionSourceDbId_in: [600, 797, 3536]
          }
        ) {
          edges {
            node {
              matchId
            }
          }
        }
      }
    `,
    variables: { invoiceNumber },
  }

  try {
    const result = await makeXledgerRequest(q)

    if (!result.data?.arTransactions?.edges) {
      return null
    }

    const matchId = result.data.arTransactions.edges[0]?.node.matchId
    // If matchId is 0, invoice has not been paired correctly with events in xledger.
    // Return null in this scenario.
    if (matchId == null || matchId === 0) {
      return null
    } else {
      return matchId
    }
  } catch (err) {
    logger.error(err, 'Error getting invoice match id from Xledger')
    throw err
  }
}

export const getMiscellaneousInvoices = async ({
  from,
  to,
  after,
  pageSize = 100,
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
> => {
  try {
    const query = {
      query: gql`
        query (
          $after: String
          $first: Int
          $filter: SalesOrder_Filter
          $orderDirection: OrderDirection = DESC
        ) {
          salesOrders(
            first: $first
            after: $after
            filter: $filter
            orderBy: { field: CREATED_AT, direction: $orderDirection }
          ) {
            edges {
              cursor
              node {
                invoiceDate
                invoiceNumber
                ourRef {
                  name
                }
                subledger {
                  code
                }
                invoiceAmount
                headerInfo
                invoiceFile {
                  url
                }
                invoiceBaseItems(first: 100) {
                  edges {
                    node {
                      text
                      amount
                      quantity
                      unitPrice
                      glObject1 {
                        code
                      }
                    }
                  }
                }
              }
            }
            pageInfo {
              hasNextPage
            }
          }
        }
      `,
      variables: {
        after: after ?? null,
        first: pageSize,
        filter: {
          invoiceDate_gte: from ? dateToGraphQlDateString(from) : undefined,
          invoiceDate_lte: to ? dateToGraphQlDateString(to) : undefined,
        },
      },
    }

    const result = await makeXledgerRequest(query)

    if (!result.data?.salesOrders?.edges) {
      return { ok: false, err: 'unknown' }
    }

    const content = result.data.salesOrders.edges.map((e: any) =>
      transformToMiscellaneousInvoice(e.node)
    )
    const lastEdge = result.data.salesOrders.edges.at(-1)
    const pageInfo = {
      hasNextPage: result.data.salesOrders.pageInfo.hasNextPage,
      endCursor: lastEdge?.cursor,
    }

    return { ok: true, data: { content, pageInfo } }
  } catch (err) {
    logger.error(err, 'Error getting sales orders from Xledger')
    return { ok: false, err: 'unknown' }
  }
}

const transformToMiscellaneousInvoice = (node: any): MiscellaneousInvoice => {
  return {
    invoiceId: node.invoiceNumber,
    amount: node.invoiceAmount,
    invoiceBaseItems: node.invoiceBaseItems?.edges?.map((e: any) =>
      transformToMiscellaneousInvoiceBaseItem(e.node)
    ),
    invoiceDate: new Date(node.invoiceDate),
    reference: node.subledger.code,
    ourReference: node.ourRef?.name,
    description: node.headerInfo,
    invoiceFileUrl: node.invoiceFile?.url,
  }
}

const transformToMiscellaneousInvoiceBaseItem = (
  node: any
): MiscellaneousInvoiceBaseItem => {
  return {
    text: node.text,
    amount: node.amount,
    quantity: node.quantity,
    unitPrice: node.unitPrice,
    costCentre: node.glObject1?.code ?? null,
  }
}
export const createCustomerLedgerRow = (
  invoiceDataRows: InvoiceDataRow[],
  batchId: string,
  chunkNumber: number,
  counterPartCode: string
): InvoiceDataRow => {
  let customerInvoiceAmount = 0

  invoiceDataRows.forEach((row) => {
    customerInvoiceAmount += row.TotalAmount as number
  })

  customerInvoiceAmount = +customerInvoiceAmount.toFixed(2)

  return {
    voucherType: 'AR',
    voucherNo:
      '2' +
      batchId.toString().padStart(5, '0') +
      chunkNumber.toString().padStart(3, '0'),
    voucherDate: invoiceDataRows[0].InvoiceDate as string,
    account: invoiceDataRows[0].LedgerAccount,
    posting1: '',
    posting2: '',
    posting3: '',
    posting4: '',
    posting5: counterPartCode,
    periodStart: '',
    noOfPeriods: '',
    subledgerNo: invoiceDataRows[0].ContactCode as string,
    invoiceDate: invoiceDataRows[0].InvoiceDate as string,
    invoiceNo: invoiceDataRows[0].InvoiceNumber,
    ocr: invoiceDataRows[0].OCR,
    dueDate: invoiceDataRows[0].InvoiceDueDate as string,
    text: '',
    taxRule: '',
    amount: customerInvoiceAmount,
    ledgerAccount: invoiceDataRows[0].LedgerAccount,
    totalAccount: invoiceDataRows[0].TotalAccount,
  }
}

export const transformContact = (contact: InvoiceDataRow): InvoiceDataRow => {
  return {
    code: contact.ContactCode,
    description: contact.FullName,
    companyNo: contact.NationalRegistrationNumber,
    email: contact.EmailAddress,
    streetAddress: contact.Street,
    zipCode: contact.PostalCode,
    city: contact.City,
    invoiceDeliveryMethod: contact.InvoiceDeliveryMethod,
    counterPart: contact.CounterPart ?? '',
    group: contact.CustomerGroup,
  }
}

const getTaxRuleFromPercentage = (vatPercentage: number, account: string) => {
  // Income accounts with voluntary VAT liability (frivillig skattskyldighet)
  // for premises. 3098 is the fixed rent reduction (article AVDFASTLM).
  const accounts208 = ['3012', '3014', '3016', '3098']

  switch (vatPercentage) {
    case 0.25:
      return accounts208.includes(account) ? '208N' : '2N'
    case 0.12:
      return '21N'
    case 0.06:
      return '22N'
    default:
      return ''
  }
}

export const setInvoiceRowsTaxRule = (invoice: InvoiceWithAccounting) => {
  invoice.invoiceRows.forEach((row) => {
    if (row.vat && row.vat !== 0) {
      row.taxRule = getTaxRuleFromPercentage(row.vat, row.account ?? '')
    }
  })
}

export const getPeriodInformationFromDateStrings = (
  invoiceDate: string | null,
  fromDate: string,
  toDate: string
): { periodStart: string; periods: string } => {
  if (!invoiceDate) {
    invoiceDate = fromDate
  }

  // Months since year 0 for a "YYYY-MM-DD" string, so differences stay
  // correct across New Year.
  const monthIndex = (date: string) =>
    parseInt(date.substring(0, 4)) * 12 + parseInt(date.substring(5, 7))

  const toStart = monthIndex(fromDate) - monthIndex(invoiceDate)
  const invoiceInterval = monthIndex(toDate) - monthIndex(fromDate)

  const periodInformation = {
    periodStart: toStart == 0 ? '' : toStart.toString(),
    periods:
      invoiceInterval == 0 && toStart == 0
        ? ''
        : (invoiceInterval + 1).toString(),
  }

  return periodInformation
}

export const uploadFile = async (filename: string, csvFile: string) => {
  const sftpConfig: SftpClient.ConnectOptions = {
    host: config.xledger.sftp.host,
    username: config.xledger.sftp.username,
    password: config.xledger.sftp.password,
    port: config.xledger.sftp.port,
  }

  if (config.xledger.sftp.useSshDss) {
    sftpConfig.algorithms = {
      serverHostKey: ['ssh-dss'],
    }
  }

  let remoteDir = ''

  if (filename.endsWith('.gl.csv')) {
    remoteDir = config.xledger.sftp.glDirectory ?? ''
  } else if (filename.endsWith('.ar.csv')) {
    remoteDir = config.xledger.sftp.arDirectory ?? ''
  } else {
    logger.error(
      { filename },
      'Unknown file type, accepted types are .gl.csv and .ar.csv'
    )
    throw new Error('Unknown file type, accepted types are .gl.csv and .ar.csv')
  }

  const stream = new Readable()
  stream.push(csvFile)
  stream.push(null)

  const sftp = new SftpClient()
  try {
    await sftp.connect(sftpConfig)
    await sftp.put(stream, remoteDir + '/' + filename)
  } catch (err) {
    logger.error({ err }, 'SFTP Error')
    throw new Error('SFTP : ' + JSON.stringify(err))
  } finally {
    await sftp.end()
  }
}

export const healthCheck = async () => {
  return {}
}

const getArTransactionDbId = async (
  invoiceNumber: string
): Promise<number | null> => {
  const q = {
    query: gql`
      query ($invoiceNumber: String!) {
        arTransactions(
          first: 1
          filter: {
            invoiceNumber: $invoiceNumber
            headerTransactionSourceDbId_in: [600, 797, 3536]
          }
        ) {
          edges {
            node {
              dbId
            }
          }
        }
      }
    `,
    variables: { invoiceNumber },
  }

  const result = await makeXledgerRequest(q)
  return result.data?.arTransactions?.edges?.[0]?.node?.dbId ?? null
}

// Strips any existing "Anstånd till YYYY-MM-DD" segment before appending the
// new one, so the getDefermentDate() regex always matches the latest date.
const buildDeferralText = (
  existingText: string | undefined,
  dueDateString: string
): string => {
  const deferralPart = `Anstånd till ${dueDateString}`
  const stripped = existingText
    ? existingText.replace(/,?\s*Anstånd till \d{4}-\d{2}-\d{2}/g, '').trim()
    : undefined
  return stripped ? `${stripped}, ${deferralPart}` : deferralPart
}

export const updateInvoiceDeferralDate = async (
  invoiceNumber: string,
  newDueDate: Date
): Promise<void> => {
  const [dbId, parsed] = await Promise.all([
    getArTransactionDbId(invoiceNumber),
    getInvoiceByInvoiceNumber(invoiceNumber),
  ])

  if (!dbId) {
    throw new Error(
      `Could not find Xledger transaction for invoice ${invoiceNumber}`
    )
  }

  const dueDateString = dateToGraphQlDateString(newDueDate)
  const text = buildDeferralText(parsed?.invoice.description, dueDateString)

  const mutation = {
    query: gql`
      mutation ($dbId: Int!, $dueDate: DateString!, $text: String!) {
        updateArTransactions(
          inputs: {
            node: {
              dbId: $dbId
              dueDate: $dueDate
              deferredDueDate: $dueDate
              text: $text
            }
          }
        ) {
          edges {
            node {
              dbId
            }
          }
        }
      }
    `,
    variables: { dbId, dueDate: dueDateString, text },
  }

  await makeXledgerRequest(mutation)
}

// Xledger reports a missing customer (subledger) only via the human-readable
// GraphQL error message; there is no structured error code for it.
const XLEDGER_SUBLEDGER_NOT_FOUND_PATTERN = 'subledger.code: No value matching'

const isXledgerCustomerNotFoundError = (err: unknown): boolean => {
  if (
    err instanceof Error &&
    err.message.includes(XLEDGER_SUBLEDGER_NOT_FOUND_PATTERN)
  ) {
    return true
  }

  // Non-2xx responses from Xledger reject before makeXledgerRequest can join
  // the GraphQL error messages, so inspect the raw response payload too.
  if (axios.isAxiosError(err)) {
    const errors = err.response?.data?.errors
    return (
      Array.isArray(errors) &&
      errors.some(
        (e) =>
          typeof e?.message === 'string' &&
          e.message.includes(XLEDGER_SUBLEDGER_NOT_FOUND_PATTERN)
      )
    )
  }

  return false
}

export const submitMiscellaneousInvoice = async (
  invoice: MiscellaneousInvoicePayload
): Promise<
  AdapterResult<
    Array<{ node: { dbId: number } }>,
    SubmitMiscellaneousInvoiceErrorCodes
  >
> => {
  const headerInfo = `${invoice.leaseId}: ${invoice.invoiceRows.map((ir) => ir.article.name).join(', ')}`

  const nodes = invoice.invoiceRows.map(
    (ir, index) => gql`
      {
        node: {
          subledger: { code: ${JSON.stringify(invoice.contactCode)} }
          lineNumber: ${index}
          product: {
            code: ${JSON.stringify(ir.article.id)}
          }
          text: ${JSON.stringify(`${ir.article.name}${ir.text ? `: ${ir.text}` : ''}`)}
          quantity: ${ir.amount}
          unitPrice: ${ir.price}
          glObject1: {
            code: ${JSON.stringify(invoice.costCentre)}
          }
          glObject3: {
            code: ${JSON.stringify(invoice.propertyCode)}
          }
          headerInfo: ${JSON.stringify(headerInfo)}
          approved: false
          invoiceDate: ${JSON.stringify(dateToGraphQlDateString(new Date(invoice.invoiceDate)))}
          ourRef: {
            dbId: ${JSON.stringify(invoice.reference)}
          }
          ${
            invoice.projectCode
              ? `
                glObject2: {
                  code: ${JSON.stringify(invoice.projectCode)}
                }
              `
              : ''
          }
          comment: ${JSON.stringify(invoice.comment ?? '')}
          ${
            invoice.attachment
              ? `
                attachment: ${JSON.stringify(invoice.attachment.originalFilename)}
                `
              : ''
          }
        }
      }
    `
  )

  const mutation = gql`
    mutation {
      addInvoiceBaseItems(
        inputs: [
          ${nodes}
        ]
      ) {
        edges {
          node {
            dbId
          }
        }
      }
    }
  `

  try {
    const result = await makeXledgerRequest(
      { query: mutation },
      invoice.attachment
    )

    return { ok: true, data: result.data.addInvoiceBaseItems.edges }
  } catch (err) {
    // Expected when the contact has never been registered as a customer in
    // Xledger — e.g. tenants whose only contract is upcoming. Handled with a
    // 404 upstream, so warn instead of error (makeXledgerRequest has already
    // logged the full failure once).
    if (isXledgerCustomerNotFoundError(err)) {
      logger.warn(
        { contactCode: invoice.contactCode },
        'xledgerAdapter.submitMiscellaneousInvoice: customer not found in Xledger'
      )
      return {
        ok: false,
        err: SubmitMiscellaneousInvoiceErrorCodes.XledgerCustomerNotFound,
      }
    }

    logger.error({ err }, 'xledgerAdapter.submitMiscellaneousInvoice')
    return { ok: false, err: SubmitMiscellaneousInvoiceErrorCodes.Unknown }
  }
}

interface XledgerInvoiceRow {
  text?: string
  price: number
  amount: number
  article: MiscellaneousInvoiceArticle
}

interface MiscellaneousInvoicePayload {
  reference: string
  invoiceDate: Date
  contactCode: string
  tenantName: string
  leaseId: string
  costCentre: string
  propertyCode: string
  invoiceRows: XledgerInvoiceRow[]
  comment?: string
  projectCode?: string
  attachment?: any // TODO formidable file PersistentFileStorage
}
