import { WaitingListType } from '@onecore/types'
import { describe, expect, it } from 'vitest'

import { getContactSearchRoles, getTenantRoles } from './classification'

describe('getContactSearchRoles', () => {
  it('shows a tenant who is also in the parking space queue', () => {
    expect(
      getContactSearchRoles({ isTenant: true, isParkingSpaceApplicant: true })
    ).toBe('Hyresgäst, Sökande')
  })

  it('shows only the roles the contact has', () => {
    expect(
      getContactSearchRoles({ isTenant: false, isParkingSpaceApplicant: true })
    ).toBe('Sökande')
  })

  it('shows a dash for a contact without roles', () => {
    expect(
      getContactSearchRoles({ isTenant: false, isParkingSpaceApplicant: false })
    ).toBe('-')
  })
})

describe('getTenantRoles', () => {
  it('keeps the labels of the customer page', () => {
    expect(
      getTenantRoles(
        {
          isTenant: true,
          parkingSpaceWaitingList: {
            queueTime: '2024-01-01',
            queuePoints: 10,
            type: WaitingListType.ParkingSpace,
          },
        },
        { isSubletTenant: true }
      )
    ).toBe('Hyresgäst, Andrahandshyresgäst, Sökande')
  })
})
