jest.mock('../../adapters/db', () => ({
  prisma: {
    onecorePropertyKvvArea: { findUnique: jest.fn(), findMany: jest.fn() },
    onecoreKvvArea: { findMany: jest.fn() },
    onecoreKvvAreaException: { findUnique: jest.fn(), findMany: jest.fn() },
    $queryRaw: jest.fn(),
  },
}))

import { prisma } from '../../adapters/db'
import {
  getKvvAreaByPropertyCode,
  getKvvAreasByPropertyCodes,
  listKvvAreas,
  resolveKvvArea,
  resolvePropertyKvvAreas,
} from '../../adapters/kvv-area-adapter'

type MockedPrisma = {
  onecorePropertyKvvArea: { findUnique: jest.Mock; findMany: jest.Mock }
  onecoreKvvArea: { findMany: jest.Mock }
  onecoreKvvAreaException: { findUnique: jest.Mock; findMany: jest.Mock }
  $queryRaw: jest.Mock
}
const mockPrisma = prisma as unknown as MockedPrisma

const KVV_AREA_ID = '11111111-1111-1111-1111-111111111111'
const COST_CENTER_ID = '33333333-3333-3333-3333-333333333333'

describe('kvv-area-adapter.listKvvAreas', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  const row = {
    id: KVV_AREA_ID,
    code: '61141',
    name: null,
    responsibleKeycloakUserId: 'kc-user-1',
    costCenter: { id: COST_CENTER_ID, code: '61140', name: 'Distrikt Väst ' },
  }

  it('returns every kvv-area with its cost center when no filter is given', async () => {
    mockPrisma.onecoreKvvArea.findMany.mockResolvedValue([row])

    const result = await listKvvAreas()

    expect(result).toEqual([
      {
        id: KVV_AREA_ID,
        code: '61141',
        name: null,
        costCenter: {
          id: COST_CENTER_ID,
          code: '61140',
          name: 'Distrikt Väst',
        },
        responsibleKeycloakUserId: 'kc-user-1',
      },
    ])
    const args = mockPrisma.onecoreKvvArea.findMany.mock.calls[0][0]
    expect(args.where).toBeUndefined()
  })

  it('filters by responsible user ids when given', async () => {
    mockPrisma.onecoreKvvArea.findMany.mockResolvedValue([row])

    await listKvvAreas({ responsibleUserIds: ['kc-user-1', 'kc-user-2'] })

    expect(mockPrisma.onecoreKvvArea.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          responsibleKeycloakUserId: { in: ['kc-user-1', 'kc-user-2'] },
        },
      })
    )
  })
})

describe('kvv-area-adapter.getKvvAreaByPropertyCode', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('returns the kvv-area, its cost center and responsible for a linked property', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue({
      propertyCode: '01801',
      kvvAreaId: KVV_AREA_ID,
      kvvArea: {
        id: KVV_AREA_ID,
        code: '61141',
        name: 'Distrikt Väst: SKÄLBY ',
        responsibleKeycloakUserId: 'kc-user-1',
        costCenter: {
          id: COST_CENTER_ID,
          code: '61140',
          name: 'Distrikt Väst',
        },
      },
    })

    const result = await getKvvAreaByPropertyCode('01801')

    expect(result).toEqual({
      kvvArea: {
        id: KVV_AREA_ID,
        code: '61141',
        name: 'Distrikt Väst: SKÄLBY',
      },
      costCenter: { id: COST_CENTER_ID, code: '61140', name: 'Distrikt Väst' },
      responsibleKeycloakUserId: 'kc-user-1',
    })
    expect(mockPrisma.onecorePropertyKvvArea.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { propertyCode: '01801' } })
    )
  })

  it('returns null when the property has no kvv-area link', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(null)

    await expect(getKvvAreaByPropertyCode('unlinked')).resolves.toBeNull()
  })

  it('trims a padded property code before looking it up', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(null)

    await getKvvAreaByPropertyCode('  01801  ')

    expect(mockPrisma.onecorePropertyKvvArea.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { propertyCode: '01801' } })
    )
  })

  it('maps a missing responsible to null', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue({
      propertyCode: '01801',
      kvvAreaId: KVV_AREA_ID,
      kvvArea: {
        id: KVV_AREA_ID,
        code: '61141',
        name: null,
        responsibleKeycloakUserId: null,
        costCenter: {
          id: COST_CENTER_ID,
          code: '61140',
          name: 'Distrikt Väst',
        },
      },
    })

    const result = await getKvvAreaByPropertyCode('01801')

    expect(result?.kvvArea.name).toBeNull()
    expect(result?.responsibleKeycloakUserId).toBeNull()
  })
})

const STUDENT_AREA_ID = '22222222-2222-2222-2222-222222222222'
const STUDENT_CC_ID = '44444444-4444-4444-4444-444444444444'

const propertyLinkRow = () => ({
  propertyCode: '06601',
  kvvAreaId: KVV_AREA_ID,
  kvvArea: {
    id: KVV_AREA_ID,
    code: '61121',
    name: 'Distrikt Norr: VALLBY 1',
    responsibleKeycloakUserId: 'kc-norr',
    costCenter: { id: COST_CENTER_ID, code: '61120', name: 'Distrikt Norr' },
  },
})

const exceptionRow = () => ({
  objectType: 'building',
  code: '307-048',
  kvvAreaId: STUDENT_AREA_ID,
  propertyCode: '06601',
  kvvArea: {
    id: STUDENT_AREA_ID,
    code: '61150',
    name: 'Mimer Student: STUDENT TEAM',
    responsibleKeycloakUserId: 'kc-student',
    costCenter: {
      id: STUDENT_CC_ID,
      code: '61151',
      name: 'Mimer Student',
    },
  },
})

describe('kvv-area-adapter.resolveKvvArea', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('resolves via the building exception when the object sits in an excepted building', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([
      { propertyCode: '06601', buildingCode: '307-048' },
    ])
    mockPrisma.onecoreKvvAreaException.findUnique.mockResolvedValue(
      exceptionRow()
    )

    const result = await resolveKvvArea({ rentalId: '307-048-01-0201' })

    expect(result).toEqual({
      kvvArea: {
        id: STUDENT_AREA_ID,
        code: '61150',
        name: 'Mimer Student: STUDENT TEAM',
      },
      costCenter: { id: STUDENT_CC_ID, code: '61151', name: 'Mimer Student' },
      responsibleKeycloakUserId: 'kc-student',
    })
    expect(mockPrisma.onecoreKvvAreaException.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          objectType_code: { objectType: 'building', code: '307-048' },
        },
      })
    )
    expect(mockPrisma.onecorePropertyKvvArea.findUnique).not.toHaveBeenCalled()
  })

  it('falls back to the property default when the building has no exception', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([
      { propertyCode: '06601', buildingCode: '307-046' },
    ])
    mockPrisma.onecoreKvvAreaException.findUnique.mockResolvedValue(null)
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(
      propertyLinkRow()
    )

    const result = await resolveKvvArea({ rentalId: '307-046-01-0101' })

    expect(result).toEqual({
      kvvArea: {
        id: KVV_AREA_ID,
        code: '61121',
        name: 'Distrikt Norr: VALLBY 1',
      },
      costCenter: { id: COST_CENTER_ID, code: '61120', name: 'Distrikt Norr' },
      responsibleKeycloakUserId: 'kc-norr',
    })
  })

  it('skips the exception lookup for objects without a building', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([
      { propertyCode: '21401', buildingCode: null },
    ])
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(
      propertyLinkRow()
    )

    const result = await resolveKvvArea({ rentalId: 'SÄLEN' })

    expect(result).not.toBeNull()
    expect(mockPrisma.onecoreKvvAreaException.findUnique).not.toHaveBeenCalled()
  })

  it('returns null for an unknown rental id', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([])

    await expect(resolveKvvArea({ rentalId: 'nope' })).resolves.toBeNull()

    expect(mockPrisma.onecoreKvvAreaException.findUnique).not.toHaveBeenCalled()
    expect(mockPrisma.onecorePropertyKvvArea.findUnique).not.toHaveBeenCalled()
  })

  it('returns null when the object resolves but its property has no link', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([
      { propertyCode: '06601', buildingCode: '307-046' },
    ])
    mockPrisma.onecoreKvvAreaException.findUnique.mockResolvedValue(null)
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(null)

    await expect(
      resolveKvvArea({ rentalId: '307-046-01-0101' })
    ).resolves.toBeNull()
  })

  it('trims the rental id before querying', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([])

    await resolveKvvArea({ rentalId: '  307-048-01-0201  ' })

    expect(mockPrisma.$queryRaw.mock.calls[0]).toContain('307-048-01-0201')
  })

  it('resolves a building code via its exception', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ propertyCode: '06601' }])
    mockPrisma.onecoreKvvAreaException.findUnique.mockResolvedValue(
      exceptionRow()
    )

    const result = await resolveKvvArea({ buildingCode: '307-048' })

    expect(result?.kvvArea.id).toBe(STUDENT_AREA_ID)
    expect(mockPrisma.$queryRaw.mock.calls[0]).toContain('307-048')
    expect(mockPrisma.onecorePropertyKvvArea.findUnique).not.toHaveBeenCalled()
  })

  it('resolves an unexcepted building code to its property default', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ propertyCode: '06601' }])
    mockPrisma.onecoreKvvAreaException.findUnique.mockResolvedValue(null)
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(
      propertyLinkRow()
    )

    const result = await resolveKvvArea({ buildingCode: '307-046' })

    expect(result?.kvvArea.id).toBe(KVV_AREA_ID)
    expect(mockPrisma.onecorePropertyKvvArea.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { propertyCode: '06601' } })
    )
  })

  it('returns null for an unknown building code', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([])

    await expect(resolveKvvArea({ buildingCode: 'nope' })).resolves.toBeNull()
    expect(mockPrisma.onecoreKvvAreaException.findUnique).not.toHaveBeenCalled()
  })

  it('resolves a property code to the property default without touching Xpand', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(
      propertyLinkRow()
    )

    const result = await resolveKvvArea({ propertyCode: '06601' })

    expect(result?.kvvArea.id).toBe(KVV_AREA_ID)
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled()
    expect(mockPrisma.onecoreKvvAreaException.findUnique).not.toHaveBeenCalled()
  })
})

describe('kvv-area-adapter.resolvePropertyKvvAreas', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  const OTHER_AREA_ID = '55555555-5555-5555-5555-555555555555'

  const otherExceptionRow = () => ({
    ...exceptionRow(),
    code: '307-049',
    kvvAreaId: OTHER_AREA_ID,
    kvvArea: { ...exceptionRow().kvvArea, id: OTHER_AREA_ID, code: '61160' },
  })

  it('returns the property default first, then the exception areas', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(
      propertyLinkRow()
    )
    mockPrisma.onecoreKvvAreaException.findMany.mockResolvedValue([
      exceptionRow(),
      otherExceptionRow(),
    ])

    const result = await resolvePropertyKvvAreas('06601')

    expect(result.map((a) => a.kvvArea.id)).toEqual([
      KVV_AREA_ID,
      STUDENT_AREA_ID,
      OTHER_AREA_ID,
    ])
    expect(result[1]).toEqual({
      kvvArea: {
        id: STUDENT_AREA_ID,
        code: '61150',
        name: 'Mimer Student: STUDENT TEAM',
      },
      costCenter: { id: STUDENT_CC_ID, code: '61151', name: 'Mimer Student' },
      responsibleKeycloakUserId: 'kc-student',
    })
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled()
  })

  it('lists an area once when several sources point to it', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(
      propertyLinkRow()
    )
    mockPrisma.onecoreKvvAreaException.findMany.mockResolvedValue([
      { ...exceptionRow(), kvvArea: propertyLinkRow().kvvArea },
      exceptionRow(),
      { ...exceptionRow(), code: '307-050' },
    ])

    const result = await resolvePropertyKvvAreas('06601')

    expect(result.map((a) => a.kvvArea.id)).toEqual([
      KVV_AREA_ID,
      STUDENT_AREA_ID,
    ])
  })

  it('returns only the exception areas when the property has no link', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(null)
    mockPrisma.onecoreKvvAreaException.findMany.mockResolvedValue([
      exceptionRow(),
    ])

    const result = await resolvePropertyKvvAreas('06601')

    expect(result.map((a) => a.kvvArea.id)).toEqual([STUDENT_AREA_ID])
  })

  it('returns an empty list when nothing resolves', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(null)
    mockPrisma.onecoreKvvAreaException.findMany.mockResolvedValue([])

    await expect(resolvePropertyKvvAreas('nope')).resolves.toEqual([])
  })

  it('queries building exceptions of the trimmed property code, by area code', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(null)
    mockPrisma.onecoreKvvAreaException.findMany.mockResolvedValue([])

    await resolvePropertyKvvAreas('  06601  ')

    expect(mockPrisma.onecorePropertyKvvArea.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { propertyCode: '06601' } })
    )
    expect(mockPrisma.onecoreKvvAreaException.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { objectType: 'building', propertyCode: '06601' },
        orderBy: { kvvArea: { code: 'asc' } },
      })
    )
  })

  it('rethrows database errors', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue(null)
    mockPrisma.onecoreKvvAreaException.findMany.mockRejectedValue(
      new Error('boom')
    )

    await expect(resolvePropertyKvvAreas('06601')).rejects.toThrow('boom')
  })
})

describe('kvv-area-adapter.getKvvAreaByPropertyCode (responsible mapping)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('maps a missing responsible to null', async () => {
    mockPrisma.onecorePropertyKvvArea.findUnique.mockResolvedValue({
      propertyCode: '01801',
      kvvAreaId: KVV_AREA_ID,
      kvvArea: {
        id: KVV_AREA_ID,
        code: '61141',
        name: null,
        responsibleKeycloakUserId: null,
        costCenter: {
          id: COST_CENTER_ID,
          code: '61140',
          name: 'Distrikt Väst',
        },
      },
    })

    const result = await getKvvAreaByPropertyCode('01801')

    expect(result?.kvvArea.name).toBeNull()
    expect(result?.responsibleKeycloakUserId).toBeNull()
  })
})

describe('kvv-area-adapter.getKvvAreasByPropertyCodes', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  const link = (propertyCode: string) => ({
    propertyCode,
    kvvAreaId: KVV_AREA_ID,
    kvvArea: {
      id: KVV_AREA_ID,
      code: '61141 ',
      name: 'Distrikt Väst: SKÄLBY',
      responsibleKeycloakUserId: 'kc-user-1',
      costCenter: { id: COST_CENTER_ID, code: '61140', name: 'Distrikt Väst' },
    },
  })

  it('looks up every code in one query, trimmed, keyed by normalised code', async () => {
    mockPrisma.onecorePropertyKvvArea.findMany.mockResolvedValue([
      link('01801 '),
    ])

    const result = await getKvvAreasByPropertyCodes(['01801  ', '01802'])

    expect(mockPrisma.onecorePropertyKvvArea.findMany).toHaveBeenCalledTimes(1)
    expect(
      mockPrisma.onecorePropertyKvvArea.findMany.mock.calls[0][0].where
    ).toEqual({ propertyCode: { in: ['01801', '01802'] } })
    expect(result.size).toBe(1)
    expect(result.get('01801')).toEqual({
      kvvArea: {
        id: KVV_AREA_ID,
        code: '61141',
        name: 'Distrikt Väst: SKÄLBY',
      },
      costCenter: { id: COST_CENTER_ID, code: '61140', name: 'Distrikt Väst' },
      responsibleKeycloakUserId: 'kc-user-1',
    })
  })

  it('skips the query when there are no codes', async () => {
    const result = await getKvvAreasByPropertyCodes([])

    expect(result.size).toBe(0)
    expect(mockPrisma.onecorePropertyKvvArea.findMany).not.toHaveBeenCalled()
  })

  it('rethrows database errors', async () => {
    mockPrisma.onecorePropertyKvvArea.findMany.mockRejectedValue(
      new Error('db down')
    )

    await expect(getKvvAreasByPropertyCodes(['01801'])).rejects.toThrow(
      'db down'
    )
  })
})
