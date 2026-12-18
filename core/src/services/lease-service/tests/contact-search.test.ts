import { leasing } from '@onecore/types'

import * as factory from '../../../../test/factories'
import {
  addAddressesToSearchHits,
  ContactSearchDeps,
} from '../helpers/contact-search'

const hit = (
  contactCode: string,
  overrides: Partial<leasing.v1.ContactSearchHit> = {}
): leasing.v1.ContactSearchHit => ({
  contactCode,
  fullName: 'Test Testsson',
  protectedIdentity: false,
  isTenant: true,
  isParkingSpaceApplicant: false,
  ...overrides,
})

const contactsReturning = (
  getByContactCodeBatch: ContactSearchDeps['contacts']['getByContactCodeBatch']
): ContactSearchDeps['contacts'] => ({ getByContactCodeBatch })

describe(addAddressesToSearchHits, () => {
  it('adds the address from the contacts service to each hit', async () => {
    const getByContactCodeBatch = jest.fn().mockResolvedValue({
      ok: true,
      data: [factory.contactsServiceContact.build({ contactCode: 'P1' })],
    })

    const result = await addAddressesToSearchHits([hit('P1')], {
      contacts: contactsReturning(getByContactCodeBatch),
    })

    expect(getByContactCodeBatch).toHaveBeenCalledWith(['P1'], {
      includeAddress: true,
    })
    expect(result).toEqual([
      {
        ...hit('P1'),
        address: {
          street: 'Testgatan 1',
          postalCode: '72345',
          city: 'Västerås',
        },
      },
    ])
  })

  it('fetches all hits in one batch and matches codes like Xpand does', async () => {
    const getByContactCodeBatch = jest.fn().mockResolvedValue({
      ok: true,
      data: [
        factory.contactsServiceContact.build({ contactCode: 'P1' }),
        factory.contactsServiceContact.build({ contactCode: 'P2' }),
      ],
    })

    // Xpand codes are space-padded and compared ignoring case.
    const result = await addAddressesToSearchHits([hit('p1  '), hit('P2')], {
      contacts: contactsReturning(getByContactCodeBatch),
    })

    expect(getByContactCodeBatch).toHaveBeenCalledTimes(1)
    expect(getByContactCodeBatch).toHaveBeenCalledWith(
      ['p1', 'P2'],
      expect.anything()
    )
    expect(result.map((r) => r.address?.city)).toEqual(['Västerås', 'Västerås'])
  })

  it('keeps the national registration number from a phone number search', async () => {
    const getByContactCodeBatch = jest.fn().mockResolvedValue({
      ok: true,
      data: [factory.contactsServiceContact.build({ contactCode: 'P1' })],
    })

    const [result] = await addAddressesToSearchHits(
      [hit('P1', { nationalRegistrationNumber: '199001011234' })],
      { contacts: contactsReturning(getByContactCodeBatch) }
    )

    expect(result.nationalRegistrationNumber).toBe('199001011234')
  })

  it('never shows the address of a protected identity', async () => {
    const getByContactCodeBatch = jest.fn().mockResolvedValue({
      ok: true,
      // Even if the contacts service returned an address, core withholds it.
      data: [
        factory.contactsServiceContact.build({
          contactCode: 'P1',
          protectedIdentity: true,
        }),
      ],
    })

    const [result] = await addAddressesToSearchHits([hit('P1')], {
      contacts: contactsReturning(getByContactCodeBatch),
    })

    expect(result.address).toBeNull()
  })

  it('withholds the address when only the search hit is marked as protected', async () => {
    // Arrange
    const getByContactCodeBatch = jest.fn().mockResolvedValue({
      ok: true,
      data: [
        factory.contactsServiceContact.build({
          contactCode: 'P1',
          protectedIdentity: false,
        }),
      ],
    })

    // Act
    const [result] = await addAddressesToSearchHits(
      [hit('P1', { fullName: '', protectedIdentity: true })],
      { contacts: contactsReturning(getByContactCodeBatch) }
    )

    // Assert
    expect(result.address).toBeNull()
  })

  it('returns null for a contact without an address', async () => {
    const getByContactCodeBatch = jest.fn().mockResolvedValue({
      ok: true,
      data: [
        factory.contactsServiceContact.build({
          contactCode: 'P1',
          addresses: [],
        }),
      ],
    })

    const [result] = await addAddressesToSearchHits([hit('P1')], {
      contacts: contactsReturning(getByContactCodeBatch),
    })

    expect(result.address).toBeNull()
  })

  it('returns the hits without addresses when the contacts service fails', async () => {
    const getByContactCodeBatch = jest
      .fn()
      .mockResolvedValue({ ok: false, err: 'unknown', statusCode: 503 })

    const result = await addAddressesToSearchHits([hit('P1'), hit('P2')], {
      contacts: contactsReturning(getByContactCodeBatch),
    })

    expect(result).toEqual([
      { ...hit('P1'), address: null },
      { ...hit('P2'), address: null },
    ])
  })

  it('returns the hits without addresses when the contacts call throws', async () => {
    const getByContactCodeBatch = jest
      .fn()
      .mockRejectedValue(new Error('socket hang up'))

    const result = await addAddressesToSearchHits([hit('P1')], {
      contacts: contactsReturning(getByContactCodeBatch),
    })

    expect(result).toEqual([{ ...hit('P1'), address: null }])
  })

  it('does not call the contacts service when there are no hits', async () => {
    const getByContactCodeBatch = jest.fn()

    const result = await addAddressesToSearchHits([], {
      contacts: contactsReturning(getByContactCodeBatch),
    })

    expect(result).toEqual([])
    expect(getByContactCodeBatch).not.toHaveBeenCalled()
  })
})
