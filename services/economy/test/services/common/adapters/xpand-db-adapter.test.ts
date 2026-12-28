import {
  buildRentalPropertyTypeQuery,
  formatNationalRegistrationNumber,
  getContacts,
  getInvoices,
  getRentalProperties,
  hasActiveAutogiro,
  mapContactFlags,
  queryInChunks,
  toRentalProperty,
  toRentalPropertyType,
} from '@src/services/common/adapters/xpand-db-adapter'

describe('mapContactFlags', () => {
  describe('deceased', () => {
    it('is false when db value is null', () => {
      const result = mapContactFlags({
        protectedIdentity: null,
        deceased: null,
        emigrated: null,
        noAdvertising: null,
      })
      expect(result.deceased).toBe(false)
    })

    it('is true when db value is non-null', () => {
      const result = mapContactFlags({
        protectedIdentity: null,
        deceased: '2024-01-01',
        emigrated: null,
        noAdvertising: null,
      })
      expect(result.deceased).toBe(true)
    })
  })

  describe('emigrated', () => {
    it('is false when db value is null', () => {
      const result = mapContactFlags({
        protectedIdentity: null,
        deceased: null,
        emigrated: null,
        noAdvertising: null,
      })
      expect(result.emigrated).toBe(false)
    })

    it('is true when db value is non-null', () => {
      const result = mapContactFlags({
        protectedIdentity: null,
        deceased: null,
        emigrated: '2024-01-01',
        noAdvertising: null,
      })
      expect(result.emigrated).toBe(true)
    })
  })

  describe('noAdvertising', () => {
    it('is false when db value is null', () => {
      const result = mapContactFlags({
        protectedIdentity: null,
        deceased: null,
        emigrated: null,
        noAdvertising: null,
      })
      expect(result.noAdvertising).toBe(false)
    })

    it('is false when db value is 0', () => {
      const result = mapContactFlags({
        protectedIdentity: null,
        deceased: null,
        emigrated: null,
        noAdvertising: 0,
      })
      expect(result.noAdvertising).toBe(false)
    })

    it('is true when db value is non-zero', () => {
      const result = mapContactFlags({
        protectedIdentity: null,
        deceased: null,
        emigrated: null,
        noAdvertising: 1,
      })
      expect(result.noAdvertising).toBe(true)
    })
  })

  describe('protectedIdentity', () => {
    it('is false when db value is null', () => {
      const result = mapContactFlags({
        protectedIdentity: null,
        deceased: null,
        emigrated: null,
        noAdvertising: null,
      })
      expect(result.protectedIdentity).toBe(false)
    })

    it('is true when db value is non-null', () => {
      const result = mapContactFlags({
        protectedIdentity: '2024-01-01',
        deceased: null,
        emigrated: null,
        noAdvertising: null,
      })
      expect(result.protectedIdentity).toBe(true)
    })
  })
})

describe('formatNationalRegistrationNumber', () => {
  it('drops the century and adds a dash', () => {
    expect(formatNationalRegistrationNumber('199001011234')).toBe('900101-1234')
  })

  it('adds a dash to a number without century', () => {
    expect(formatNationalRegistrationNumber('9001011234')).toBe('900101-1234')
  })

  it('trims trailing blanks', () => {
    expect(formatNationalRegistrationNumber('9001011234  ')).toBe('900101-1234')
  })

  it('returns an empty string for a missing number', () => {
    expect(formatNationalRegistrationNumber(null)).toBe('')
    expect(formatNationalRegistrationNumber('   ')).toBe('')
  })
})

describe('toRentalProperty', () => {
  it('maps an Xpand rental property row to the shared shape, with Tenfast type values', () => {
    expect(
      toRentalProperty(
        {
          rentalId: '306-001-01-0101',
          address: 'Gatan 1',
          postalCode: '722 22',
          city: 'Västerås',
          areaSize: 54.5,
        },
        'bostad'
      )
    ).toEqual(
      expect.objectContaining({
        rentalPropertyId: '306-001-01-0101',
        size: 54.5,
        type: 'bostad',
        rentalPropertyType: 'bostad',
        address: {
          street: 'Gatan 1',
          number: '',
          postalCode: '722 22',
          city: 'Västerås',
        },
      })
    )
  })

  it('uses 0 and empty strings for missing values', () => {
    const result = toRentalProperty(
      {
        rentalId: '306-001-01-0101',
        address: null,
        postalCode: null,
        city: null,
        areaSize: null,
      },
      'övrigt'
    )

    expect(result.size).toBe(0)
    expect(result.address).toEqual({
      street: '',
      number: '',
      postalCode: '',
      city: '',
    })
  })
})

describe('queryInChunks', () => {
  const ids = (count: number) =>
    Array.from({ length: count }, (_, i) => `id-${i}`)

  it('queries at most 1000 ids at a time, in order', async () => {
    // Arrange
    const query = jest.fn(async (idChunk: string[]) => idChunk)

    // Act
    const rows = await queryInChunks(ids(2500), query)

    // Assert
    expect(query.mock.calls.map(([idChunk]) => idChunk.length)).toEqual([
      1000, 1000, 500,
    ])
    expect(rows).toEqual(ids(2500))
  })

  it('does not query when there are no ids', async () => {
    // Arrange
    const query = jest.fn(async (idChunk: string[]) => idChunk)

    // Act
    const rows = await queryInChunks([], query)

    // Assert
    expect(query).not.toHaveBeenCalled()
    expect(rows).toEqual([])
  })
})

describe('hasActiveAutogiro', () => {
  it('is true when autogiro is set up and not cancelled', () => {
    expect(hasActiveAutogiro({ autogiro: 1, autogiroCancelledAt: null })).toBe(
      true
    )
  })

  it('is false when autogiro is cancelled', () => {
    expect(
      hasActiveAutogiro({
        autogiro: 1,
        autogiroCancelledAt: new Date('2026-01-01'),
      })
    ).toBe(false)
  })

  it.each([0, false, null])('is false when autogiro is %p', (autogiro) => {
    expect(hasActiveAutogiro({ autogiro, autogiroCancelledAt: null })).toBe(
      false
    )
  })
})

const PARKING_SPACE_TABLES = {
  entityTable: 'babps',
  typeTable: 'babpt',
  typeKey: 'keybabpt',
} as const

describe('buildRentalPropertyTypeQuery', () => {
  it('only reads company 001, as the same rental id can have another type in 006 or 999', () => {
    // Arrange
    const rentalIds = ['123-456-78-9012']

    // Act
    const { sql, bindings } = buildRentalPropertyTypeQuery(
      PARKING_SPACE_TABLES,
      rentalIds
    ).toSQL()

    // Assert
    expect(sql).toContain('[babuf].[cmpcode] = ?')
    expect(bindings).toContain('001')
    expect(bindings).not.toContain('006')
    expect(bindings).not.toContain('999')
  })

  it('returns delete-marked rows too, with the delete mark', () => {
    // Arrange
    const rentalIds = ['123-456-78-9012']

    // Act
    const { sql } = buildRentalPropertyTypeQuery(
      PARKING_SPACE_TABLES,
      rentalIds
    ).toSQL()

    // Assert
    expect(sql).toContain('[babuf].[deletemark] as [deleteMark]')
    expect(sql).not.toMatch(/where .*deletemark/i)
  })

  it('reads the caption from the type table of the kind of rental object', () => {
    // Arrange
    const rentalIds = ['123-456-78-9012']

    // Act
    const { sql, bindings } = buildRentalPropertyTypeQuery(
      PARKING_SPACE_TABLES,
      rentalIds
    ).toSQL()

    // Assert
    expect(sql).toContain('[babpt].[caption] as [typeCaption]')
    expect(sql).toContain('[cmobj].[keycmobt] = ?')
    expect(bindings).toEqual(expect.arrayContaining(['babps', ...rentalIds]))
  })
})

describe('toRentalPropertyType', () => {
  it.each([
    [null, false],
    [0, false],
    [1, true],
  ])('maps deletemark %s to isDeleted %s', (deleteMark, isDeleted) => {
    // Arrange
    const row = {
      rentalId: '123-456-78-9012',
      typeCaption: '2 rum och kök',
      deleteMark,
    }

    // Act
    const result = toRentalPropertyType(row)

    // Assert
    expect(result).toEqual({
      rentalId: '123-456-78-9012',
      typeCaption: '2 rum och kök',
      isDeleted,
    })
  })
})
