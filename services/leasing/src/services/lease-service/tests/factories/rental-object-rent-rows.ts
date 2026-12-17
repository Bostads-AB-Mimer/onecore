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
    rentalObjectCode: `R${sequence + 1000}`,
    rows: [RentRowFactory.build()],
  }))
