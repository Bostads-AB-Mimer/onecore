import { logger } from '@onecore/utilities'
import { ContactLookup } from '../sync-invoice-recipient'
import { withProtectedIdentityDetails } from '../protected-identity-details'
import * as factory from '../../../../test/factories'

const makeContactsStub = (
  result: Awaited<ReturnType<ContactLookup['getByContactCode']>>
): ContactLookup => ({
  getByContactCode: jest.fn().mockResolvedValue(result),
})

// A legacy leasing record of a protected identity: leasing leaves the
// identity fields out, so at runtime they are undefined despite the type.
// Its e-mail is 'redacted' as leasing sends it when CONTACT_DETAILS__MODE is
// not 'real', so a test can tell leasing's value from the contacts service's.
const redactedLegacy = (protectedIdentity: boolean) => ({
  contactCode: 'P158769',
  protectedIdentity,
  firstName: undefined as unknown as string,
  lastName: undefined as unknown as string,
  fullName: undefined as unknown as string,
  nationalRegistrationNumber: undefined as unknown as string,
  birthDate: undefined as unknown as Date,
  emailAddress: 'redacted',
  isTenant: true,
})

describe('withProtectedIdentityDetails', () => {
  afterEach(() => jest.restoreAllMocks())

  it('leaves an unprotected contact alone without calling the contacts service', async () => {
    const contacts = makeContactsStub({ ok: false, err: 'unknown' })
    const legacy = redactedLegacy(false)

    expect(await withProtectedIdentityDetails(contacts, legacy)).toBe(legacy)
    expect(contacts.getByContactCode).not.toHaveBeenCalled()
  })

  it('fills in the identity of a protected contact the contacts service shows', async () => {
    const contact = factory.contactsServiceContact.build({
      contactCode: 'P158769',
      protectedIdentity: true,
    })
    const contacts = makeContactsStub({ ok: true, data: contact })

    const result = await withProtectedIdentityDetails(
      contacts,
      redactedLegacy(true)
    )

    expect(contacts.getByContactCode).toHaveBeenCalledWith('P158769')
    expect(result).toEqual({
      contactCode: 'P158769',
      protectedIdentity: true,
      isTenant: true,
      firstName: 'Test',
      lastName: 'Testsson',
      fullName: 'Test Testsson',
      nationalRegistrationNumber: '199001011234',
      birthDate: new Date('1990-01-01'),
      emailAddress: 'test@example.com',
      protectedIdentityDetails: 'shown',
    })
  })

  it('fills in the primary e-mail address of a protected contact the contacts service shows', async () => {
    // Arrange
    const contact = factory.contactsServiceContact.build({
      protectedIdentity: true,
      communication: {
        phoneNumbers: [],
        emailAddresses: [
          { emailAddress: 'other@example.com', type: 'work', isPrimary: false },
          {
            emailAddress: 'primary@example.com',
            type: 'private',
            isPrimary: true,
          },
        ],
        specialAttention: false,
      },
    })

    // Act
    const result = await withProtectedIdentityDetails(
      makeContactsStub({ ok: true, data: contact }),
      redactedLegacy(true)
    )

    // Assert
    expect(result.emailAddress).toBe('primary@example.com')
  })

  it('fills in the first e-mail address when none is primary', async () => {
    // Arrange
    const contact = factory.contactsServiceContact.build({
      protectedIdentity: true,
      communication: {
        phoneNumbers: [],
        emailAddresses: [
          { emailAddress: 'first@example.com', type: 'work', isPrimary: false },
          {
            emailAddress: 'second@example.com',
            type: 'private',
            isPrimary: false,
          },
        ],
        specialAttention: false,
      },
    })

    // Act
    const result = await withProtectedIdentityDetails(
      makeContactsStub({ ok: true, data: contact }),
      redactedLegacy(true)
    )

    // Assert
    expect(result.emailAddress).toBe('first@example.com')
  })

  it('shows no e-mail address when the contacts service has none', async () => {
    // Arrange
    const contact = factory.contactsServiceContact.build({
      protectedIdentity: true,
      communication: {
        phoneNumbers: [],
        emailAddresses: [],
        specialAttention: false,
      },
    })

    // Act
    const result = await withProtectedIdentityDetails(
      makeContactsStub({ ok: true, data: contact }),
      redactedLegacy(true)
    )

    // Assert
    expect(result.emailAddress).toBeUndefined()
    expect(result.protectedIdentityDetails).toBe('shown')
  })

  it('marks the details withheld when the contacts service redacts the contact too', async () => {
    const contact = factory.contactsServiceContact.build({
      protectedIdentity: true,
      personal: {
        firstName: 'redacted',
        lastName: 'redacted',
        fullName: 'redacted',
        nationalId: 'redacted',
        birthDate: 'redacted',
      },
    })
    const legacy = redactedLegacy(true)

    const result = await withProtectedIdentityDetails(
      makeContactsStub({ ok: true, data: contact }),
      legacy
    )

    expect(result).toEqual({ ...legacy, protectedIdentityDetails: 'withheld' })
    // The contact has test@example.com; leasing's value must stay.
    expect(result.emailAddress).toBe('redacted')
  })

  it('fails closed and logs one error when the contacts service fails', async () => {
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => {})
    const legacy = redactedLegacy(true)

    const result = await withProtectedIdentityDetails(
      makeContactsStub({ ok: false, err: 'unknown' }),
      legacy
    )

    expect(result).toEqual({
      ...legacy,
      protectedIdentityDetails: 'unavailable',
    })
    expect(result.emailAddress).toBe('redacted')
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it('fails closed and logs one error when the contacts lookup throws', async () => {
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => {})
    const legacy = redactedLegacy(true)
    const contacts: ContactLookup = {
      getByContactCode: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    }

    expect(await withProtectedIdentityDetails(contacts, legacy)).toEqual({
      ...legacy,
      protectedIdentityDetails: 'unavailable',
    })
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it('fails closed with a warning, not an error, when the contacts service has no such contact', async () => {
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => {})
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {})
    const legacy = redactedLegacy(true)

    expect(
      await withProtectedIdentityDetails(
        makeContactsStub({ ok: false, err: 'not-found' }),
        legacy
      )
    ).toEqual({ ...legacy, protectedIdentityDetails: 'unavailable' })
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy).not.toHaveBeenCalled()
  })
})
