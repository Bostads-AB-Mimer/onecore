import * as factory from './factories'
import {
  getCurrentHomeInsurance,
  hasHomeInsuranceRowFrom,
  planHomeInsuranceCancel,
  selectCurrentHomeInsuranceRow,
  withEndDate,
} from '../services/home-insurance'
import {
  TenfastInvoiceRow,
  YearMonthDayStringSchema,
} from '../adapters/tenfast/schemas'

const ARTICLE_ID = 'home-insurance-article-id'
const TODAY = '2026-11-13'

const day = (value: string) => YearMonthDayStringSchema.parse(value)

const insuranceRow = (
  overrides: Partial<TenfastInvoiceRow> = {}
): TenfastInvoiceRow =>
  factory.tenfastInvoiceRow.build({
    article: ARTICLE_ID,
    label: 'Hemförsäkring',
    amount: 93,
    vat: 0,
    from: day('2026-01-01'),
    to: null,
    ...overrides,
  })

describe(selectCurrentHomeInsuranceRow, () => {
  it('picks the row in force over an ended row listed before it', () => {
    const ended = insuranceRow({
      from: day('2025-01-01'),
      to: day('2025-12-31'),
    })
    const current = insuranceRow({ from: day('2026-01-01'), to: null })

    expect(
      selectCurrentHomeInsuranceRow([ended, current], ARTICLE_ID, TODAY)
    ).toBe(current)
  })

  it('counts both the first and the last day as in force', () => {
    const endsToday = insuranceRow({
      from: day('2026-01-01'),
      to: day(TODAY),
    })
    // Ends too, so it does not take over after the row in force.
    const upcoming = insuranceRow({
      from: day('2026-12-01'),
      to: day('2026-12-31'),
    })

    expect(
      selectCurrentHomeInsuranceRow([upcoming, endsToday], ARTICLE_ID, TODAY)
    ).toBe(endsToday)

    const startsToday = insuranceRow({ from: day(TODAY) })
    expect(
      selectCurrentHomeInsuranceRow([startsToday], ARTICLE_ID, TODAY)
    ).toBe(startsToday)
  })

  it('picks the next row to start when none is in force', () => {
    const ended = insuranceRow({
      from: day('2025-01-01'),
      to: day('2025-12-31'),
    })
    const later = insuranceRow({ from: day('2027-02-01') })
    const next = insuranceRow({ from: day('2026-12-01') })

    expect(
      selectCurrentHomeInsuranceRow([ended, later, next], ARTICLE_ID, TODAY)
    ).toBe(next)
  })

  it('picks the last ended row when none is in force or to come', () => {
    const first = insuranceRow({
      from: day('2024-01-01'),
      to: day('2024-12-31'),
    })
    const last = insuranceRow({
      from: day('2025-01-01'),
      to: day('2025-12-31'),
    })

    expect(
      selectCurrentHomeInsuranceRow([last, first], ARTICLE_ID, TODAY)
    ).toBe(last)
  })

  it('never picks a row ending before it starts, so its dates are never shown backwards', () => {
    // Arrange
    const voidRow = insuranceRow({
      from: day('2026-12-01'),
      to: day('2026-11-30'),
    })
    const ended = insuranceRow({
      from: day('2025-01-01'),
      to: day('2025-12-31'),
    })
    const upcoming = insuranceRow({ from: day('2026-12-01') })

    // Act
    const pick = (rows: TenfastInvoiceRow[]) =>
      selectCurrentHomeInsuranceRow(rows, ARTICLE_ID, TODAY)

    // Assert
    expect(pick([ended, voidRow])).toBe(ended)
    expect(pick([voidRow, upcoming])).toBe(upcoming)
    expect(pick([voidRow])).toBeUndefined()
  })

  it('picks the row in force before a price change, not the row after it', () => {
    // Arrange
    const ending = insuranceRow({
      from: day('2026-01-01'),
      to: day('2026-12-31'),
    })
    const successor = insuranceRow({ from: day('2027-01-01'), to: null })

    // Act
    const row = selectCurrentHomeInsuranceRow(
      [successor, ending],
      ARTICLE_ID,
      TODAY
    )

    // Assert
    expect(row).toBe(ending)
  })
})

describe(getCurrentHomeInsurance, () => {
  // A price change: the old row ends, the new one starts the day after
  const oldPrice = insuranceRow({
    _id: 'old',
    amount: 114,
    from: day('2026-01-01'),
    to: day('2026-12-31'),
  })
  const newPrice = insuranceRow({
    _id: 'new',
    amount: 115,
    from: day('2027-01-01'),
    to: null,
  })

  it('keeps the first day and goes on after a price change, at the price in force', () => {
    // Act
    const insurance = getCurrentHomeInsurance(
      [newPrice, oldPrice],
      ARTICLE_ID,
      TODAY
    )

    // Assert
    expect(insurance).toEqual({
      row: oldPrice,
      from: '2026-01-01',
      to: null,
      overlapping: false,
    })
  })

  it('keeps the first day once the new price is in force', () => {
    // Act
    const insurance = getCurrentHomeInsurance(
      [oldPrice, newPrice],
      ARTICLE_ID,
      '2027-01-15'
    )

    // Assert
    expect(insurance).toEqual({
      row: newPrice,
      from: '2026-01-01',
      to: null,
      overlapping: false,
    })
  })

  it('ends on the last day of a cancelled row after a price change', () => {
    // Arrange
    const cancelled = { ...newPrice, to: day('2027-03-31') }

    // Act
    const insurance = getCurrentHomeInsurance(
      [oldPrice, cancelled],
      ARTICLE_ID,
      TODAY
    )

    // Assert
    expect(insurance?.to).toBe('2027-03-31')
  })

  it('does not join rows with a gap between them', () => {
    // Arrange
    const afterGap = insuranceRow({ from: day('2027-02-01'), to: null })

    // Act
    const insurance = getCurrentHomeInsurance(
      [oldPrice, afterGap],
      ARTICLE_ID,
      TODAY
    )

    // Assert
    expect(insurance).toMatchObject({ row: oldPrice, to: '2026-12-31' })
  })

  it('flags two rows in force on the same day', () => {
    // Arrange
    const double = insuranceRow({ from: day('2026-06-01'), to: null })

    // Act
    const insurance = getCurrentHomeInsurance(
      [oldPrice, double],
      ARTICLE_ID,
      TODAY
    )

    // Assert
    expect(insurance?.overlapping).toBe(true)
  })

  it('returns undefined when the lease has no home insurance row', () => {
    // Act
    const insurance = getCurrentHomeInsurance(
      [factory.tenfastInvoiceRow.build({ article: 'rent' })],
      ARTICLE_ID,
      TODAY
    )

    // Assert
    expect(insurance).toBeUndefined()
  })
})

describe('refund rows (negative amount, left from Xpand)', () => {
  const refund = insuranceRow({
    _id: 'refund',
    amount: -93,
    from: day('2026-11-01'),
    to: null,
  })
  const insurance = insuranceRow({
    _id: 'insurance',
    from: day('2026-01-01'),
    to: null,
  })

  it('never picks a refund row as the current row', () => {
    expect(
      selectCurrentHomeInsuranceRow([insurance, refund], ARTICLE_ID, TODAY)?._id
    ).toBe('insurance')
    expect(
      selectCurrentHomeInsuranceRow([refund], ARTICLE_ID, TODAY)
    ).toBeUndefined()
  })

  it('does not count a refund row as insurance when adding', () => {
    expect(hasHomeInsuranceRowFrom([refund], ARTICLE_ID, TODAY)).toBe(false)
  })

  it('leaves a refund row alone on cancel, even one starting after endDate', () => {
    const laterRefund = { ...refund, from: day('2027-02-01') }

    const plan = planHomeInsuranceCancel(
      [insurance, laterRefund],
      ARTICLE_ID,
      day('2026-12-31')
    )

    expect(plan?.rowsToDelete).toEqual(['insurance'])
    expect(plan?.rowsToAdd.map((row) => row.to)).toEqual(['2026-12-31'])
  })
})

describe(hasHomeInsuranceRowFrom, () => {
  it('is true for a row still to start, even with an end date', () => {
    expect(
      hasHomeInsuranceRowFrom(
        [insuranceRow({ from: day('2027-01-01'), to: day('2027-06-30') })],
        ARTICLE_ID,
        TODAY
      )
    ).toBe(true)
  })

  it('is true for a cancelled row that ends on or after the start date', () => {
    // A notice period: the insurance still runs on the new start date
    expect(
      hasHomeInsuranceRowFrom(
        [insuranceRow({ from: day('2026-01-01'), to: day('2027-03-31') })],
        ARTICLE_ID,
        '2027-02-01'
      )
    ).toBe(true)
  })

  it('is false for rows that end before the start date, void rows and other articles', () => {
    expect(
      hasHomeInsuranceRowFrom(
        [
          insuranceRow({ from: day('2026-01-01'), to: day('2026-12-31') }),
          insuranceRow({ from: day('2027-02-01'), to: day('2027-01-31') }),
          factory.tenfastInvoiceRow.build({ article: 'rent', to: null }),
        ],
        ARTICLE_ID,
        '2027-01-01'
      )
    ).toBe(false)
  })
})

describe(planHomeInsuranceCancel, () => {
  const ending = insuranceRow({
    _id: 'ending',
    from: day('2026-01-01'),
    to: day('2026-12-31'),
  })
  const successor = insuranceRow({
    _id: 'successor',
    from: day('2027-01-01'),
    to: null,
  })

  it('removes a row that would start after endDate', () => {
    expect(
      planHomeInsuranceCancel(
        [ending, successor],
        ARTICLE_ID,
        day('2026-11-30')
      )
    ).toEqual({
      rowsToDelete: ['ending', 'successor'],
      rowsToAdd: [withEndDate(ending, day('2026-11-30'))],
      unchanged: false,
    })
  })

  it('ends the row in force on endDate and leaves rows that ended before it', () => {
    expect(
      planHomeInsuranceCancel(
        [ending, successor],
        ARTICLE_ID,
        day('2027-03-31')
      )
    ).toEqual({
      rowsToDelete: ['successor'],
      rowsToAdd: [withEndDate(successor, day('2027-03-31'))],
      unchanged: false,
    })
  })

  it('removes every row without adding one when endDate is before every row', () => {
    // Arrange
    const first = insuranceRow({ _id: 'first', from: day('2026-12-01') })
    const second = insuranceRow({
      _id: 'second',
      from: day('2027-01-01'),
      to: null,
    })

    // Act
    const plan = planHomeInsuranceCancel(
      [second, first],
      ARTICLE_ID,
      day('2026-11-15'),
      TODAY
    )

    // Assert
    expect(plan).toEqual({
      rowsToDelete: ['second', 'first'],
      rowsToAdd: [],
      unchanged: false,
    })
  })

  it('removes a row that has not started when cancelled on its first day, so the tenant can sign again from it', () => {
    // Arrange
    const upcoming = insuranceRow({ _id: 'upcoming', from: day('2026-12-01') })

    // Act
    const plan = planHomeInsuranceCancel(
      [upcoming],
      ARTICLE_ID,
      day('2026-12-01'),
      TODAY
    )

    // Assert
    expect(plan).toEqual({
      rowsToDelete: ['upcoming'],
      rowsToAdd: [],
      unchanged: false,
    })
  })

  it('ends a row that starts today on today when cancelled today, since it is already in force', () => {
    // Arrange
    const startsToday = insuranceRow({ _id: 'today', from: day(TODAY) })

    // Act
    const plan = planHomeInsuranceCancel(
      [startsToday],
      ARTICLE_ID,
      day(TODAY),
      TODAY
    )

    // Assert
    expect(plan).toEqual({
      rowsToDelete: ['today'],
      rowsToAdd: [withEndDate(startsToday, day(TODAY))],
      unchanged: false,
    })
  })

  it('ends every row in force on endDate, so a duplicate row stops billing too', () => {
    // Arrange
    // The production case: a second open row added next to the 2027 row
    const duplicate = insuranceRow({
      _id: 'duplicate',
      from: day('2027-02-01'),
      to: null,
    })

    // Act
    const plan = planHomeInsuranceCancel(
      [ending, successor, duplicate],
      ARTICLE_ID,
      day('2027-03-31')
    )

    // Assert
    expect(plan).toEqual({
      rowsToDelete: ['successor', 'duplicate'],
      rowsToAdd: [
        withEndDate(successor, day('2027-03-31')),
        withEndDate(duplicate, day('2027-03-31')),
      ],
      unchanged: false,
    })
  })

  it('removes a later row without rewriting a row that already ends on endDate', () => {
    // Act
    const plan = planHomeInsuranceCancel(
      [ending, successor],
      ARTICLE_ID,
      day('2026-12-31')
    )

    // Assert
    expect(plan).toEqual({
      rowsToDelete: ['successor'],
      rowsToAdd: [],
      unchanged: false,
    })
  })

  it('marks a cancel on the day the insurance already ends as unchanged', () => {
    // Act
    const plan = planHomeInsuranceCancel(
      [ending],
      ARTICLE_ID,
      day('2026-12-31')
    )

    // Assert
    expect(plan?.unchanged).toBe(true)
  })

  it('never gives an insurance that has ended a later last day', () => {
    // Arrange
    const ended = insuranceRow({
      from: day('2025-01-01'),
      to: day('2025-12-31'),
    })

    // Act
    const plan = planHomeInsuranceCancel([ended], ARTICLE_ID, day('2027-03-31'))

    // Assert
    expect(plan).toBeUndefined()
  })
})

describe(withEndDate, () => {
  it('copies includeInContract to the new row, since Tenfast sets a missing one to false', () => {
    // Arrange
    const flagged = insuranceRow({ includeInContract: true })

    // Act
    const row = withEndDate(flagged, day('2027-01-31'))

    // Assert
    expect(row.includeInContract).toBe(true)
  })

  it('copies consolidationLabel to the new row, so the invoice merges it as before', () => {
    // Arrange
    const labelled = insuranceRow({ consolidationLabel: 'Hyra bostad' })

    // Act
    const row = withEndDate(labelled, day('2027-01-31'))

    // Assert
    expect(row.consolidationLabel).toBe('Hyra bostad')
  })
})
