import {
  findAccountConfiguration,
  matchesAccountConfiguration,
} from '@src/common/adapters/tenfast/account-configuration'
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

describe(findAccountConfiguration, () => {
  const wanted = { categoryCode: 'Intäkter', debitType: 'HYRA' }

  it('returns the matching configuration', () => {
    // Arrange
    const rentalLoss = TenfastAccountConfigurationFactory.build({
      debitType: 'Hyresbortfall',
    })
    const income = TenfastAccountConfigurationFactory.build({
      accountNr: 3099,
      debitType: 'Hyra',
    })

    // Act
    const result = findAccountConfiguration([rentalLoss, income], wanted)

    // Assert
    expect(result).toEqual({ ok: true, data: income })
  })

  it('returns the first match when all matches have the same account', () => {
    // Arrange
    const configurations = ['Hyra', 'HYRA'].map((debitType) =>
      TenfastAccountConfigurationFactory.build({ accountNr: 3099, debitType })
    )

    // Act
    const result = findAccountConfiguration(configurations, wanted)

    // Assert
    expect(result).toEqual({ ok: true, data: configurations[0] })
  })

  it('returns conflicting-accounts when the matches have different accounts', () => {
    // Arrange
    const configurations = [3099, 3011].map((accountNr) =>
      TenfastAccountConfigurationFactory.build({ accountNr })
    )

    // Act
    const result = findAccountConfiguration(configurations, wanted)

    // Assert
    expect(result).toEqual({ ok: false, err: 'conflicting-accounts' })
  })

  it.each([[[]], [undefined]])(
    'returns not-found when the configurations are %p',
    (configurations) => {
      // Act
      const result = findAccountConfiguration(configurations, wanted)

      // Assert
      expect(result).toEqual({ ok: false, err: 'not-found' })
    }
  )
})
