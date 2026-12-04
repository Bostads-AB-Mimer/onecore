import { WaitingListType, Contact } from '@onecore/types'
import { sub } from 'date-fns'

import { lease } from '../../factories'
import * as tenantLeaseAdapter from '../../../adapters/xpand/tenant-lease-adapter'
import { xpandDb } from '../../../adapters/xpand/xpandDb'

const { placeholderPhoneNumber } = jest.requireActual('@onecore/utilities')

jest.mock('knex', () => () => ({
  raw: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  from: jest.fn().mockReturnThis(),
  innerJoin: jest.fn().mockReturnThis(),
  leftJoin: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  whereIn: jest.fn().mockReturnThis(),
  whereRaw: jest.fn().mockReturnThis(),
  whereNotNull: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  orderByRaw: jest.fn().mockReturnThis(),
  // Like knex: runs the callback against the builder and keeps chaining.
  modify: jest.fn(function (
    this: unknown,
    callback: (builder: unknown) => void
  ) {
    callback(this)
    return this
  }),
  then: jest
    .fn()
    .mockImplementationOnce((callback) =>
      callback([
        {
          contactCode: 'P123456',
          firstName: 'Test ',
          lastName: 'Testman  ',
          fullName: 'Test Testman   ',
          nationalRegistrationNumber: '121212121212',
          birthDate: '1212-12-12',
          street: 'Gatvägen 12    ',
          postalCode: '12345 ',
          city: null,
          emailAddress: 'noreply@mimer.nu  ',
          keycmobj: '12345',
          contactKey: '_ADBAEC',
          queueName: 'Bilplats (intern)',
          queueTime: sub(new Date(), { days: 366 }),
          protectedIdentity: null,
          deceased: null,
          emigrated: null,
          noAdvertising: null,
        },
      ])
    )
    .mockImplementationOnce((callback) => {
      callback([
        {
          phoneNumber: '070123456 ',
          type: 'mobil  ',
          isMainNumber: true,
        },
      ])
    })
    .mockImplementationOnce((callback) => {
      callback([])
    }),
}))

let savedEnv: typeof process.env

beforeEach(() => {
  savedEnv = process.env
  process.env = { ...savedEnv }
  delete process.env.CONTACT_DETAILS__MODE
})

afterEach(() => {
  process.env = savedEnv
})

describe(tenantLeaseAdapter.getContactByContactCode, () => {
  it('returns a contact with trimmed string fields', async () => {
    const contact = await tenantLeaseAdapter.getContactByContactCode(
      'P123456',
      false
    )

    expect(contact).toStrictEqual({
      ok: true,
      data: {
        contactCode: 'P123456',
        contactKey: '_ADBAEC',
        firstName: 'Test',
        lastName: 'Testman',
        fullName: 'Test Testman',
        leaseIds: [],
        nationalRegistrationNumber: '121212121212',
        birthDate: '1212-12-12',
        address: {
          street: 'Gatvägen 12',
          street2: undefined,
          number: '',
          postalCode: '12345',
          city: null,
        },
        phoneNumbers: [
          {
            phoneNumber: 'redacted',
            type: 'mobil',
            isMainNumber: true,
          },
        ],
        specialAttention: false,
        emailAddress: 'redacted',
        isTenant: false,
        parkingSpaceWaitingList: {
          queuePoints: 366,
          queueTime: expect.any(Date),
          type: WaitingListType.ParkingSpace,
        },
        housingWaitingList: undefined,
        storageWaitingList: undefined,
        protectedIdentity: false,
        deceased: false,
        emigrated: false,
        noAdvertising: false,
      },
    })
  })
})

describe('isLeaseActive', () => {
  const futureDate = new Date()
  futureDate.setDate(futureDate.getDate() + 1)
  const pastDate = new Date()
  pastDate.setDate(pastDate.getDate() - 1)
  it('should return true if lease is active', () => {
    const activeLease = lease
      .params({
        leaseStartDate: new Date(),
        lastDebitDate: futureDate,
        terminationDate: undefined,
      })
      .build()

    expect(tenantLeaseAdapter.isLeaseActive(activeLease)).toBe(true)
  })
  it('should return true if lastDebitDate is today', () => {
    const activeLease = lease
      .params({
        leaseStartDate: pastDate,
        lastDebitDate: new Date(),
        terminationDate: undefined,
      })
      .build()

    expect(tenantLeaseAdapter.isLeaseActive(activeLease)).toBe(true)
  })
  it('should return false if lease if lastDebitDate is in the past', () => {
    const activeLease = lease
      .params({
        leaseStartDate: pastDate,
        lastDebitDate: pastDate,
        terminationDate: undefined,
      })
      .build()

    expect(tenantLeaseAdapter.isLeaseActive(activeLease)).toBe(false)
  })
  it('should return false if lease is terminated', () => {
    const terminatedLease = lease
      .params({
        leaseStartDate: pastDate,
        terminationDate: pastDate,
      })
      .build()

    expect(tenantLeaseAdapter.isLeaseActive(terminatedLease)).toBe(false)
  })
  it('should return false if lease is upcoming', () => {
    const upcomingLease = lease
      .params({
        leaseStartDate: futureDate,
        terminationDate: undefined,
      })
      .build()

    expect(tenantLeaseAdapter.isLeaseActive(upcomingLease)).toBe(false)
  })
})

describe('isLeaseUpcoming', () => {
  const futureDate = new Date()
  futureDate.setDate(futureDate.getDate() + 1)
  const pastDate = new Date()
  pastDate.setDate(pastDate.getDate() - 1)
  it('should return true if lease is upcoming', () => {
    const upcomingLease = lease
      .params({
        leaseStartDate: futureDate,
      })
      .build()

    expect(tenantLeaseAdapter.isLeaseUpcoming(upcomingLease)).toBe(true)
  })
  it('should return false if lease is active', () => {
    const activeLease = lease
      .params({
        leaseStartDate: pastDate,
      })
      .build()

    expect(tenantLeaseAdapter.isLeaseUpcoming(activeLease)).toBe(false)
  })
})

describe('isLeaseTerminated', () => {
  const futureDate = new Date()
  futureDate.setDate(futureDate.getDate() + 1)
  const pastDate = new Date()
  pastDate.setDate(pastDate.getDate() - 1)
  it('should return true if lease is terminated', () => {
    const terminatedLease = lease
      .params({
        leaseStartDate: pastDate,
        terminationDate: pastDate,
      })
      .build()

    expect(tenantLeaseAdapter.isLeaseTerminated(terminatedLease)).toBe(true)
  })
  it('should return false if lease is active', () => {
    const activeLease = lease
      .params({
        leaseStartDate: pastDate,
        terminationDate: undefined,
      })
      .build()

    expect(tenantLeaseAdapter.isLeaseTerminated(activeLease)).toBe(false)
  })
})

const buildRow = (overrides = {}) => ({
  contactCode: 'P123456',
  contactKey: '_ADBAEC',
  firstName: 'Test',
  lastName: 'Testman',
  fullName: 'Test Testman',
  nationalRegistrationNumber: '121212121212',
  birthDate: '1212-12-12',
  street: 'Gatvägen 12',
  street2: undefined,
  postalCode: '12345',
  city: 'Test City',
  emailAddress: 'noreply@mimer.nu',
  protectedIdentity: null,
  deceased: null,
  emigrated: null,
  noAdvertising: null,
  specialAttention: null,
  ...overrides,
})

describe('transformFromDbContact', () => {
  it('should handle protected identity correctly', () => {
    const rows = [
      {
        contactCode: 'P123456',
        contactKey: '_ADBAEC',
        firstName: 'Test',
        lastName: 'Testman',
        fullName: 'Test Testman',
        nationalRegistrationNumber: '121212121212',
        birthDate: '1212-12-12',
        street: 'Gatvägen 12',
        postalCode: '12345',
        city: 'Test City',
        emailAddress: 'noreply@mimer.nu',
        protectedIdentity: true,
      },
    ]
    const phoneNumbers: {
      phoneNumber: string
      type: string
      isMainNumber: number
    }[] = []
    const leaseIds: string[] = []

    const contact: Contact = tenantLeaseAdapter.transformFromDbContact(
      rows,
      phoneNumbers,
      leaseIds,
      false
    )

    expect(contact.firstName).toBeUndefined()
    expect(contact.lastName).toBeUndefined()
    expect(contact.fullName).toBeUndefined()
    expect(contact.nationalRegistrationNumber).toBeUndefined()
    expect(contact.birthDate).toBeUndefined()
  })

  it('should handle special attention correctly', () => {
    const rows = [
      {
        contactCode: 'P123456',
        contactKey: '_ADBAEC',
        firstName: 'Test',
        lastName: 'Testman',
        fullName: 'Test Testman',
        nationalRegistrationNumber: '121212121212',
        birthDate: '1212-12-12',
        street: 'Gatvägen 12',
        postalCode: '12345',
        city: 'Test City',
        emailAddress: 'noreply@mimer.nu',
        protectedIdentity: false,
        specialAttention: '2025-01-01',
      },
    ]
    const phoneNumbers: {
      phoneNumber: string
      type: string
      isMainNumber: number
    }[] = []
    const leaseIds: string[] = []

    const contact: Contact = tenantLeaseAdapter.transformFromDbContact(
      rows,
      phoneNumbers,
      leaseIds,
      false
    )

    expect(contact.specialAttention).toBe(true)
  })

  it('deceased is false when db value is null', () => {
    const contact = tenantLeaseAdapter.transformFromDbContact(
      [buildRow({ deceased: null })],
      [],
      [],
      false
    )
    expect(contact.deceased).toBe(false)
  })

  it('deceased is true when db value is non-null', () => {
    const contact = tenantLeaseAdapter.transformFromDbContact(
      [buildRow({ deceased: '2024-01-01' })],
      [],
      [],
      false
    )
    expect(contact.deceased).toBe(true)
  })

  it('emigrated is false when db value is null', () => {
    const contact = tenantLeaseAdapter.transformFromDbContact(
      [buildRow({ emigrated: null })],
      [],
      [],
      false
    )
    expect(contact.emigrated).toBe(false)
  })

  it('emigrated is true when db value is non-null', () => {
    const contact = tenantLeaseAdapter.transformFromDbContact(
      [buildRow({ emigrated: '2024-01-01' })],
      [],
      [],
      false
    )
    expect(contact.emigrated).toBe(true)
  })

  it('noAdvertising is false when db value is null', () => {
    const contact = tenantLeaseAdapter.transformFromDbContact(
      [buildRow({ noAdvertising: null })],
      [],
      [],
      false
    )
    expect(contact.noAdvertising).toBe(false)
  })

  it('noAdvertising is false when db value is 0', () => {
    const contact = tenantLeaseAdapter.transformFromDbContact(
      [buildRow({ noAdvertising: 0 })],
      [],
      [],
      false
    )
    expect(contact.noAdvertising).toBe(false)
  })

  it('noAdvertising is true when db value is non-zero', () => {
    const contact = tenantLeaseAdapter.transformFromDbContact(
      [buildRow({ noAdvertising: 1 })],
      [],
      [],
      false
    )
    expect(contact.noAdvertising).toBe(true)
  })

  it('maps street2 from db row', () => {
    const contact = tenantLeaseAdapter.transformFromDbContact(
      [buildRow({ street2: 'c/o Någon' })],
      [],
      [],
      false
    )
    expect(contact.address?.street2).toBe('c/o Någon')
  })

  it('street2 is undefined when db value is undefined', () => {
    const contact = tenantLeaseAdapter.transformFromDbContact(
      [buildRow({ street2: undefined })],
      [],
      [],
      false
    )
    expect(contact.address?.street2).toBeUndefined()
  })

  describe('contact details mode', () => {
    const phoneRow = {
      phoneNumber: '070-000 00 00',
      type: 'mobil',
      isMainNumber: true,
    }

    it('placeholder mode gives a placeholder email and phone from the contact code', () => {
      process.env.CONTACT_DETAILS__MODE = 'placeholder'
      const contact = tenantLeaseAdapter.transformFromDbContact(
        [buildRow()],
        [phoneRow],
        [],
        false
      )
      expect(contact.emailAddress).toBe('redacted+P123456@example.invalid')
      expect(contact.phoneNumbers).toStrictEqual([
        {
          phoneNumber: placeholderPhoneNumber('P123456'),
          type: 'mobil',
          isMainNumber: true,
        },
      ])
    })

    it('placeholder mode leaves email undefined and phones empty when Xpand has none', () => {
      process.env.CONTACT_DETAILS__MODE = 'placeholder'
      const contact = tenantLeaseAdapter.transformFromDbContact(
        [buildRow({ emailAddress: null })],
        [],
        [],
        false
      )
      expect(contact.emailAddress).toBeUndefined()
      expect(contact.phoneNumbers).toStrictEqual([])
    })

    it('real mode gives the email and phones from Xpand', () => {
      process.env.CONTACT_DETAILS__MODE = 'real'
      process.env.NODE_ENV = 'test'
      const contact = tenantLeaseAdapter.transformFromDbContact(
        [buildRow()],
        [phoneRow],
        [],
        false
      )
      expect(contact.emailAddress).toBe('noreply@mimer.nu')
      expect(contact.phoneNumbers).toStrictEqual([phoneRow])
    })

    it('real mode hides the email of a protected identity and keeps phones', () => {
      process.env.CONTACT_DETAILS__MODE = 'real'
      process.env.NODE_ENV = 'test'
      const contact = tenantLeaseAdapter.transformFromDbContact(
        [buildRow({ protectedIdentity: 1 })],
        [phoneRow],
        [],
        false
      )
      expect(contact.emailAddress).toBeUndefined()
      expect(contact.phoneNumbers).toStrictEqual([phoneRow])
    })

    it('placeholder mode redacts email and phones of a protected identity', () => {
      process.env.CONTACT_DETAILS__MODE = 'placeholder'
      const contact = tenantLeaseAdapter.transformFromDbContact(
        [buildRow({ protectedIdentity: 1 })],
        [phoneRow],
        [],
        false
      )
      expect(contact.emailAddress).toBe('redacted')
      expect(contact.phoneNumbers).toStrictEqual([
        { phoneNumber: 'redacted', type: 'mobil', isMainNumber: true },
      ])
    })

    it('unset mode in production gives the email and phones from Xpand', () => {
      process.env.NODE_ENV = 'production'
      const contact = tenantLeaseAdapter.transformFromDbContact(
        [buildRow()],
        [phoneRow],
        [],
        false
      )
      expect(contact.emailAddress).toBe('noreply@mimer.nu')
      expect(contact.phoneNumbers).toStrictEqual([phoneRow])
    })
  })
})

describe(tenantLeaseAdapter.getContacts, () => {
  it('placeholder mode gives a placeholder email and phone from the contact code', async () => {
    process.env.CONTACT_DETAILS__MODE = 'placeholder'
    ;(xpandDb as unknown as { then: jest.Mock }).then
      .mockReset()
      .mockImplementationOnce((callback: (rows: unknown[]) => unknown) =>
        callback([
          buildRow({ phoneNumber: '070-000 00 00', keycmobj: '12345' }),
        ])
      )

    const contacts = await tenantLeaseAdapter.getContacts(['P123456'])

    expect(contacts).toHaveLength(1)
    expect(contacts[0].emailAddress).toBe('redacted+P123456@example.invalid')
    expect(contacts[0].phoneNumbers).toStrictEqual([
      {
        phoneNumber: placeholderPhoneNumber('P123456'),
        type: '',
        isMainNumber: true,
      },
    ])
  })
})

describe(tenantLeaseAdapter.getContactsDataBySearchQuery, () => {
  const mockedDb = xpandDb as unknown as {
    then: jest.Mock
    raw: jest.Mock
    where: jest.Mock
    whereRaw: jest.Mock
  }

  it('returns each hit with its roles as booleans', async () => {
    mockedDb.then
      .mockReset()
      .mockImplementationOnce((callback: (rows: unknown[]) => unknown) =>
        callback([
          {
            contactCode: 'P123456',
            fullName: 'Anna Andersson',
            isTenant: 1,
            isParkingSpaceApplicant: 0,
            protectedIdentity: null,
          },
          {
            contactCode: 'P654321',
            fullName: 'Anna Berg',
            isTenant: 0,
            isParkingSpaceApplicant: 1,
            protectedIdentity: null,
          },
        ])
      )

    const result = await tenantLeaseAdapter.getContactsDataBySearchQuery('anna')

    expect(result).toEqual({
      ok: true,
      data: [
        {
          contactCode: 'P123456',
          fullName: 'Anna Andersson',
          protectedIdentity: false,
          isTenant: true,
          isParkingSpaceApplicant: false,
        },
        {
          contactCode: 'P654321',
          fullName: 'Anna Berg',
          protectedIdentity: false,
          isTenant: false,
          isParkingSpaceApplicant: true,
        },
      ],
    })
  })

  it('returns the national registration number from a phone number search', async () => {
    mockedDb.then
      .mockReset()
      .mockImplementationOnce((callback: (rows: unknown[]) => unknown) =>
        callback([
          {
            contactCode: 'P123456',
            fullName: 'Anna Andersson',
            isTenant: 1,
            isParkingSpaceApplicant: 0,
            protectedIdentity: null,
            nationalRegistrationNumber: '199001011234',
          },
          {
            contactCode: 'P654321',
            fullName: null,
            isTenant: 0,
            isParkingSpaceApplicant: 0,
            protectedIdentity: null,
            nationalRegistrationNumber: null,
          },
        ])
      )

    const result =
      await tenantLeaseAdapter.getContactsDataBySearchQuery('0701234567')

    expect(result).toEqual({
      ok: true,
      data: [
        {
          contactCode: 'P123456',
          fullName: 'Anna Andersson',
          protectedIdentity: false,
          isTenant: true,
          isParkingSpaceApplicant: false,
          nationalRegistrationNumber: '199001011234',
        },
        // A NULL name or number in Xpand must not break the hit.
        {
          contactCode: 'P654321',
          fullName: '',
          protectedIdentity: false,
          isTenant: false,
          isParkingSpaceApplicant: false,
        },
      ],
    })
  })

  it('hides the name and national registration number of a protected identity', async () => {
    mockedDb.then
      .mockReset()
      .mockImplementationOnce((callback: (rows: unknown[]) => unknown) =>
        callback([
          {
            contactCode: 'P123456',
            fullName: 'Anna Andersson',
            isTenant: 1,
            isParkingSpaceApplicant: 0,
            nationalRegistrationNumber: '199001011234',
            // lagsokt is set (not NULL) for a protected identity.
            protectedIdentity: '1',
          },
        ])
      )

    const result =
      await tenantLeaseAdapter.getContactsDataBySearchQuery('0701234567')

    expect(result).toEqual({
      ok: true,
      data: [
        {
          contactCode: 'P123456',
          fullName: '',
          protectedIdentity: true,
          isTenant: true,
          isParkingSpaceApplicant: false,
        },
      ],
    })
  })

  it('escapes LIKE wildcards and leaves out deleted contacts in an email search', async () => {
    mockedDb.where.mockClear()
    mockedDb.whereRaw.mockClear()
    mockedDb.then
      .mockReset()
      .mockImplementationOnce((callback: (rows: unknown[]) => unknown) =>
        callback([])
      )

    await tenantLeaseAdapter.getContactsDataBySearchQuery('anna_b%@x.se')

    expect(mockedDb.whereRaw).toHaveBeenCalledWith(
      "cmemlben LIKE ? ESCAPE '\\'",
      ['anna\\_b\\%@x.se%']
    )
    expect(mockedDb.where).toHaveBeenCalledWith('cmctc.deletemark', '=', '0')
  })

  it('binds the lease holder type and parking space queue as parameters', async () => {
    mockedDb.raw.mockClear()
    mockedDb.then
      .mockReset()
      .mockImplementationOnce((callback: (rows: unknown[]) => unknown) =>
        callback([])
      )

    await tenantLeaseAdapter.getContactsDataBySearchQuery('anna')

    expect(mockedDb.raw).toHaveBeenCalledWith(
      expect.stringContaining('FROM hyavk'),
      ['INNEHAVARE', '1', expect.any(Date), 'balgh']
    )
    expect(mockedDb.raw).toHaveBeenCalledWith(
      expect.stringContaining('FROM bkqte'),
      ['Bilplats (intern)']
    )
  })

  it('counts only current or upcoming housing leases as tenant', async () => {
    // The customer page shows "Hyresgäst" only for those, so the search must
    // not flag ended, annulled, template or parking-only leases.
    mockedDb.raw.mockClear()
    mockedDb.then
      .mockReset()
      .mockImplementationOnce((callback: (rows: unknown[]) => unknown) =>
        callback([])
      )

    await tenantLeaseAdapter.getContactsDataBySearchQuery('anna')

    const [tenantSql, [, , today]] = mockedDb.raw.mock.calls.find(
      ([sql]: [string]) => sql.includes('as isTenant')
    )
    expect(tenantSql).toContain('hyobj.deletemark = 0')
    expect(tenantSql).toContain('hyobj.keyhyobt <> ?')
    expect(tenantSql).toContain('hyobj.makuldatum IS NULL')
    expect(tenantSql).toContain(
      '(hyobj.sistadeb IS NULL OR hyobj.sistadeb >= ?)'
    )
    expect(tenantSql).toContain('hykop.ordning = 1')
    expect(tenantSql).toContain('cmobj.keycmobt = ?')
    // Compared from the start of today, so a lease ending today still counts.
    expect((today as Date).getHours()).toBe(0)
  })

  it('returns internal-error when the query fails', async () => {
    mockedDb.then.mockReset().mockImplementationOnce(() => {
      throw new Error('connection lost')
    })

    const result = await tenantLeaseAdapter.getContactsDataBySearchQuery('anna')

    expect(result).toEqual({ ok: false, err: 'internal-error' })
  })
})
