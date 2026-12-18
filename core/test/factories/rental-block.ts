import { Factory } from 'fishery'

import { components } from '../../src/adapters/property-base-adapter/generated/api-types'

type RentalBlockWithRentalObject =
  components['schemas']['RentalBlockWithRentalObject']

type RentalBlock = {
  id: string
  blockReasonId: string
  blockReason: string
  fromDate: string
  toDate: string | null
  amount: number | null
}

export const RentalBlockFactory = Factory.define<RentalBlock>(
  ({ sequence }) => ({
    id: `block-${sequence}`,
    blockReasonId: `reason-${sequence}`,
    blockReason: 'Underhållsarbete',
    fromDate: '2024-01-01T00:00:00Z',
    toDate: '2024-12-31T23:59:59Z',
    amount: 1000,
  })
)

export const RentalBlockWithRentalObjectFactory =
  Factory.define<RentalBlockWithRentalObject>(({ sequence }) => ({
    id: `block-${sequence}`,
    blockReasonId: `reason-${sequence}`,
    blockReason: 'Underhållsarbete',
    fromDate: '2024-01-01T00:00:00Z',
    toDate: null,
    amount: 1000,
    distrikt: 'Mitt',
    rentalObject: {
      code: `0${sequence}`,
      name: `Lägenhet ${sequence}`,
      category: 'Bostad',
      address: `Testgatan ${sequence}`,
      rentalId: `705-001-01-${sequence}`,
      residenceId: `residence-${sequence}`,
      yearlyRent: 96000,
      type: '3 rum och kök',
    },
    building: { code: '705-001', name: 'Testhuset' },
    property: { code: '705', name: 'Testfastigheten 1' },
  }))
