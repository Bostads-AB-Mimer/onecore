import { LeaseStatus, leasing } from '@onecore/types'

import * as factory from './factories'
import type { CachedLease } from '../../../common/lease-cache'
import type {
  TenfastArticle,
  YearMonthDayString,
} from '../adapters/tenfast/schemas'
import {
  filterRentRowListItems,
  isInForce,
  planHomeInsuranceEndDate,
  selectLeasesForRentRows,
  sortRentRowListItems,
  todayInStockholm,
  toRentRowListItems,
} from '../services/lease-rent-rows'

const HOME_INSURANCE_ID = 'home-insurance-article-id'
const FEE_ID = 'fee-article-id'

// Test dates are written as literal yyyy-mm-dd strings
const ymd = (s: string) => s as YearMonthDayString

const articles: TenfastArticle[] = [
  {
    _id: HOME_INSURANCE_ID,
    code: 'HEMFÖR',
    vat: 0,
    createdAt: '2026-11-03T21:33:37.593Z',
    updatedAt: '2026-11-04T08:00:00.000Z',
  },
  { _id: FEE_ID, code: 'FAKT AVG', vat: 0 },
]

const makeCachedLease = (overrides: Partial<CachedLease>): CachedLease =>
  ({
    leaseId: '000-000-00-0102/01',
    status: LeaseStatus.Current,
    contacts: [
      {
        name: 'Test Testsson',
        contactCode: 'P0182914',
        email: null,
        phone: null,
      },
    ],
    rentRows: [],
    tenantNationalIds: [],
    ...overrides,
    // Only the fields the rent row code reads; the rest of the search result is irrelevant here
  }) as CachedLease

const leaseA = makeCachedLease({
  leaseId: '000-000-00-0102/01',
  rentRows: [
    {
      id: 'row-ins',
      articleId: HOME_INSURANCE_ID,
      label: 'Mimers hemförsäkring',
      amount: 92,
      vat: 0,
      from: ymd('2026-11-05'),
      to: ymd('2026-11-05'),
    },
    {
      id: 'row-fee',
      articleId: FEE_ID,
      label: 'Faktureringsavgift nov -26',
      amount: 49,
      vat: 0.25,
      from: ymd('2026-11-01'),
      to: ymd('2026-11-30'),
    },
  ],
})

const leaseB = makeCachedLease({
  leaseId: '000-000-00-0001/01',
  status: LeaseStatus.Ended,
  contacts: [
    { name: 'Annan', contactCode: 'P243547', email: null, phone: null },
  ],
  rentRows: [
    {
      id: 'row-unknown',
      articleId: '',
      label: 'Utan artikel',
      amount: 10,
      vat: 0,
    },
  ],
})

describe(toRentRowListItems, () => {
  // Arrange and Act shared by the tests below
  const items = toRentRowListItems(
    [leaseA, leaseB],
    articles,
    HOME_INSURANCE_ID
  )

  it('returns one item per rent row, leases sorted by lease id', () => {
    // Assert
    expect(items.map((i) => i.rowId)).toEqual([
      'row-unknown',
      'row-ins',
      'row-fee',
    ])
  })

  it('looks up article code and timestamps', () => {
    // Act
    const ins = items.find((i) => i.rowId === 'row-ins')

    // Assert
    expect(ins).toMatchObject({
      leaseId: '000-000-00-0102/01',
      contactCodes: ['P0182914'],
      articleCode: 'HEMFÖR',
      isHomeInsurance: true,
      from: '2026-11-05',
      to: '2026-11-05',
      articleCreatedAt: '2026-11-03T21:33:37.593Z',
      articleUpdatedAt: '2026-11-04T08:00:00.000Z',
    })
  })

  it('passes on the VAT rate of each row', () => {
    // Assert
    expect(items.find((i) => i.rowId === 'row-fee')?.vat).toBe(0.25)
    expect(items.find((i) => i.rowId === 'row-ins')?.vat).toBe(0)
  })

  it('leaves article fields null when the row has no known article', () => {
    // Assert
    expect(items.find((i) => i.rowId === 'row-unknown')).toMatchObject({
      articleId: null,
      articleCode: null,
      isHomeInsurance: false,
      from: null,
      to: null,
      articleCreatedAt: null,
    })
  })

  it('validates against the shared list item schema', () => {
    // Assert
    for (const item of items) {
      expect(() =>
        leasing.v1.LeaseRentRowListItemSchema.parse(item)
      ).not.toThrow()
    }
  })
})

describe(filterRentRowListItems, () => {
  // Arrange shared by the tests below; each expect runs the filter (Act)
  const items = toRentRowListItems(
    [leaseA, leaseB],
    articles,
    HOME_INSURANCE_ID
  )
  const ids = (params: Parameters<typeof filterRentRowListItems>[1]) =>
    filterRentRowListItems(items, params).map((i) => i.rowId)

  it('returns everything without params', () => {
    // Assert
    expect(ids({})).toHaveLength(3)
  })

  it('searches lease id, contact code, article code, label and row id, ignoring case', () => {
    // Assert
    expect(ids({ q: '0102/01' })).toEqual(['row-ins', 'row-fee'])
    expect(ids({ q: 'p243547' })).toEqual(['row-unknown'])
    expect(ids({ q: 'hemför' })).toEqual(['row-ins'])
    expect(ids({ q: 'faktureringsavgift' })).toEqual(['row-fee'])
    expect(ids({ q: 'row-fee' })).toEqual(['row-fee'])
  })

  it('filters home insurance rows and same-date rows', () => {
    // Assert
    expect(ids({ filter: 'homeInsurance' })).toEqual(['row-ins'])
    expect(ids({ filter: 'sameDate' })).toEqual(['row-ins'])
  })
})

describe(sortRentRowListItems, () => {
  // Arrange shared by the tests below: rows in lease order
  // (row-unknown, row-ins, row-fee)
  const items = toRentRowListItems(
    [leaseA, leaseB],
    articles,
    HOME_INSURANCE_ID
  )
  const ids = (sort?: leasing.v1.LeaseRentRowSort, dir?: 'asc' | 'desc') =>
    sortRentRowListItems(items, sort, dir).map((i) => i.rowId)

  it('keeps the lease order without a sort column', () => {
    // Assert
    expect(ids()).toEqual(['row-unknown', 'row-ins', 'row-fee'])
  })

  it('sorts numbers by value, ascending by default and descending on request', () => {
    // Assert
    expect(ids('amount')).toEqual(['row-unknown', 'row-fee', 'row-ins'])
    expect(ids('amount', 'desc')).toEqual(['row-ins', 'row-fee', 'row-unknown'])
  })

  it('puts rows without a value last in both directions', () => {
    // Assert: row-unknown has no article code and no dates
    expect(ids('articleCode')).toEqual(['row-fee', 'row-ins', 'row-unknown'])
    expect(ids('articleCode', 'desc')).toEqual([
      'row-ins',
      'row-fee',
      'row-unknown',
    ])
    expect(ids('to', 'desc')).toEqual(['row-fee', 'row-ins', 'row-unknown'])
  })

  it('sorts lease status in status order and keeps ties in lease order', () => {
    // Assert: Current (leaseA) before Ended (leaseB); leaseA's rows keep their order
    expect(ids('leaseStatus')).toEqual(['row-ins', 'row-fee', 'row-unknown'])
  })

  it('does not change the list it was given', () => {
    // Act
    sortRentRowListItems(items, 'amount', 'desc')

    // Assert
    expect(items.map((i) => i.rowId)).toEqual([
      'row-unknown',
      'row-ins',
      'row-fee',
    ])
  })
})

describe('contacts on the rows', () => {
  const row = {
    id: 'r1',
    articleId: FEE_ID,
    label: 'Avgift',
    amount: 1,
    vat: 0,
  }
  const lease = (overrides: Partial<CachedLease>) =>
    makeCachedLease({
      leaseId: 'L1',
      contacts: [
        { name: 'Ett', contactCode: 'P1', email: null, phone: null },
        { name: 'Tva', contactCode: 'P2', email: null, phone: null },
      ],
      tenantNationalIds: ['19800101-1234'],
      rentRows: [row],
      ...overrides,
    })
  const itemsFor = (l: CachedLease) =>
    toRentRowListItems([l], articles, HOME_INSURANCE_ID)

  it('carries contact codes but no names or personal identity numbers', () => {
    // Act
    const [item] = itemsFor(lease({}))

    // Assert
    expect(item.contactCodes).toEqual(['P1', 'P2'])
    expect(item).not.toHaveProperty('contactNames')
    expect(item).not.toHaveProperty('nationalIds')
  })

  it('carries the rental object category and address of the lease', () => {
    // Act
    const category = (objectTypeCode: string) =>
      itemsFor(lease({ objectTypeCode }))[0].rentalObjectCategory
    const [item] = itemsFor(lease({ address: 'Storgatan 4' }))

    // Assert
    expect(category('Bostad')).toBe('residence')
    expect(category('Parkering')).toBe('parking')
    expect(category('Lokal')).toBe('commercial')
    expect(category('Övrigt')).toBe('other')
    expect(category('')).toBe('other')
    expect(item.address).toBe('Storgatan 4')
  })

  it('filters on rental object category, several at once', () => {
    // Arrange
    const items = [
      ...itemsFor(lease({ leaseId: 'home', objectTypeCode: 'Bostad' })),
      ...itemsFor(lease({ leaseId: 'car', objectTypeCode: 'Parkering' })),
      ...itemsFor(lease({ leaseId: 'shop', objectTypeCode: 'Lokal' })),
    ]
    const leaseIds = (category: leasing.v1.RentalObjectCategory[]) =>
      filterRentRowListItems(items, { category }).map((i) => i.leaseId)

    // Assert
    expect(leaseIds(['parking'])).toEqual(['car'])
    expect(leaseIds(['residence', 'commercial'])).toEqual(['home', 'shop'])
    expect(leaseIds(['other'])).toEqual([])
    // An empty choice is no filter
    expect(leaseIds([])).toEqual(['home', 'car', 'shop'])
  })

  it('q does not match a national id from the leasing system', () => {
    // Arrange
    const items = itemsFor(lease({}))

    // Assert
    expect(filterRentRowListItems(items, { q: '198001011234' })).toEqual([])
  })

  it('q does not match contact names', () => {
    // Arrange
    const items = itemsFor(lease({}))

    // Assert
    expect(filterRentRowListItems(items, { q: 'Ett' })).toEqual([])
  })

  it('puts flattened article fields on the row', () => {
    // Arrange
    const withExtra = [
      { ...articles[1], extra: { nested: 1 } },
    ] as TenfastArticle[]

    // Act
    const [item] = toRentRowListItems([lease({})], withExtra, null)

    // Assert
    expect(item.articleFields).toMatchObject({
      code: 'FAKT AVG',
      'extra.nested': 1,
    })
  })
})

describe(planHomeInsuranceEndDate, () => {
  const insuranceRow = factory.tenfastInvoiceRow.build({
    _id: 'row-ins',
    article: HOME_INSURANCE_ID,
    label: 'Mimers hemförsäkring',
    amount: 92,
    vat: 0,
    from: ymd('2026-11-05'),
    to: null,
  })
  const feeRow = factory.tenfastInvoiceRow.build({
    _id: 'row-fee',
    article: FEE_ID,
  })
  const lease = factory.tenfastLease.build({ hyror: [insuranceRow, feeRow] })

  it('replaces the row with an identical one with the new end date', () => {
    // Act
    const result = planHomeInsuranceEndDate(
      lease,
      { rowId: 'row-ins', endDate: '2026-12-31', expectedTo: null },
      HOME_INSURANCE_ID
    )

    // Assert
    expect(result).toEqual({
      ok: true,
      plan: {
        rowsToDelete: ['row-ins'],
        rowsToAdd: [
          {
            amount: 92,
            vat: 0,
            article: HOME_INSURANCE_ID,
            label: 'Mimers hemförsäkring',
            from: '2026-11-05',
            to: '2026-12-31',
          },
        ],
      },
    })
  })

  it('refuses rows that are not home insurance', () => {
    // Assert
    expect(
      planHomeInsuranceEndDate(
        lease,
        { rowId: 'row-fee', endDate: '2026-12-31', expectedTo: null },
        HOME_INSURANCE_ID
      )
    ).toEqual({ ok: false, err: 'not-home-insurance' })
  })

  it('refuses unknown rows', () => {
    // Assert
    expect(
      planHomeInsuranceEndDate(
        lease,
        { rowId: 'nope', endDate: '2026-12-31', expectedTo: null },
        HOME_INSURANCE_ID
      )
    ).toEqual({ ok: false, err: 'row-not-found' })
  })

  it('refuses an end date before the start date', () => {
    // Assert
    expect(
      planHomeInsuranceEndDate(
        lease,
        { rowId: 'row-ins', endDate: '2026-11-04', expectedTo: null },
        HOME_INSURANCE_ID
      )
    ).toEqual({ ok: false, err: 'end-before-start' })
  })

  it('refuses a change to the same end date', () => {
    // Arrange
    const ended = factory.tenfastLease.build({
      hyror: [{ ...insuranceRow, to: ymd('2026-12-31') }],
    })

    // Assert
    expect(
      planHomeInsuranceEndDate(
        ended,
        { rowId: 'row-ins', endDate: '2026-12-31', expectedTo: '2026-12-31' },
        HOME_INSURANCE_ID
      )
    ).toEqual({ ok: false, err: 'unchanged' })
  })

  it('refuses when the row no longer has the T.o.m. the user saw', () => {
    // Arrange: someone else set an end date after the user loaded the list
    const changed = factory.tenfastLease.build({
      hyror: [{ ...insuranceRow, to: ymd('2026-10-31') }],
    })

    // Assert
    expect(
      planHomeInsuranceEndDate(
        changed,
        { rowId: 'row-ins', endDate: '2026-12-31', expectedTo: null },
        HOME_INSURANCE_ID
      )
    ).toEqual({ ok: false, err: 'changed-elsewhere' })
  })

  it('treats a missing T.o.m. in Tenfast as open-ended', () => {
    // Arrange
    const { to: _to, ...withoutTo } = insuranceRow
    const openEnded = factory.tenfastLease.build({ hyror: [withoutTo] })

    // Act
    const result = planHomeInsuranceEndDate(
      openEnded,
      { rowId: 'row-ins', endDate: '2026-12-31', expectedTo: null },
      HOME_INSURANCE_ID
    )

    // Assert
    expect(result.ok).toBe(true)
  })
})

describe(todayInStockholm, () => {
  it('uses the Stockholm date, not the UTC date', () => {
    // Act
    const today = todayInStockholm(new Date('2026-11-24T23:30:00Z'))

    // Assert
    expect(today).toBe('2026-11-25')
  })
})

describe('lease selection', () => {
  const TODAY = '2026-11-25'
  const lease = (
    leaseId: string,
    status: LeaseStatus,
    endDate: string | null
  ) =>
    makeCachedLease({
      leaseId,
      status,
      endDate: endDate ? new Date(`${endDate}T00:00:00Z`) : null,
    })
  const ids = (leases: CachedLease[]) => leases.map((l) => l.leaseId)

  describe(isInForce, () => {
    it('counts an end date of today but not yesterday', () => {
      // Assert
      expect(
        isInForce(lease('a', LeaseStatus.Current, '2026-11-25'), TODAY)
      ).toBe(true)
      expect(
        isInForce(lease('a', LeaseStatus.Ended, '2026-11-24'), TODAY)
      ).toBe(false)
    })

    it('counts a missing end date', () => {
      // Assert
      expect(isInForce(lease('a', LeaseStatus.Current, null), TODAY)).toBe(true)
    })

    it('does not count leases that are not signed', () => {
      // Assert
      expect(isInForce(lease('a', LeaseStatus.NotSent, null), TODAY)).toBe(
        false
      )
      expect(
        isInForce(lease('a', LeaseStatus.PendingSignature, null), TODAY)
      ).toBe(false)
    })
  })

  describe(selectLeasesForRentRows, () => {
    const active = [
      lease('current', LeaseStatus.Current, null),
      lease('draft', LeaseStatus.NotSent, null),
      lease('ended-active', LeaseStatus.Ended, '2026-11-01'),
    ]
    const archived = [
      lease('archived-tomorrow', LeaseStatus.Ended, '2026-11-26'),
      lease('archived-yesterday', LeaseStatus.Ended, '2026-11-24'),
    ]

    it('without statuses takes signed leases not yet ended, archived included', () => {
      // Act
      const result = selectLeasesForRentRows(active, archived, null, TODAY)

      // Assert
      expect(ids(result)).toEqual(['current', 'archived-tomorrow'])
    })

    it('with statuses keeps ended non-archived leases with a passed end date', () => {
      // Act
      const result = selectLeasesForRentRows(
        active,
        archived,
        [LeaseStatus.Ended],
        TODAY
      )

      // Assert
      expect(ids(result)).toEqual(['ended-active', 'archived-tomorrow'])
    })

    it('excludes archived leases without an end date, with and without statuses', () => {
      // Arrange
      const noEnd = [lease('archived-no-end', LeaseStatus.Ended, null)]

      // Act
      const without = selectLeasesForRentRows([], noEnd, null, TODAY)
      const withEnded = selectLeasesForRentRows(
        [],
        noEnd,
        [LeaseStatus.Ended],
        TODAY
      )

      // Assert
      expect(without).toEqual([])
      expect(withEnded).toEqual([])
    })

    it('with statuses narrows to those statuses', () => {
      // Act
      const result = selectLeasesForRentRows(
        active,
        archived,
        [LeaseStatus.Current],
        TODAY
      )

      // Assert
      expect(ids(result)).toEqual(['current'])
    })

    it('takes a lease in both lists once, the active copy', () => {
      // Arrange
      const activeCopy = lease('both', LeaseStatus.Current, null)
      const archivedCopy = lease('both', LeaseStatus.Ended, '2026-11-26')

      // Act
      const without = selectLeasesForRentRows(
        [activeCopy],
        [archivedCopy],
        null,
        TODAY
      )
      const withEnded = selectLeasesForRentRows(
        [activeCopy],
        [archivedCopy],
        [LeaseStatus.Ended],
        TODAY
      )

      // Assert
      expect(without).toEqual([activeCopy])
      expect(withEnded).toEqual([])
    })
  })
})
