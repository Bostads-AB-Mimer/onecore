import assert from 'node:assert'
import nock from 'nock'
import config from '../../../common/config'
import * as leasingAdapter from '../../leasing-adapter'

import * as factory from '../../../../test/factories'

describe('rental-objects adapter', () => {
  describe(leasingAdapter.getParkingSpaceByCode, () => {
    it('returns the parking space on 200', async () => {
      // Arrange
      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'P-1',
      })
      nock(config.tenantsLeasesService.url)
        .get('/parking-spaces/by-code/P-1')
        .reply(200, { content: parkingSpace })

      // Act
      const result = await leasingAdapter.getParkingSpaceByCode('P-1')

      // Assert
      assert(result.ok)
      expect(result.data.rentalObjectCode).toBe('P-1')
    })

    it.each([
      [404, 'not-found'],
      [503, 'unavailable'],
      [500, 'unknown'],
    ] as const)('maps %i to %s', async (status, err) => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .get('/parking-spaces/by-code/P-1')
        .reply(status, { error: 'whatever' })

      // Act
      const result = await leasingAdapter.getParkingSpaceByCode('P-1')

      // Assert
      assert(!result.ok)
      expect(result.err).toBe(err)
    })
  })

  describe(leasingAdapter.getRentalObjectAvailabilityByCode, () => {
    it('should return availability info when rentalObjectCode exists', async () => {
      //Arrange
      const availabilityInfo = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: '123-456-789',
      })

      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/123-456-789\/availability/)
        .reply(200, { content: availabilityInfo })

      //Act
      const result =
        await leasingAdapter.getRentalObjectAvailabilityByCode('123-456-789')
      assert(result.ok)

      //Assert
      expect(result.data).toEqual(
        expect.objectContaining({ rentalObjectCode: '123-456-789' })
      )
    })

    it('sends rentAt as a query parameter', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .get('/rental-objects/by-code/123-456-789/availability')
        .query({ rentAt: '2100-01-16' })
        .reply(200, {
          content: factory.rentalObjectAvailabilityInfo.build({
            rentalObjectCode: '123-456-789',
          }),
        })

      // Act
      const result = await leasingAdapter.getRentalObjectAvailabilityByCode(
        '123-456-789',
        '2100-01-16'
      )

      // Assert
      expect(result.ok).toBe(true)
    })

    it('should return invalid-rent-at when leasing answers 400', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/123\/availability/)
        .reply(400, { error: 'invalid-rent-at' })

      // Act
      const result = await leasingAdapter.getRentalObjectAvailabilityByCode(
        '123',
        'not-a-day'
      )

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('invalid-rent-at')
    })

    it('should return availability-not-found when rentalObjectCode does not exist', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/not-found-code\/availability/)
        .reply(404)

      // Act
      const result =
        await leasingAdapter.getRentalObjectAvailabilityByCode('not-found-code')

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('availability-not-found')
    })

    it('should return unknown on network error', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/123\/availability/)
        .replyWithError('Network error')

      // Act
      const result =
        await leasingAdapter.getRentalObjectAvailabilityByCode('123')

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('unknown')
    })

    it('should log error when rentalObjectCode is not found', async () => {
      // Arrange
      const loggerSpy = jest.spyOn(
        require('@onecore/utilities').logger,
        'error'
      )
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/not-found-code\/availability/)
        .reply(404)

      // Act
      await leasingAdapter.getRentalObjectAvailabilityByCode('not-found-code')

      // Assert
      expect(loggerSpy).toHaveBeenCalledWith(
        { rentalObjectCode: 'not-found-code' },
        'Rental object availability not found for code:'
      )
      loggerSpy.mockRestore()
    })

    it('should log error on unknown error', async () => {
      // Arrange
      const loggerSpy = jest.spyOn(
        require('@onecore/utilities').logger,
        'error'
      )
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/network-error\/availability/)
        .replyWithError('Network error')

      // Act
      await leasingAdapter.getRentalObjectAvailabilityByCode('network-error')

      // Assert
      expect(loggerSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining(
          'Error retrieving rental object availability by code: network-error'
        )
      )
      loggerSpy.mockRestore()
    })
  })

  describe(leasingAdapter.getRentalObjectAvailabilities, () => {
    it('should return availabilities for all provided rentalObjectCodes', async () => {
      // Arrange
      const rentalObjectCodes = ['code-1', 'code-2']
      const availabilities = [1000, 2000]
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/availabilities', { rentalObjectCodes })
        .reply(200, { content: availabilities })

      // Act
      const result =
        await leasingAdapter.getRentalObjectAvailabilities(rentalObjectCodes)

      // Assert
      assert(result.ok)
      expect(result.data).toEqual(availabilities)
    })

    it('sends rentAtByRentalObjectCode in the request body', async () => {
      // Arrange
      const rentalObjectCodes = ['123', '456']
      const rentAtByRentalObjectCode = { '123': '2100-01-16' }
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/availabilities', {
          rentalObjectCodes,
          rentAtByRentalObjectCode,
        })
        .reply(200, { content: [] })

      // Act
      const result = await leasingAdapter.getRentalObjectAvailabilities(
        rentalObjectCodes,
        rentAtByRentalObjectCode
      )

      // Assert
      expect(result.ok).toBe(true)
    })

    it('should return invalid-request when leasing answers 400', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/availabilities')
        .reply(400)

      // Act
      const result = await leasingAdapter.getRentalObjectAvailabilities(
        ['123'],
        { '123': 'not-a-day' }
      )

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('invalid-request')
    })

    it('should return availabilities-not-found when no availabilities are found', async () => {
      // Arrange
      const rentalObjectCodes = ['not-found-1', 'not-found-2']
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/availabilities', { rentalObjectCodes })
        .reply(404)

      // Act
      const result =
        await leasingAdapter.getRentalObjectAvailabilities(rentalObjectCodes)

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('availabilities-not-found')
    })

    it('should return unknown on network error', async () => {
      // Arrange
      const rentalObjectCodes = ['code-1', 'code-2']
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/availabilities', { rentalObjectCodes })
        .replyWithError('Network error')

      // Act
      const result =
        await leasingAdapter.getRentalObjectAvailabilities(rentalObjectCodes)

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('unknown')
    })

    it('should log error when availabilities are not found', async () => {
      // Arrange
      const rentalObjectCodes = ['not-found-1', 'not-found-2']
      const loggerSpy = jest.spyOn(
        require('@onecore/utilities').logger,
        'error'
      )
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/availabilities', { rentalObjectCodes })
        .reply(404)

      // Act
      await leasingAdapter.getRentalObjectAvailabilities(rentalObjectCodes)

      // Assert
      expect(loggerSpy).toHaveBeenCalledWith(
        { rentalObjectCodes },
        'Rental object availabilities not found for codes:'
      )
      loggerSpy.mockRestore()
    })

    it('should log error on unknown error', async () => {
      // Arrange
      const rentalObjectCodes = ['code-1', 'code-2']
      const loggerSpy = jest.spyOn(
        require('@onecore/utilities').logger,
        'error'
      )
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/availabilities', { rentalObjectCodes })
        .replyWithError('Network error')

      // Act
      await leasingAdapter.getRentalObjectAvailabilities(rentalObjectCodes)

      // Assert
      expect(loggerSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining(
          'Error retrieving rental object availabilities by codes:'
        )
      )
      loggerSpy.mockRestore()
    })
  })

  describe(leasingAdapter.getRentalObjectRentByCode, () => {
    it('should return rent when rentalObjectCode exists', async () => {
      // Arrange
      const rent = factory.rentalObjectRent.build()
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/123-456-789\/rent$/)
        .reply(200, { content: { rentalObjectCode: '123-456-789', rent } })

      // Act
      const result =
        await leasingAdapter.getRentalObjectRentByCode('123-456-789')

      // Assert
      assert(result.ok)
      expect(result.data).toEqual({
        rentalObjectCode: '123-456-789',
        rent: expect.objectContaining({ amount: rent.amount }),
      })
    })

    it('should return not-found when rentalObjectCode does not exist', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/not-found-code\/rent$/)
        .reply(404)

      // Act
      const result =
        await leasingAdapter.getRentalObjectRentByCode('not-found-code')

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('not-found')
    })

    it('should return unknown on network error', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/123\/rent$/)
        .replyWithError('Network error')

      // Act
      const result = await leasingAdapter.getRentalObjectRentByCode('123')

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('unknown')
    })
  })

  describe(leasingAdapter.getRentalObjectLegacyRentByCode, () => {
    it('should return rent when rentalObjectCode exists', async () => {
      // Arrange
      const rent = factory.rentalObjectRent.build()
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/123-456-789\/rent-legacy/)
        .reply(200, { content: { rentalObjectCode: '123-456-789', rent } })

      // Act
      const result =
        await leasingAdapter.getRentalObjectLegacyRentByCode('123-456-789')

      // Assert
      assert(result.ok)
      expect(result.data).toEqual({
        rentalObjectCode: '123-456-789',
        rent: expect.objectContaining({ amount: rent.amount }),
      })
    })

    it('should return not-found when no rent rows exist', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/not-found-code\/rent-legacy/)
        .reply(404)

      // Act
      const result =
        await leasingAdapter.getRentalObjectLegacyRentByCode('not-found-code')

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('not-found')
    })

    it('should return unknown on network error', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .get(/rental-objects\/by-code\/123\/rent-legacy/)
        .replyWithError('Network error')

      // Act
      const result = await leasingAdapter.getRentalObjectLegacyRentByCode('123')

      // Assert
      assert(!result.ok)
      expect(result.err).toBe('unknown')
    })
  })

  describe(leasingAdapter.getRentRowsByRentalObjectCodes, () => {
    it('posts the codes and returns the rent rows on 200', async () => {
      // Arrange
      const rentRows = factory.rentalObjectRentRows.build({
        rentalObjectCode: 'R1',
      })
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/rent-rows/batch', {
          rentalObjectCodes: ['R1', 'R2'],
        })
        .reply(200, { content: [rentRows] })

      // Act
      const result = await leasingAdapter.getRentRowsByRentalObjectCodes([
        'R1',
        'R2',
      ])

      // Assert
      assert(result.ok)
      expect(result.data).toEqual([rentRows])
    })

    it.each([
      [400, 'bad-request'],
      [503, 'unavailable'],
      [500, 'unknown'],
    ] as const)('maps %i to %s', async (status, err) => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/rent-rows/batch')
        .reply(status, { error: 'whatever' })

      // Act
      const result = await leasingAdapter.getRentRowsByRentalObjectCodes(['R1'])

      // Assert
      expect(result).toEqual({ ok: false, err })
    })

    it('returns unavailable when leasing cannot be reached', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/rent-rows/batch')
        .replyWithError('Network error')

      // Act
      const result = await leasingAdapter.getRentRowsByRentalObjectCodes(['R1'])

      // Assert
      expect(result).toEqual({ ok: false, err: 'unavailable' })
    })

    it('returns unknown for a 200 whose body is null', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/rent-rows/batch')
        .reply(200, 'null', { 'Content-Type': 'application/json' })

      // Act
      const result = await leasingAdapter.getRentRowsByRentalObjectCodes(['R1'])

      // Assert
      expect(result).toEqual({ ok: false, err: 'unknown' })
    })

    it('returns unknown when the response does not parse', async () => {
      // Arrange
      nock(config.tenantsLeasesService.url)
        .post('/rental-objects/rent-rows/batch')
        .reply(200, { content: [{ rentalObjectCode: 'R1' }] })

      // Act
      const result = await leasingAdapter.getRentRowsByRentalObjectCodes(['R1'])

      // Assert
      expect(result).toEqual({ ok: false, err: 'unknown' })
    })
  })
})
