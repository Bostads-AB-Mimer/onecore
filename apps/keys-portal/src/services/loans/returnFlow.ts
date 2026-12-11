/**
 * Return orchestration for a single loan — tenant or maintenance, full or partial.
 * The enriched loan carries everything the receipt needs (loanType, contact(s),
 * contactPerson), so there is no per-type branch beyond the Avtal auto-pick. The
 * dialog/hook fans these out across the affected loans.
 */
import { mergePdfBlobs } from '@/lib/pdf-merge'

import { keyLoanService } from '../api/keyLoanService'
import { receiptService } from '../api/receiptService'
import type {
  Card,
  CreateKeyLoanRequest,
  KeyDetails,
  KeyLoanWithDetails,
  UpdateKeyLoanRequest,
} from '../types'
import { ReceiptBlockedError } from './receiptErrors'
import { createReceiptWithPdf } from './receiptIO'
import { buildReturnReceiptBlob } from './receiptPrint'
import { pickAutoContract, resolveObjectOptions } from './receiptResolution'

/**
 * Why a return failed. Decided by the step that failed, never by the error's text, so
 * the user gets a sentence we wrote instead of raw server text.
 */
export type ReturnFailureReason =
  | 'receipt-blocked'
  | 'receipt-build'
  | 'receipt-save'
  | 'loan-close'
  | 'partial-loan-close'
  | 'not-picked-up'
  | 'nothing-to-continue'
  | 'continuation-create'
  | 'continuation-receipt-save'

export type ReturnFailure = {
  success: false
  reason: ReturnFailureReason
  message: string
}

// 'receipt-blocked' has no fixed text: it carries the ReceiptBlockedError's own message.
const FAILURE_MESSAGES: Record<
  Exclude<ReturnFailureReason, 'receipt-blocked'>,
  string
> = {
  'receipt-build': 'Kvittensen kunde inte skapas. Lånet är inte återlämnat.',
  'receipt-save': 'Kvittensen kunde inte sparas. Lånet är inte återlämnat.',
  // The update or create may or may not have reached the server, so these messages don't
  // claim either way; they ask the user to check before retrying.
  'loan-close':
    'Kvittensen sparades, men det gick inte att bekräfta att lånet stängdes. Ladda om sidan och kontrollera lånet innan du försöker igen.',
  // A partial return creates the continuation loan only after the close: if the close
  // went through, the remaining keys have no active loan.
  'partial-loan-close':
    'Kvittensen sparades, men det gick inte att bekräfta att lånet stängdes. Ladda om sidan och kontrollera lånet. Om det är stängt saknar de kvarvarande nycklarna ett aktivt lån och behöver ett nytt.',
  'not-picked-up':
    'Partiell retur kräver ett upphämtat lån (signerad kvittens). Återlämna hela lånet eller ladda upp kvittensen först.',
  'nothing-to-continue':
    'Inga nycklar eller taggar kvar att överföra till nytt lån. Använd vanlig återlämning istället.',
  'continuation-create':
    'Det gamla lånet stängdes, men det gick inte att bekräfta att ett nytt lån skapades för de kvarvarande nycklarna. Ladda om sidan och kontrollera om de har ett aktivt lån innan du skapar ett nytt.',
  'continuation-receipt-save':
    'Det gamla lånet stängdes och det nya lånet skapades, men det nya lånets kvittens kunde inte sparas. Ladda upp en kvittens på det nya lånet.',
}

/**
 * Narrows a return result to its failure. keys-portal compiles without strictNullChecks,
 * where `if (!r.success)` doesn't narrow the union, so callers use this instead.
 */
export function isReturnFailure(result: {
  success: boolean
}): result is ReturnFailure {
  return !result.success
}

function returnFailure(
  reason: Exclude<ReturnFailureReason, 'receipt-blocked'>
): ReturnFailure {
  return { success: false, reason, message: FAILURE_MESSAGES[reason] }
}

/** The steps of a return that call the server; a catch reports the one it was in. */
type ReturnStage = Extract<
  ReturnFailureReason,
  | 'receipt-build'
  | 'receipt-save'
  | 'loan-close'
  | 'partial-loan-close'
  | 'continuation-create'
  | 'continuation-receipt-save'
>

type ReturnProgress = { stage: ReturnStage }

/** Maps an error thrown during `stage` to a failure; only our own receipt text is shown. */
function failureAt(stage: ReturnStage, err: unknown): ReturnFailure {
  if (stage === 'receipt-build' && err instanceof ReceiptBlockedError) {
    return { success: false, reason: 'receipt-blocked', message: err.message }
  }
  return returnFailure(stage)
}

export type ReturnSelectionIds = {
  selectedKeyIds: Set<string>
  selectedCardIds: Set<string>
}

export type ReturnOpts = {
  availableToNextTenantFrom?: string | null
  comment?: string
}

/** Avtal block for a tenant return (auto-picked); maintenance returns carry none. */
async function autoContract(loan: KeyLoanWithDetails) {
  if (loan.loanType === 'MAINTENANCE') return {}
  return pickAutoContract(await resolveObjectOptions(loan))
}

/**
 * The shared core of every return: build the RETURN receipt, store it, then close the
 * loan. Receipt-before-close so a receipt failure (e.g. unresolved borrower) aborts the
 * return rather than leaving a closed loan without one. Returns the blob so the partial
 * flow can reuse it in the continuation loan's receipt. `partialReturn` only changes how
 * unchecked items render (missing/lost vs kvar på lån). Advances `progress.stage` before
 * each step, so the caller's catch can tell which step failed.
 */
async function closeLoanWithReturnReceipt(
  loan: KeyLoanWithDetails,
  { selectedKeyIds, selectedCardIds }: ReturnSelectionIds,
  opts: ReturnOpts,
  partialReturn: boolean,
  progress: ReturnProgress
): Promise<Blob> {
  progress.stage = 'receipt-build'
  const { blob } = await buildReturnReceiptBlob({
    loan,
    loanKeys: (loan.keysArray ?? []) as KeyDetails[],
    selectedKeyIds,
    loanCards: (loan.keyCardsArray ?? []) as Card[],
    selectedCardIds,
    comment: opts.comment,
    partialReturn,
    ...(await autoContract(loan)),
  })

  progress.stage = 'receipt-save'
  await createReceiptWithPdf(loan.id, 'RETURN', blob, 'return')
  progress.stage = 'loan-close'
  await keyLoanService.update(loan.id, {
    returnedAt: new Date().toISOString(),
    // "Available to next tenant" is tenant-only; a maintenance loan has no next tenant.
    availableToNextTenantFrom:
      loan.loanType === 'TENANT'
        ? (opts.availableToNextTenantFrom ?? null)
        : null,
  } as UpdateKeyLoanRequest)

  return blob
}

/** Full return: close the loan with a receipt; unchecked non-disposed items are missing. */
export async function returnLoan(
  loan: KeyLoanWithDetails,
  selection: ReturnSelectionIds,
  opts: ReturnOpts = {}
): Promise<{ success: true } | ReturnFailure> {
  const progress: ReturnProgress = { stage: 'receipt-build' }
  try {
    await closeLoanWithReturnReceipt(loan, selection, opts, false, progress)
    return { success: true }
  } catch (err: unknown) {
    return failureAt(progress.stage, err)
  }
}

/**
 * Partial return = the regular return (with unchecked rendered as kvar på lån) plus a
 * continuation loan for the unchecked non-disposed items, whose LOAN receipt is the
 * original loan receipt merged with this return PDF. Disposed keys never carry over.
 */
export async function partialReturnLoan(
  loan: KeyLoanWithDetails,
  selection: ReturnSelectionIds,
  opts: ReturnOpts = {}
): Promise<
  | { success: true; newLoanId: string; fellBackToReturnOnly?: boolean }
  | ReturnFailure
> {
  // Partial return only makes sense once the loan is picked up (signed receipt uploaded).
  // On a pending loan it would force-activate the continuation without a signed receipt.
  if (!loan.pickedUpAt) return returnFailure('not-picked-up')

  // Once the old loan is closed (stage past 'loan-close'), a later failure leaves the
  // unselected items orphaned; the continuation stages' messages say so.
  const progress: ReturnProgress = { stage: 'receipt-build' }
  try {
    const allKeys = (loan.keysArray ?? []) as KeyDetails[]
    const allCards = (loan.keyCardsArray ?? []) as Card[]

    // Disposed keys stay with the closed old loan; never carry to the continuation.
    const unselectedKeyIds = allKeys
      .filter((k) => !k.disposed && !selection.selectedKeyIds.has(k.id))
      .map((k) => k.id)
    const unselectedCardIds = allCards
      .filter((c) => !selection.selectedCardIds.has(c.cardId))
      .map((c) => c.cardId)

    if (unselectedKeyIds.length === 0 && unselectedCardIds.length === 0) {
      return returnFailure('nothing-to-continue')
    }

    // Regular return (partial-mode receipt) + close, reusing the shared core.
    const returnBlob = await closeLoanWithReturnReceipt(
      loan,
      selection,
      opts,
      true,
      progress
    )

    // Tacked on: continuation loan with the unselected items, already active.
    // The continuation carries the parent loan's borrower verbatim.
    progress.stage = 'continuation-create'
    const newLoan = await keyLoanService.create({
      loanType: loan.loanType,
      contact: loan.contact,
      contact2: loan.contact2,
      contactPerson: loan.contactPerson,
      notes: loan.notes,
      pickedUpAt: new Date().toISOString(),
      ...(unselectedKeyIds.length > 0 ? { keys: unselectedKeyIds } : {}),
      ...(unselectedCardIds.length > 0 ? { keyCards: unselectedCardIds } : {}),
    } as CreateKeyLoanRequest)

    // Continuation LOAN receipt = original loan receipt + this return PDF (merged),
    // or the return PDF alone when there is no original to merge.
    const { blob, fellBack } = await mergeWithOriginalLoanReceipt(
      loan.id,
      returnBlob
    )
    progress.stage = 'continuation-receipt-save'
    await createReceiptWithPdf(newLoan.id, 'LOAN', blob, 'loan')

    return {
      success: true,
      newLoanId: newLoan.id,
      fellBackToReturnOnly: fellBack || undefined,
    }
  } catch (err: unknown) {
    // The shared core reports 'loan-close'; for a partial return that failure also
    // leaves the remaining keys without a loan, so it gets its own message.
    return failureAt(
      progress.stage === 'loan-close' ? 'partial-loan-close' : progress.stage,
      err
    )
  }
}

/** Original signed LOAN receipt merged before the return PDF; falls back to the return PDF. */
async function mergeWithOriginalLoanReceipt(
  oldLoanId: string,
  returnBlob: Blob
): Promise<{ blob: Blob; fellBack: boolean }> {
  try {
    const receipts = await receiptService.getByKeyLoan(oldLoanId)
    const original = receipts.find((r) => r.receiptType === 'LOAN' && r.fileId)
    if (!original) return { blob: returnBlob, fellBack: true }

    const { url } = await receiptService.getDownloadUrl(original.id)
    const resp = await fetch(url)
    if (!resp.ok) {
      throw new Error(`Kunde inte hämta ursprunglig kvittens: ${resp.status}`)
    }
    const merged = await mergePdfBlobs([await resp.blob(), returnBlob])
    return { blob: merged, fellBack: false }
  } catch (err) {
    console.error(
      'Failed to fetch/merge original loan receipt; using return PDF only:',
      err
    )
    return { blob: returnBlob, fellBack: true }
  }
}
