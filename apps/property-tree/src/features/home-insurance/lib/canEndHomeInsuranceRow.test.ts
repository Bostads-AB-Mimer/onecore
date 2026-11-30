import { describe, expect, it } from 'vitest'

import { LeaseStatus } from '@/entities/lease/lib/status'

import { canEndHomeInsuranceRow } from './canEndHomeInsuranceRow'

const insurance = {
  isHomeInsurance: true,
  amount: 92,
  leaseStatus: LeaseStatus.Current,
}

describe('canEndHomeInsuranceRow', () => {
  it('allows a billing home insurance row on a current or upcoming lease', () => {
    expect(canEndHomeInsuranceRow(insurance)).toBe(true)
    expect(
      canEndHomeInsuranceRow({
        ...insurance,
        leaseStatus: LeaseStatus.Upcoming,
      })
    ).toBe(true)
  })

  it('refuses a row that is not home insurance', () => {
    expect(
      canEndHomeInsuranceRow({ ...insurance, isHomeInsurance: false })
    ).toBe(false)
  })

  it('refuses a refund row with a negative amount', () => {
    expect(canEndHomeInsuranceRow({ ...insurance, amount: -92 })).toBe(false)
  })

  it('refuses a row on an ended lease', () => {
    expect(
      canEndHomeInsuranceRow({ ...insurance, leaseStatus: LeaseStatus.Ended })
    ).toBe(false)
  })
})
