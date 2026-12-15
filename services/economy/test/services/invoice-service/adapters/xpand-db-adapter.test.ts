const mockRaw = jest.fn()

// Queue of results returned (FIFO) by successive query-builder chains, i.e.
// each `db('table')....` call resolves to the next enqueued rows array.
const mockQueryResults: any[] = []

// Per-table query results for the chainable query-builder mock (db('table')...).
// Tests set entries here to control what `await db('repsk').innerJoin(...).where(...)` resolves to.
const mockTableQueries: Record<string, unknown[]> = {}

const createChainable = (resolveValue: unknown[]) => {
  const chain: Record<string, unknown> = {
    then: (resolve: (value: unknown[]) => unknown) => resolve(resolveValue),
    catch: () => chain,
  }
  for (const method of [
    'innerJoin',
    'leftJoin',
    'where',
    'andWhere',
    'andWhereLike',
    'whereIn',
    'orWhere',
    'orWhereLike',
    'whereLike',
    'distinct',
    'select',
    'from',
    'orderBy',
    'limit',
    'offset',
  ]) {
    chain[method] = jest.fn().mockReturnValue(chain)
  }
  return chain
}

// Enqueued FIFO results (mockQueryResults) take precedence; otherwise the
// per-table results (mockTableQueries) are used.
const mockDb: any = jest.fn((table: string) =>
  createChainable(
    mockQueryResults.length
      ? mockQueryResults.shift()
      : (mockTableQueries[table] ?? [])
  )
)
mockDb.raw = mockRaw

jest.mock('knex', () => () => mockDb)

import * as adapter from '@src/services/invoice-service/adapters/xpand-db-adapter'
import { InvoiceWithAccounting } from '@src/common/types/typesv2'

beforeEach(() => {
  jest.clearAllMocks()
  mockQueryResults.length = 0
  for (const key of Object.keys(mockTableQueries)) {
    delete mockTableQueries[key]
  }
})

const buildInvoice = (projectCode: string | undefined): InvoiceWithAccounting =>
  ({
    invoiceId: '55123456',
    invoiceDate: new Date('2026-06-15T00:00:00.000Z'),
    invoiceRows: [
      {
        rentalObject: 'RO1',
        account: '3012',
        projectCode,
      },
    ],
  }) as any

// getRentalSpecificRules runs a buildings query then an areas query. The
// buildings query returns a rule that only carries costCode and property
// (projectCode is never set by that lookup); the areas query returns nothing.
const enqueueXpandRuleWithoutProjectCode = () => {
  mockQueryResults.push([{ hyresid: 'RO1', p2: 'CC-XPAND', p3: 'PROP-XPAND' }])
  mockQueryResults.push([])
}

describe(adapter.enrichInvoiceWithAccounting, () => {
  it('keeps the article projectCode and does not overwrite it with the xpand rule', async () => {
    enqueueXpandRuleWithoutProjectCode()

    const invoice = buildInvoice('ARTICLE-PC')
    await adapter.enrichInvoiceWithAccounting(invoice)

    expect(invoice.invoiceRows[0].projectCode).toBe('ARTICLE-PC')
    // costCode/property fall back to the xpand rule since the row had none
    expect(invoice.invoiceRows[0].costCode).toBe('CC-XPAND')
    expect(invoice.invoiceRows[0].property).toBe('PROP-XPAND')
  })

  it('leaves projectCode undefined when neither the article nor the xpand rule provides one', async () => {
    enqueueXpandRuleWithoutProjectCode()

    const invoice = buildInvoice(undefined)
    await adapter.enrichInvoiceWithAccounting(invoice)

    expect(invoice.invoiceRows[0].projectCode).toBeUndefined()
  })

  it('throws when no accounting rule can be found for the rental object', async () => {
    mockQueryResults.push([]) // buildings
    mockQueryResults.push([]) // areas

    const invoice = buildInvoice('ARTICLE-PC')

    await expect(adapter.enrichInvoiceWithAccounting(invoice)).rejects.toThrow(
      /Kunde inte hitta konteringsregler/
    )
  })

  it('skips rows without a rental object when the article code is an exception', async () => {
    mockQueryResults.push([]) // buildings
    mockQueryResults.push([]) // areas

    const invoice = {
      invoiceId: '55123456',
      invoiceDate: new Date('2026-06-15T00:00:00.000Z'),
      invoiceRows: [
        {
          rentalObject: undefined,
          rentArticleName: 'FAKT AVG',
          account: '3012',
          projectCode: 'ARTICLE-PC',
        },
      ],
    } as any

    // Must not throw even though there is no rental object / rule.
    await adapter.enrichInvoiceWithAccounting(invoice)

    // The article accounting is left untouched (no xpand rule applied).
    expect(invoice.invoiceRows[0].projectCode).toBe('ARTICLE-PC')
    expect(invoice.invoiceRows[0].costCode).toBeUndefined()
    expect(invoice.invoiceRows[0].property).toBeUndefined()
  })

  it('throws when a row without a rental object is not an exception', async () => {
    mockQueryResults.push([]) // buildings
    mockQueryResults.push([]) // areas

    const invoice = {
      invoiceId: '55123456',
      invoiceDate: new Date('2026-06-15T00:00:00.000Z'),
      invoiceRows: [
        {
          rentalObject: undefined,
          rentArticleName: 'HYRAB',
          account: '3012',
        },
      ],
    } as any

    await expect(adapter.enrichInvoiceWithAccounting(invoice)).rejects.toThrow(
      /saknar hyresobjekt/
    )
  })
})

describe(adapter.getRentalSpecificRules, () => {
  // Each year is looked up with a buildings query followed by an areas query.
  const yearsQueried = () =>
    mockDb.mock.results.map(
      ({ value }: { value: { where: jest.Mock } }) =>
        value.where.mock.calls[0][1]
    )

  it('uses the 2026 rule for a rental object without a rule for a later year', async () => {
    // Arrange
    mockQueryResults.push(
      [{ hyresid: 'RO1 ', p2: 'CC-2027 ', p3: 'PROP-2027 ' }],
      [],
      [],
      [{ hyresid: 'RO2 ', p2: 'CC-2026 ', p3: 'PROP-2026 ' }]
    )

    // Act
    const rules = await adapter.getRentalSpecificRules(['RO1', 'RO2'], '2027')

    // Assert
    expect(rules).toEqual({
      RO1: { costCode: 'CC-2027', property: 'PROP-2027' },
      RO2: { costCode: 'CC-2026', property: 'PROP-2026' },
    })
    expect(yearsQueried()).toEqual(['2027', '2027', '2026', '2026'])
    // Only the rental object without a 2027 rule is looked up again.
    expect(mockDb.mock.results[2].value.whereIn).toHaveBeenCalledWith(
      'hyresid',
      ['RO2']
    )
  })

  it('does not query 2026 when every rental object has a rule for the year', async () => {
    // Arrange
    mockQueryResults.push([{ hyresid: 'RO1', p2: 'CC', p3: 'PROP' }], [])

    // Act
    await adapter.getRentalSpecificRules(['RO1'], '2027')

    // Assert
    expect(yearsQueried()).toEqual(['2027', '2027'])
  })

  it('leaves out a rental object that has no 2026 rule either', async () => {
    // Arrange
    mockQueryResults.push([], [], [], [])

    // Act
    const rules = await adapter.getRentalSpecificRules(['RO1'], '2027')

    // Assert
    expect(rules).toEqual({})
  })

  it.each(['2025', '2026'])('has no fallback for %s', async (year) => {
    // Arrange
    mockQueryResults.push([], [])

    // Act
    const rules = await adapter.getRentalSpecificRules(['RO1'], year)

    // Assert
    expect(rules).toEqual({})
    expect(yearsQueried()).toEqual([year, year])
  })
})

describe(adapter.getActiveRentalBlocksWithAccounting, () => {
  it('selects and maps all posting columns p1-p5 of the block', async () => {
    mockRaw.mockResolvedValue([
      {
        ruleKey: 'BLOCK1',
        ruleYear: '2026',
        p1: '6100 ',
        p2: '0061 ',
        p3: '26001 ',
        p4: 'PROJ ',
        p5: '20006 ',
        fromDate: new Date('2026-07-01T00:00:00.000Z'),
        toDate: null,
        caption: 'Renovering ',
      },
    ])

    const result = await adapter.getActiveRentalBlocksWithAccounting(
      'RO1',
      new Date('2026-07-01T00:00:00.000Z'),
      new Date('2026-07-31T00:00:00.000Z')
    )

    expect(mockRaw.mock.calls[0][0]).toMatch(/select p1, p2, p3, p4, p5,/)
    expect(result).toEqual([
      {
        account: '6100',
        costCode: '0061',
        property: '26001',
        projectCode: 'PROJ',
        freeCode: '20006',
        description: 'Renovering',
        fromDate: new Date('2026-07-01T00:00:00.000Z'),
        toDate: null,
      },
    ])
  })

  it('maps blank or null posting columns to undefined so rental object rules can fill them', async () => {
    mockRaw.mockResolvedValue([
      {
        ruleKey: 'BLOCK1',
        ruleYear: '2026',
        p1: '3086 ',
        p2: '      ',
        p3: '',
        p4: null,
        p5: '   ',
        fromDate: new Date('2026-07-01T00:00:00.000Z'),
        toDate: null,
        caption: 'Spärr ',
      },
    ])

    const [block] = await adapter.getActiveRentalBlocksWithAccounting(
      'RO1',
      new Date('2026-07-01T00:00:00.000Z'),
      new Date('2026-07-31T00:00:00.000Z')
    )

    expect(block.account).toBe('3086')
    expect(block.costCode).toBeUndefined()
    expect(block.property).toBeUndefined()
    expect(block.projectCode).toBeUndefined()
    expect(block.freeCode).toBeUndefined()
  })

  it('queries for blocks overlapping the range, including blocks starting or ending inside it', async () => {
    mockRaw.mockResolvedValue([])
    const from = new Date('2026-07-01T00:00:00.000Z')
    const to = new Date('2026-07-31T00:00:00.000Z')

    await adapter.getActiveRentalBlocksWithAccounting('RO1', from, to)

    const [sql, bindings] = mockRaw.mock.calls[0]
    expect(sql).toMatch(/hyspt\.fdate <= \?/)
    expect(sql).toMatch(/hyspt\.tdate >= \? or hyspt\.tdate is null/)
    expect(sql).toMatch(/repsk\.keyrektk = 'INKOP'/)
    // fdate is compared with the end of the range, tdate with the start
    expect(bindings).toEqual(['RO1', to, from, '2026'])
  })

  it('uses the 2026 accounting of a block that has none for a later year', async () => {
    // Arrange
    const block = {
      p2: null,
      p3: null,
      p4: null,
      p5: null,
      fromDate: new Date('2027-01-01T00:00:00.000Z'),
      toDate: null,
    }
    mockRaw.mockResolvedValue([
      { ...block, ruleKey: 'BOTH', ruleYear: '2026', p1: '3081' },
      { ...block, ruleKey: 'BOTH', ruleYear: '2027', p1: '3082' },
      { ...block, ruleKey: 'ONLY2026', ruleYear: '2026', p1: '3086' },
    ])
    const from = new Date('2027-01-01T00:00:00.000Z')
    const to = new Date('2027-01-31T00:00:00.000Z')

    // Act
    const result = await adapter.getActiveRentalBlocksWithAccounting(
      'RO1',
      from,
      to
    )

    // Assert
    expect(result.map(({ account }) => account)).toEqual(['3082', '3086'])
    const [sql, bindings] = mockRaw.mock.calls[0]
    expect(sql).toMatch(/repsk\.year in \(\?, \?\)/)
    expect(bindings).toEqual(['RO1', to, from, '2027', '2026'])
  })
})
