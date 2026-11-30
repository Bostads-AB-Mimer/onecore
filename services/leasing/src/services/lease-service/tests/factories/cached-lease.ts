import { Factory } from 'fishery'
import { LeaseStatus, LeaseType } from '@onecore/types'

import type { CachedLease } from '../../../../common/lease-cache'

/** A lease as kept in the lease cache: search result plus rent rows. */
export const CachedLeaseFactory = Factory.define<CachedLease>(
  ({ sequence }) => ({
    leaseId: `000-000-00-0000/${String(sequence).padStart(2, '0')}`,
    objectTypeCode: 'Bostad',
    leaseType: LeaseType.HousingContract,
    contacts: [
      {
        name: 'Test Testsson',
        contactCode: 'P0182914',
        email: null,
        phone: null,
        contactType: 'tenant' as const,
      },
    ],
    address: 'Testgatan 1',
    rentalObjectCode: null,
    postalCode: null,
    city: null,
    property: null,
    districtName: null,
    startDate: new Date('2024-01-01'),
    endDate: null,
    lastDebitDate: null,
    signedAt: new Date('2023-12-01'),
    status: LeaseStatus.Current,
    rentRows: [],
    tenantNationalIds: [],
  })
)
