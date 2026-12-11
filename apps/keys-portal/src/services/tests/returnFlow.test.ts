import { describe, it, expect, vi, beforeEach } from 'vitest'

import { mergePdfBlobs } from '@/lib/pdf-merge'

import {
  isReturnFailure,
  returnLoan,
  partialReturnLoan,
  type ReturnFailure,
} from '../loans/returnFlow'
import { ReceiptBlockedError } from '../loans/receiptErrors'
import { keyLoanService } from '../api/keyLoanService'
import { receiptService } from '../api/receiptService'
import { createReceiptWithPdf } from '../loans/receiptIO'
import { buildReturnReceiptBlob } from '../loans/receiptPrint'
import {
  resolveObjectOptions,
  pickAutoContract,
} from '../loans/receiptResolution'
import { makeKey, makeLoan } from './fixtures'

vi.mock('../api/keyLoanService', () => ({
  keyLoanService: { update: vi.fn(), create: vi.fn() },
}))
vi.mock('../api/receiptService', () => ({
  receiptService: { getByKeyLoan: vi.fn(), getDownloadUrl: vi.fn() },
}))
vi.mock('../loans/receiptIO', () => ({ createReceiptWithPdf: vi.fn() }))
vi.mock('../loans/receiptPrint', () => ({ buildReturnReceiptBlob: vi.fn() }))
vi.mock('../loans/receiptResolution', () => ({
  resolveObjectOptions: vi.fn(),
  pickAutoContract: vi.fn(),
}))
vi.mock('@/lib/pdf-merge', () => ({ mergePdfBlobs: vi.fn() }))

const RETURN_BLOB = new Blob(['r'])

// What an openapi-fetch client throws on a failed request: the parsed response body.
// Its text must never reach the user.
const SERVER_ERROR = { message: 'SqlException: internal detail' }

/** Narrows a return result to its success, failing the test otherwise. */
function expectSuccess<T extends { success: true }>(
  result: T | ReturnFailure
): T {
  if (isReturnFailure(result)) {
    throw new Error(`expected success, got ${result.reason}`)
  }
  return result
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(buildReturnReceiptBlob).mockResolvedValue({
    blob: RETURN_BLOB,
    fileName: 'return.pdf',
  })
  vi.mocked(createReceiptWithPdf).mockResolvedValue({ id: 'r-new' } as never)
  vi.mocked(keyLoanService.create).mockResolvedValue({
    id: 'loan-new',
  } as never)
  vi.mocked(resolveObjectOptions).mockResolvedValue([])
  vi.mocked(pickAutoContract).mockReturnValue({ address: null })
  vi.mocked(receiptService.getByKeyLoan).mockResolvedValue([])
})

describe('returnLoan', () => {
  it('stores the return receipt, then closes the loan with the availability date', async () => {
    const order: string[] = []
    vi.mocked(createReceiptWithPdf).mockImplementation(async () => {
      order.push('receipt')
      return { id: 'r-new' } as never
    })
    vi.mocked(keyLoanService.update).mockImplementation(async () => {
      order.push('close')
      return {} as never
    })
    const loan = makeLoan({ id: 'L1', keysArray: [makeKey({ id: 'k1' })] })

    const result = await returnLoan(
      loan,
      { selectedKeyIds: new Set(['k1']), selectedCardIds: new Set() },
      { availableToNextTenantFrom: '2025-06-01T00:00:00Z' }
    )

    expect(result.success).toBe(true)
    expect(order).toEqual(['receipt', 'close']) // receipt before close
    expect(createReceiptWithPdf).toHaveBeenCalledWith(
      'L1',
      'RETURN',
      RETURN_BLOB,
      'return'
    )
    expect(keyLoanService.update).toHaveBeenCalledWith('L1', {
      returnedAt: expect.any(String),
      availableToNextTenantFrom: '2025-06-01T00:00:00Z',
    })
  })

  it('auto-picks the Avtal for tenant returns but not maintenance', async () => {
    await returnLoan(
      makeLoan({
        id: 'L1',
        loanType: 'TENANT',
        keysArray: [makeKey({ id: 'k1' })],
      }),
      { selectedKeyIds: new Set(['k1']), selectedCardIds: new Set() },
      {}
    )
    expect(resolveObjectOptions).toHaveBeenCalledTimes(1)

    vi.mocked(resolveObjectOptions).mockClear()
    await returnLoan(
      makeLoan({
        id: 'L2',
        loanType: 'MAINTENANCE',
        keysArray: [makeKey({ id: 'k1' })],
      }),
      { selectedKeyIds: new Set(['k1']), selectedCardIds: new Set() },
      {}
    )
    expect(resolveObjectOptions).not.toHaveBeenCalled()
  })

  it('never sets an availability date on a maintenance return', async () => {
    await returnLoan(
      makeLoan({
        id: 'M1',
        loanType: 'MAINTENANCE',
        keysArray: [makeKey({ id: 'k1' })],
      }),
      { selectedKeyIds: new Set(['k1']), selectedCardIds: new Set() },
      { availableToNextTenantFrom: '2025-06-01T00:00:00Z' }
    )
    expect(keyLoanService.update).toHaveBeenCalledWith('M1', {
      returnedAt: expect.any(String),
      availableToNextTenantFrom: null,
    })
  })

  it('does not close the loan when the receipt cannot be produced', async () => {
    vi.mocked(buildReturnReceiptBlob).mockRejectedValue(new Error('no contact'))
    const result = await returnLoan(
      makeLoan({ id: 'L1', keysArray: [makeKey({ id: 'k1' })] }),
      { selectedKeyIds: new Set(['k1']), selectedCardIds: new Set() },
      {}
    )

    expect(result.success).toBe(false)
    expect(keyLoanService.update).not.toHaveBeenCalled()
  })

  it('reports our own explanation when the receipt is blocked', async () => {
    // Arrange
    vi.mocked(buildReturnReceiptBlob).mockRejectedValueOnce(
      new ReceiptBlockedError('Lånet saknar en registrerad låntagare.')
    )

    // Act
    const result = await returnLoan(
      makeLoan({ id: 'L1', keysArray: [makeKey({ id: 'k1' })] }),
      { selectedKeyIds: new Set(['k1']), selectedCardIds: new Set() },
      {}
    )

    // Assert
    expect(result).toEqual({
      success: false,
      reason: 'receipt-blocked',
      message: 'Lånet saknar en registrerad låntagare.',
    })
  })

  it.each([
    {
      reason: 'receipt-build',
      fail: () =>
        vi
          .mocked(buildReturnReceiptBlob)
          .mockRejectedValueOnce(new TypeError('Failed to fetch')),
      closesLoan: false,
    },
    {
      reason: 'receipt-save',
      fail: () =>
        vi.mocked(createReceiptWithPdf).mockRejectedValueOnce(SERVER_ERROR),
      closesLoan: false,
    },
    {
      reason: 'loan-close',
      fail: () =>
        vi.mocked(keyLoanService.update).mockRejectedValueOnce(SERVER_ERROR),
      closesLoan: true,
    },
  ])(
    'reports $reason with our own text when that step fails',
    async ({ reason, fail, closesLoan }) => {
      // Arrange
      fail()

      // Act
      const result = await returnLoan(
        makeLoan({ id: 'L1', keysArray: [makeKey({ id: 'k1' })] }),
        { selectedKeyIds: new Set(['k1']), selectedCardIds: new Set() },
        {}
      )

      // Assert
      expect(result).toMatchObject({ success: false, reason })
      expect(isReturnFailure(result) && result.message).not.toMatch(
        /SqlException|Failed to fetch/
      )
      expect(keyLoanService.update).toHaveBeenCalledTimes(closesLoan ? 1 : 0)
    }
  )
})

describe('partialReturnLoan', () => {
  const loan = makeLoan({
    id: 'OLD',
    loanType: 'TENANT',
    contact: 'P001',
    keysArray: [
      makeKey({ id: 'k1' }), // selected → returned
      makeKey({ id: 'k2' }), // unselected → continues
      makeKey({ id: 'k3', disposed: true }), // disposed → stays on old loan
    ],
  })
  const selection = {
    selectedKeyIds: new Set(['k1']),
    selectedCardIds: new Set<string>(),
  }

  it('closes the old loan, continues unselected non-disposed items, never carries disposed', async () => {
    const result = await partialReturnLoan(loan, selection, {})

    expect(result.success).toBe(true)
    expect(keyLoanService.update).toHaveBeenCalledWith('OLD', {
      returnedAt: expect.any(String),
      availableToNextTenantFrom: null,
    })
    const createArg = vi.mocked(keyLoanService.create).mock.calls[0][0]
    expect(createArg.keys).toEqual(['k2']) // k1 returned, k3 disposed → only k2
    expect(expectSuccess(result).newLoanId).toBe('loan-new')
  })

  it('refuses a partial return on a loan that was never picked up', async () => {
    const result = await partialReturnLoan(
      makeLoan({
        id: 'PENDING',
        pickedUpAt: null,
        keysArray: [makeKey({ id: 'k1' }), makeKey({ id: 'k2' })],
      }),
      { selectedKeyIds: new Set(['k1']), selectedCardIds: new Set() },
      {}
    )
    expect(result).toMatchObject({
      success: false,
      reason: 'not-picked-up',
      message: expect.stringMatching(/upphämtat/i),
    })
    expect(keyLoanService.update).not.toHaveBeenCalled() // nothing closed
  })

  it('fails when nothing is left to continue', async () => {
    const result = await partialReturnLoan(
      makeLoan({ id: 'OLD', keysArray: [makeKey({ id: 'k1' })] }),
      { selectedKeyIds: new Set(['k1']), selectedCardIds: new Set() },
      {}
    )
    expect(result.success).toBe(false)
    expect(keyLoanService.update).not.toHaveBeenCalled()
  })

  it('asks to check the remaining keys when the continuation loan fails after the old loan is closed', async () => {
    vi.mocked(keyLoanService.create).mockRejectedValue(new Error('network'))

    const result = await partialReturnLoan(loan, selection, {})

    expect(keyLoanService.update).toHaveBeenCalled() // old loan was closed
    expect(result).toMatchObject({
      success: false,
      reason: 'continuation-create',
      message: expect.stringMatching(/kontrollera om de har ett aktivt lån/i),
    })
  })

  it('warns about the remaining keys when the old loan may not have closed', async () => {
    // Arrange
    vi.mocked(keyLoanService.update).mockRejectedValueOnce(SERVER_ERROR)

    // Act
    const result = await partialReturnLoan(loan, selection, {})

    // Assert
    expect(keyLoanService.create).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      success: false,
      reason: 'partial-loan-close',
      message: expect.stringMatching(
        /saknar de kvarvarande nycklarna ett aktivt lån/i
      ),
    })
  })

  it('reports the continuation receipt when only that step fails', async () => {
    // Arrange: the return receipt saves, the continuation loan's receipt doesn't.
    vi.mocked(createReceiptWithPdf)
      .mockResolvedValueOnce({ id: 'r-return' } as never)
      .mockRejectedValueOnce(SERVER_ERROR)

    // Act
    const result = await partialReturnLoan(loan, selection, {})

    // Assert
    expect(keyLoanService.create).toHaveBeenCalled() // continuation loan exists
    expect(result).toMatchObject({
      success: false,
      reason: 'continuation-receipt-save',
    })
  })

  it('merges the original loan receipt with the return PDF for the continuation loan', async () => {
    vi.mocked(receiptService.getByKeyLoan).mockResolvedValue([
      { id: 'old-loan-receipt', receiptType: 'LOAN', fileId: 'f1' },
    ] as never)
    vi.mocked(receiptService.getDownloadUrl).mockResolvedValue({
      url: 'http://x/old.pdf',
    } as never)
    const ORIGINAL = new Blob(['orig'])
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, blob: async () => ORIGINAL })
    )
    const MERGED = new Blob(['merged'])
    vi.mocked(mergePdfBlobs).mockResolvedValue(MERGED)

    const result = await partialReturnLoan(loan, selection, {})

    expect(mergePdfBlobs).toHaveBeenCalledWith([ORIGINAL, RETURN_BLOB])
    expect(createReceiptWithPdf).toHaveBeenCalledWith(
      'loan-new',
      'LOAN',
      MERGED,
      'loan'
    )
    expect(expectSuccess(result).fellBackToReturnOnly).toBeUndefined()
  })

  it('falls back to the return PDF alone when the old loan has no loan receipt', async () => {
    const result = await partialReturnLoan(loan, selection, {})

    expect(mergePdfBlobs).not.toHaveBeenCalled()
    expect(createReceiptWithPdf).toHaveBeenCalledWith(
      'loan-new',
      'LOAN',
      RETURN_BLOB,
      'loan'
    )
    expect(expectSuccess(result).fellBackToReturnOnly).toBe(true)
  })
})
