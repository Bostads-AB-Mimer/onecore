import { matchesAccountConfiguration } from '@src/common/adapters/tenfast/account-configuration'
import { TenfastAccountConfigurationFactory } from '@test/factories'

describe(matchesAccountConfiguration, () => {
  it.each([
    ['Intäkter', 'HYRA'],
    ['Intäkter', 'Hyra'],
    ['intäkter', 'hyra'],
    ['INTÄKTER', 'HYRA'],
    [' Intäkter ', ' Hyra '],
  ])(
    'matches category "%s" with debit type "%s"',
    (categoryCode, debitType) => {
      // Arrange
      const configuration = TenfastAccountConfigurationFactory.build({
        categoryCode,
        debitType,
      })

      // Act
      const matches = matchesAccountConfiguration(configuration, {
        categoryCode: 'Intäkter',
        debitType: 'HYRA',
      })

      // Assert
      expect(matches).toBe(true)
    }
  )

  it.each([
    ['', ''],
    ['Intäkter', 'Hyresbortfall'],
    ['Utgående moms', 'hyra'],
  ])(
    'does not match category "%s" with debit type "%s"',
    (categoryCode, debitType) => {
      // Arrange
      const configuration = TenfastAccountConfigurationFactory.build({
        categoryCode,
        debitType,
      })

      // Act
      const matches = matchesAccountConfiguration(configuration, {
        categoryCode: 'Intäkter',
        debitType: 'HYRA',
      })

      // Assert
      expect(matches).toBe(false)
    }
  )
})
