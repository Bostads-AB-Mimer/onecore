import { Factory } from 'fishery'
import { leasing } from '@onecore/types'

export const RentRowFactory = Factory.define<leasing.v1.RentRow>(() => ({
  code: 'HYRAG',
  description: 'Hyra',
  yearlyAmount: 96000,
  vatRate: 0,
  fromDate: '2026-01-01',
  toDate: null,
  includedInRent: true,
}))

export const RentalObjectRentRowsFactory =
  Factory.define<leasing.v1.RentalObjectRentRows>(({ sequence }) => ({
    rentalObjectCode: `104-041-01-${String(sequence).padStart(4, '0')}`,
    rows: [RentRowFactory.build()],
  }))
