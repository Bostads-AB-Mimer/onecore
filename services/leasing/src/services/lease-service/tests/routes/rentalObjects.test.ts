import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import * as rentalObjectAdapter from '../../adapters/xpand/rental-object-adapter'
import * as tenfastAdapter from '../../adapters/tenfast/tenfast-adapter'
import listingTextContentAdapter from '../../adapters/listing-text-content-adapter'
import { routes } from '../../routes/rental-objects'
import { toYearMonthDayString } from '../../adapters/tenfast/schemas'
import * as factory from '../factories'
import { logger } from '@onecore/utilities'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

// A rent that is raised at the turn of a year far ahead, so the rent of today
// (amount, as Tenfast gives it) differs from the rent on MOVE_IN_DAY.
const MOVE_IN_DAY = '2100-01-16'
const RENT_TODAY = 1000
const RENT_ON_MOVE_IN_DAY = 1500
const buildRaisedRent = () =>
  factory.rentalObjectRent.build({
    amount: RENT_TODAY,
    rows: [
      {
        description: 'Rent',
        amount: RENT_TODAY,
        vatPercentage: 0,
        toDate: new Date('2099-12-31'),
        includedInRent: true,
      },
      {
        description: 'Rent',
        amount: RENT_ON_MOVE_IN_DAY,
        vatPercentage: 0,
        fromDate: new Date('2100-01-01'),
        includedInRent: true,
      },
    ],
  })

describe('parking spaces', () => {
  afterEach(() => jest.clearAllMocks())

  describe('POST /parking-spaces', () => {
    it('should respond with 404 if parking spaces are not found', async () => {
      // Arrange
      jest.spyOn(rentalObjectAdapter, 'getParkingSpaces').mockResolvedValue({
        ok: false,
        err: 'parking-spaces-not-found',
      })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValue({ ok: true, data: [] })

      // Act
      const res = await request(app.callback())
        .post('/parking-spaces')
        .send({
          includeRentalObjectCodes: ['notfound-1', 'notfound-2'],
        })

      // Assert
      expect(res.status).toBe(404)
      expect(res.body.error).toBe(
        'No parking spaces found for rental object codes: notfound-1,notfound-2'
      )
    })

    it('should respond with 500 if fetching rents fails', async () => {
      // Arrange
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValue({ ok: true, data: [factory.rentalObject.build()] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValue({ ok: false, err: 'could-not-find-rental-objects' })

      // Act
      const res = await request(app.callback())
        .post('/parking-spaces')
        .send({
          includeRentalObjectCodes: ['code-1'],
        })

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'An error occurred while fetching availability for parking spaces.'
      )
    })

    it('should set availability on parking spaces if availability is found', async () => {
      // Arrange
      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
      })
      const rent = factory.rentalObjectRent.build({
        amount: 999,
      })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'code-1',
        rent,
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValue({ ok: true, data: [parkingSpace] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValue({ ok: true, data: [availability] })

      // Act
      const res = await request(app.callback())
        .post('/parking-spaces')
        .send({
          includeRentalObjectCodes: ['code-1'],
        })

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].availabilityInfo.rent.amount).toBe(999)
    })

    it('should set vacantFrom based on blockEndDate from the parking space', async () => {
      // Arrange - future block: starts tomorrow, ends next week — has an end date, so included
      const tomorrow = new Date()
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
      tomorrow.setUTCHours(0, 0, 0, 0)
      const nextWeek = new Date()
      nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
      nextWeek.setUTCHours(0, 0, 0, 0)
      const expectedVacantFrom = new Date(nextWeek)
      expectedVacantFrom.setUTCDate(expectedVacantFrom.getUTCDate() + 1)

      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
        blockStartDate: tomorrow,
        blockEndDate: nextWeek,
      })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'code-1',
        vacantFrom: new Date('2020-01-01'),
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValue({ ok: true, data: [parkingSpace] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValue({ ok: true, data: [availability] })

      // Act
      const res = await request(app.callback())
        .post('/parking-spaces')
        .send({ includeRentalObjectCodes: ['code-1'] })

      // Assert
      expect(res.status).toBe(200)
      expect(new Date(res.body.content[0].availabilityInfo.vacantFrom)).toEqual(
        expectedVacantFrom
      )
    })

    it('leaves vacantFrom unset for a space leased until further notice, whatever the block', async () => {
      // A bounded future block would otherwise give the day after it ends.
      const nextWeek = new Date()
      nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
        blockStartDate: new Date(),
        blockEndDate: nextWeek,
      })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'code-1',
        vacantFrom: undefined,
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValue({ ok: true, data: [parkingSpace] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValue({ ok: true, data: [availability] })

      const res = await request(app.callback())
        .post('/parking-spaces')
        .send({ includeRentalObjectCodes: ['code-1'] })

      expect(res.status).toBe(200)
      expect(res.body.content[0].availabilityInfo.vacantFrom).toBeUndefined()
    })

    it('gives the rent on the day the parking space is vacant from', async () => {
      // Arrange
      jest.spyOn(rentalObjectAdapter, 'getParkingSpaces').mockResolvedValue({
        ok: true,
        data: [factory.rentalObject.build({ rentalObjectCode: 'code-1' })],
      })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValue({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'code-1',
              vacantFrom: new Date(MOVE_IN_DAY),
              rent: buildRaisedRent(),
            }),
          ],
        })

      // Act
      const res = await request(app.callback())
        .post('/parking-spaces')
        .send({ includeRentalObjectCodes: ['code-1'] })

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].availabilityInfo.rent.amount).toBe(
        RENT_ON_MOVE_IN_DAY
      )
    })

    it('should not set availability if availability is not found for parking space', async () => {
      // Arrange
      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
        availabilityInfo: undefined,
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValue({ ok: true, data: [parkingSpace] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValue({ ok: true, data: [] })

      // Act
      const res = await request(app.callback())
        .post('/parking-spaces')
        .send({
          includeRentalObjectCodes: ['code-1'],
        })

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].availabilityInfo).toBeUndefined()
    })
  })

  describe('GET /parking-spaces/by-code/:rentalObjectCode', () => {
    it('should respond with 200 and include availability if availability is found', async () => {
      // Arrange
      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
      })
      const rent = factory.rentalObjectRent.build({ amount: 1234 })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'code-1',
        rent,
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpace')
        .mockResolvedValue({ ok: true, data: parkingSpace })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValue({ ok: true, data: availability })

      // Act
      const res = await request(app.callback()).get(
        '/parking-spaces/by-code/code-1'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content.availabilityInfo.rent.amount).toBe(1234)
    })

    it('should set vacantFrom based on blockEndDate from the parking space', async () => {
      // Arrange - future block: starts tomorrow, ends next week
      const tomorrow = new Date()
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
      tomorrow.setUTCHours(0, 0, 0, 0)
      const nextWeek = new Date()
      nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
      nextWeek.setUTCHours(0, 0, 0, 0)
      const expectedVacantFrom = new Date(nextWeek)
      expectedVacantFrom.setUTCDate(expectedVacantFrom.getUTCDate() + 1)

      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
        blockStartDate: tomorrow,
        blockEndDate: nextWeek,
      })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'code-1',
        vacantFrom: new Date('2020-01-01'),
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpace')
        .mockResolvedValue({ ok: true, data: parkingSpace })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValue({ ok: true, data: availability })

      // Act
      const res = await request(app.callback()).get(
        '/parking-spaces/by-code/code-1'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(new Date(res.body.content.availabilityInfo.vacantFrom)).toEqual(
        expectedVacantFrom
      )
    })

    it('leaves vacantFrom unset for a space leased until further notice, whatever the block', async () => {
      const nextWeek = new Date()
      nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
        blockStartDate: new Date(),
        blockEndDate: nextWeek,
      })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'code-1',
        vacantFrom: undefined,
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpace')
        .mockResolvedValue({ ok: true, data: parkingSpace })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValue({ ok: true, data: availability })

      const res = await request(app.callback()).get(
        '/parking-spaces/by-code/code-1'
      )

      expect(res.status).toBe(200)
      expect(res.body.content.availabilityInfo.vacantFrom).toBeUndefined()
    })

    it('gives the rent on the day the parking space is vacant from', async () => {
      // Arrange
      const rentalObjectCode = 'R1003'
      jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValueOnce({
        ok: true,
        data: factory.rentalObject.build({ rentalObjectCode }),
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.rentalObjectAvailabilityInfo.build({
            rentalObjectCode,
            vacantFrom: new Date(MOVE_IN_DAY),
            rent: buildRaisedRent(),
          }),
        })

      // Act
      const res = await request(app.callback()).get(
        `/parking-spaces/by-code/${rentalObjectCode}`
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content.availabilityInfo.rent.amount).toBe(
        RENT_ON_MOVE_IN_DAY
      )
    })

    it('should respond with 200 and not include availability if Tenfast does not have the parking space', async () => {
      // Arrange
      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
        availabilityInfo: undefined,
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpace')
        .mockResolvedValue({ ok: true, data: parkingSpace })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValue({
          ok: false,
          err: 'rental-object-not-found',
        })

      // Act
      const res = await request(app.callback()).get(
        '/parking-spaces/by-code/code-1'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content.availabilityInfo).toBeUndefined()
    })

    it.each(['could-not-find-rental-object', 'could-not-find-leases'] as const)(
      'should respond with 503 when the availability lookup fails (%s)',
      async (err) => {
        // Arrange
        jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValue({
          ok: true,
          data: factory.rentalObject.build({ rentalObjectCode: 'code-1' }),
        })
        jest
          .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
          .mockResolvedValue({ ok: false, err })

        // Act
        const res = await request(app.callback()).get(
          '/parking-spaces/by-code/code-1'
        )

        // Assert
        expect(res.status).toBe(503)
        expect(res.body.error).toBe('availability-unavailable')
        expect(res.body.content).toBeUndefined()
      }
    )

    it("should respond with 500 when Tenfast's answer cannot be parsed", async () => {
      // Arrange
      jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValue({
        ok: true,
        data: factory.rentalObject.build({ rentalObjectCode: 'code-1' }),
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValue({ ok: false, err: 'could-not-parse-rental-object' })

      // Act
      const res = await request(app.callback()).get(
        '/parking-spaces/by-code/code-1'
      )

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.content).toBeUndefined()
    })

    it('should respond with 404 if parking space is not found', async () => {
      // Arrange
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpace')
        .mockResolvedValue({ ok: false, err: 'parking-space-not-found' })

      // Act
      const res = await request(app.callback()).get(
        '/parking-spaces/by-code/notfound'
      )

      // Assert
      expect(res.status).toBe(404)
      expect(res.body.error).toBe(
        'An error occurred while fetching parking space by Rental Object Code: notfound'
      )
    })

    it('should respond with 500 if an unknown error occurs', async () => {
      // Arrange
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpace')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      // Act
      const res = await request(app.callback()).get(
        '/parking-spaces/by-code/err'
      )

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'An error occurred while fetching parking spaces.'
      )
    })
  })

  describe('GET /vacant-parkingspaces', () => {
    it('should return a list of vacant parking spaces with availability with rent if found', async () => {
      // Arrange
      const mockedVacantParkingSpaces = [
        {
          rentalObjectCode: '924-004-99-0008',
          address: 'Karl IX:s V 18',
          objectTypeCaption: 'Motorcykelgarage',
          objectTypeCode: 'MCGAR',
          vehicleSpaceCaption: 'KARL IX:S VÄG 18',
          vehicleSpaceCode: '0008',
          districtCaption: 'Distrikt Norr',
          districtCode: '2',
          availabilityInfo: undefined,
          residentialAreaCaption: 'Centrum',
          residentialAreaCode: 'CTR',
          vacantFrom: new Date('2023-10-01'),
        },
      ]
      const mockedAvailabilities = [
        factory.rentalObjectAvailabilityInfo.build({
          rentalObjectCode: '924-004-99-0008',
          rent: factory.rentalObjectRent.build({
            amount: 1234,
          }),
        }),
      ]
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValue({ ok: true, data: mockedAvailabilities })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValue({ ok: true, data: mockedVacantParkingSpaces })
      jest
        .spyOn(listingTextContentAdapter, 'getRentalObjectCodesWithTextContent')
        .mockResolvedValue({ ok: true, data: [] })

      // Act
      const res = await request(app.callback()).get('/vacant-parkingspaces')

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].availabilityInfo.rent.amount).toBe(1234)
    })

    it('should set vacantFrom based on blockEndDate from the parking space', async () => {
      // Arrange - future block: starts tomorrow, ends next week — has an end date, so included
      const tomorrow = new Date()
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
      tomorrow.setUTCHours(0, 0, 0, 0)
      const nextWeek = new Date()
      nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
      nextWeek.setUTCHours(0, 0, 0, 0)
      const expectedVacantFrom = new Date(nextWeek)
      expectedVacantFrom.setUTCDate(expectedVacantFrom.getUTCDate() + 1)

      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
        blockStartDate: tomorrow,
        blockEndDate: nextWeek,
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'code-1',
              vacantFrom: new Date('2020-01-01'),
            }),
          ],
        })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [parkingSpace] })

      // Act
      const res = await request(app.callback()).get('/vacant-parkingspaces')

      // Assert
      expect(res.status).toBe(200)
      expect(new Date(res.body.content[0].availabilityInfo.vacantFrom)).toEqual(
        expectedVacantFrom
      )
    })

    it('gives the rent on the day the parking space is vacant from', async () => {
      // Arrange
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValue({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'code-1',
              vacantFrom: new Date(MOVE_IN_DAY),
              rent: buildRaisedRent(),
            }),
          ],
        })
      jest.spyOn(rentalObjectAdapter, 'getParkingSpaces').mockResolvedValue({
        ok: true,
        data: [factory.rentalObject.build({ rentalObjectCode: 'code-1' })],
      })
      jest
        .spyOn(listingTextContentAdapter, 'getRentalObjectCodesWithTextContent')
        .mockResolvedValue({ ok: true, data: [] })

      // Act
      const res = await request(app.callback()).get('/vacant-parkingspaces')

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].availabilityInfo.rent.amount).toBe(
        RENT_ON_MOVE_IN_DAY
      )
    })

    it('should return a list of vacant parking spaces without availability if availability is not found', async () => {
      // Arrange
      const mockedVacantParkingSpaces = factory.rentalObject.buildList(1, {
        rentalObjectCode: 'PS-CODE',
        availabilityInfo: undefined,
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'AVAIL-CODE',
            }),
          ],
        })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: mockedVacantParkingSpaces })

      // Act
      const res = await request(app.callback()).get('/vacant-parkingspaces')

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].availabilityInfo).toBeUndefined()
    })

    it('flags parking spaces that have listing text content', async () => {
      const [withText, withoutText] = [
        factory.rentalObject.build({ rentalObjectCode: '123-456-789-0001' }),
        factory.rentalObject.build({ rentalObjectCode: '123-456-789-0002' }),
      ]
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValueOnce({
          ok: true,
          data: [withText, withoutText].map((ps) =>
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: ps.rentalObjectCode,
            })
          ),
        })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [withText, withoutText] })
      const getCodesWithTextContentSpy = jest
        .spyOn(listingTextContentAdapter, 'getRentalObjectCodesWithTextContent')
        .mockResolvedValueOnce({ ok: true, data: [withText.rentalObjectCode] })

      const res = await request(app.callback()).get('/vacant-parkingspaces')

      expect(res.status).toBe(200)
      expect(getCodesWithTextContentSpy).toHaveBeenCalledWith([
        withText.rentalObjectCode,
        withoutText.rentalObjectCode,
      ])
      expect(res.body.content).toEqual([
        expect.objectContaining({
          rentalObjectCode: withText.rentalObjectCode,
          hasListingTextContent: true,
        }),
        expect.objectContaining({
          rentalObjectCode: withoutText.rentalObjectCode,
          hasListingTextContent: false,
        }),
      ])
    })

    it('returns the parking spaces without the flag when the text content lookup fails', async () => {
      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: '123-456-789-0001',
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: parkingSpace.rentalObjectCode,
            }),
          ],
        })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [parkingSpace] })
      jest
        .spyOn(listingTextContentAdapter, 'getRentalObjectCodesWithTextContent')
        .mockResolvedValueOnce({ ok: false, err: 'database-error' })

      const res = await request(app.callback()).get('/vacant-parkingspaces')

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(1)
      expect(res.body.content[0]).not.toHaveProperty('hasListingTextContent')
    })

    it('should respond with 500 if fetching rents for vacant parking spaces fails', async () => {
      // Arrange
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValue({ ok: false, err: 'could-not-find-rental-object' })

      // Act
      const res = await request(app.callback()).get('/vacant-parkingspaces')

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'An error occurred while fetching availability for vacant rental objects from tenfast.'
      )
    })

    it('should respond with 500 if fetching parking spaces from xpand fails', async () => {
      // Arrange
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValueOnce({
          ok: true,
          data: [factory.rentalObjectAvailabilityInfo.build()],
        })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: false, err: 'parking-spaces-not-found' })

      // Act
      const res = await request(app.callback()).get('/vacant-parkingspaces')

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'An error occurred while fetching rental objects from xpand.'
      )
    })

    it('should include parking spaces with a bounded active block, with vacantFrom the day after it ends', async () => {
      // Arrange
      const today = new Date()
      const yesterday = new Date(today)
      yesterday.setUTCDate(yesterday.getUTCDate() - 1)
      const tomorrow = new Date(today)
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
      tomorrow.setUTCHours(0, 0, 0, 0)
      const expectedVacantFrom = new Date(tomorrow)
      expectedVacantFrom.setUTCDate(expectedVacantFrom.getUTCDate() + 1)

      const blockedParkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'blocked-code',
        blockStartDate: yesterday,
        blockEndDate: tomorrow,
      })
      const vacantParkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'vacant-code',
      })

      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'blocked-code',
            }),
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'vacant-code',
            }),
          ],
        })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({
          ok: true,
          data: [blockedParkingSpace, vacantParkingSpace],
        })

      // Act
      const res = await request(app.callback()).get('/vacant-parkingspaces')

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(2)
      const blocked = res.body.content.find(
        (ps: any) => ps.rentalObjectCode === 'blocked-code'
      )
      expect(new Date(blocked.availabilityInfo.vacantFrom)).toEqual(
        expectedVacantFrom
      )
    })

    it('should filter out parking spaces with an indefinite (no end date) active block', async () => {
      // Arrange
      const today = new Date()
      const yesterday = new Date(today)
      yesterday.setUTCDate(yesterday.getUTCDate() - 1)

      const blockedParkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'blocked-code',
        blockStartDate: yesterday,
        blockEndDate: undefined,
      })
      const vacantParkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'vacant-code',
      })

      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'blocked-code',
            }),
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'vacant-code',
            }),
          ],
        })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({
          ok: true,
          data: [blockedParkingSpace, vacantParkingSpace],
        })

      // Act
      const res = await request(app.callback()).get('/vacant-parkingspaces')

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(1)
      expect(res.body.content[0].rentalObjectCode).toBe('vacant-code')
    })

    it('should filter out parking spaces with an indefinite block that starts later', async () => {
      // Arrange: a block without an end date from tomorrow, which is what
      // the adapter reports when a block running today is followed by one
      // without an end date
      const tomorrow = new Date()
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)

      const blockedParkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'blocked-code',
        blockStartDate: tomorrow,
        blockEndDate: undefined,
      })
      const vacantParkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'vacant-code',
      })

      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForVacantRentalObjects')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'blocked-code',
            }),
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'vacant-code',
            }),
          ],
        })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({
          ok: true,
          data: [blockedParkingSpace, vacantParkingSpace],
        })

      // Act
      const res = await request(app.callback()).get('/vacant-parkingspaces')

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(1)
      expect(res.body.content[0].rentalObjectCode).toBe('vacant-code')
    })
  })

  describe('GET /rental-objects/by-code/:rentalObjectCode/availability', () => {
    it('should respond with 200 and the availability when found', async () => {
      // Arrange
      const rentalObjectCode = 'R1003'
      const rent = factory.rentalObjectRent.build({ amount: 1234 })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode,
        rent,
      })
      jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValueOnce({
        ok: true,
        data: factory.rentalObject.build({ rentalObjectCode }),
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValueOnce({ ok: true, data: availability })

      // Act
      const res = await request(app.callback()).get(
        `/rental-objects/by-code/${rentalObjectCode}/availability`
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content.rent).toEqual(rent)
    })

    it('should set vacantFrom based on blockEndDate from the parking space', async () => {
      // Arrange - future block: starts tomorrow, ends next week
      const rentalObjectCode = 'R1003'
      const tomorrow = new Date()
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
      tomorrow.setUTCHours(0, 0, 0, 0)
      const nextWeek = new Date()
      nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
      nextWeek.setUTCHours(0, 0, 0, 0)
      const expectedVacantFrom = new Date(nextWeek)
      expectedVacantFrom.setUTCDate(expectedVacantFrom.getUTCDate() + 1)

      jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValueOnce({
        ok: true,
        data: factory.rentalObject.build({
          rentalObjectCode,
          blockStartDate: tomorrow,
          blockEndDate: nextWeek,
        }),
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.rentalObjectAvailabilityInfo.build({
            rentalObjectCode,
            vacantFrom: new Date('2020-01-01'),
          }),
        })

      // Act
      const res = await request(app.callback()).get(
        `/rental-objects/by-code/${rentalObjectCode}/availability`
      )

      // Assert
      expect(res.status).toBe(200)
      expect(new Date(res.body.content.vacantFrom)).toEqual(expectedVacantFrom)
    })

    it('should respond with 404 if availability is not found', async () => {
      // Arrange
      const rentalObjectCode = 'NOTFOUND'
      jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValueOnce({
        ok: true,
        data: factory.rentalObject.build({ rentalObjectCode }),
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValueOnce({
          ok: false,
          err: 'rental-object-not-found',
        })

      // Act
      const res = await request(app.callback()).get(
        `/rental-objects/by-code/${rentalObjectCode}/availability`
      )

      // Assert
      expect(res.status).toBe(404)
      expect(res.body.error).toBe(
        `Availability not found for rental object code: ${rentalObjectCode}`
      )
    })

    it('should respond with 503 if the availability lookup fails', async () => {
      // Arrange
      jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValueOnce({
        ok: true,
        data: factory.rentalObject.build({ rentalObjectCode: 'R1' }),
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValueOnce({
          ok: false,
          err: 'could-not-find-rental-object',
        })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/by-code/R1/availability'
      )

      // Assert
      expect(res.status).toBe(503)
      expect(res.body.error).toBe('availability-unavailable')
    })

    it('should respond with 500 if another error occurs', async () => {
      // Arrange
      const rentalObjectCode = 'ERROR'
      jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValueOnce({
        ok: true,
        data: factory.rentalObject.build({ rentalObjectCode }),
      })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValueOnce({
          ok: false,
          err: 'could-not-parse-rental-object',
        })

      // Act
      const res = await request(app.callback()).get(
        `/rental-objects/by-code/${rentalObjectCode}/availability`
      )

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'An error occurred while fetching rental object availability.'
      )
    })

    describe('rent on the move-in day', () => {
      const rentalObjectCode = 'R1003'
      const mockAvailability = (vacantFrom?: Date) =>
        jest
          .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
          .mockResolvedValueOnce({
            ok: true,
            data: factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode,
              vacantFrom,
              rent: buildRaisedRent(),
            }),
          })
      const mockNotAParkingSpace = () =>
        jest
          .spyOn(rentalObjectAdapter, 'getParkingSpace')
          .mockResolvedValueOnce({ ok: false, err: 'parking-space-not-found' })
      const mockParkingSpace = () =>
        jest
          .spyOn(rentalObjectAdapter, 'getParkingSpace')
          .mockResolvedValueOnce({
            ok: true,
            data: factory.rentalObject.build({ rentalObjectCode }),
          })

      it('gives the rent on rentAt for a rental object that is not a parking space', async () => {
        mockNotAParkingSpace()
        mockAvailability()

        const res = await request(app.callback()).get(
          `/rental-objects/by-code/${rentalObjectCode}/availability?rentAt=${MOVE_IN_DAY}`
        )

        expect(res.status).toBe(200)
        expect(res.body.content.rent.amount).toBe(RENT_ON_MOVE_IN_DAY)
        expect(res.body.content.vacantFrom).toBeUndefined()
      })

      it('gives the rent of today without rentAt', async () => {
        mockNotAParkingSpace()
        mockAvailability()

        const res = await request(app.callback()).get(
          `/rental-objects/by-code/${rentalObjectCode}/availability`
        )

        expect(res.status).toBe(200)
        expect(res.body.content.rent.amount).toBe(RENT_TODAY)
      })

      it('gives the rent on vacantFrom for a parking space', async () => {
        mockParkingSpace()
        mockAvailability(new Date(MOVE_IN_DAY))

        const res = await request(app.callback()).get(
          `/rental-objects/by-code/${rentalObjectCode}/availability`
        )

        expect(res.status).toBe(200)
        expect(res.body.content.rent.amount).toBe(RENT_ON_MOVE_IN_DAY)
      })

      it('ignores rentAt for a parking space', async () => {
        mockParkingSpace()
        mockAvailability(new Date())

        const res = await request(app.callback()).get(
          `/rental-objects/by-code/${rentalObjectCode}/availability?rentAt=${MOVE_IN_DAY}`
        )

        expect(res.status).toBe(200)
        expect(res.body.content.rent.amount).toBe(RENT_TODAY)
      })

      it.each(['2100-13-01', '16/1 2100', ''])(
        'responds with 400 when rentAt is "%s"',
        async (rentAt) => {
          const parkingSpaceSpy = jest.spyOn(
            rentalObjectAdapter,
            'getParkingSpace'
          )

          const res = await request(app.callback())
            .get(`/rental-objects/by-code/${rentalObjectCode}/availability`)
            .query({ rentAt })

          expect(res.status).toBe(400)
          expect(res.body.error).toBe('invalid-rent-at')
          expect(parkingSpaceSpy).not.toHaveBeenCalled()
        }
      )
    })

    it('should call tenfastAdapter.getAvailabilityForRentalObject with the correct rentalObjectCode', async () => {
      // Arrange
      const rentalObjectCode = 'R1003'
      const rent = factory.rentalObjectRent.build({ amount: 1234 })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode,
        rent,
      })
      jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValueOnce({
        ok: true,
        data: factory.rentalObject.build({ rentalObjectCode }),
      })
      const spy = jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValueOnce({
          ok: true,
          data: availability,
        })

      // Act
      await request(app.callback()).get(
        `/rental-objects/by-code/${rentalObjectCode}/availability`
      )

      // Assert
      expect(spy).toHaveBeenCalledWith(rentalObjectCode, false)
    })

    it('should respond with 404 if parking space is not found', async () => {
      // Arrange
      const rentalObjectCode = 'NOTFOUND'
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpace')
        .mockResolvedValueOnce({ ok: false, err: 'parking-space-not-found' })
      jest
        .spyOn(tenfastAdapter, 'getAvailabilityForRentalObject')
        .mockResolvedValueOnce({ ok: false, err: 'rental-object-not-found' })

      // Act
      const res = await request(app.callback()).get(
        `/rental-objects/by-code/${rentalObjectCode}/availability`
      )

      // Assert
      expect(res.status).toBe(404)
      expect(res.body.error).toBe(
        `Availability not found for rental object code: ${rentalObjectCode}`
      )
    })

    it('should respond with 500 if fetching parking space fails', async () => {
      // Arrange
      const rentalObjectCode = 'ERROR'
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpace')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      // Act
      const res = await request(app.callback()).get(
        `/rental-objects/by-code/${rentalObjectCode}/availability`
      )

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        `An error occurred while fetching parking space by rental object code: ${rentalObjectCode}`
      )
    })
  })

  describe('POST /rental-objects/availabilities', () => {
    it('should respond with 200 and availability data when both adapters succeed', async () => {
      // Arrange
      const rentalObjectCodes = ['code-1', 'code-2']
      const availabilities = rentalObjectCodes.map((code) =>
        factory.rentalObjectAvailabilityInfo.build({ rentalObjectCode: code })
      )
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({ ok: true, data: availabilities })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({ rentalObjectCodes })

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(2)
    })

    it('should respond with 500 if getRentalObjectAvailabilityInfo fails', async () => {
      // Arrange
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({
          ok: false,
          err: 'could-not-find-rental-objects',
        })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({ rentalObjectCodes: ['code-1'] })

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'An error occurred while fetching availability for rental objects.'
      )
    })

    it('should respond with 500 if getParkingSpaces fails with an unexpected error', async () => {
      // Arrange
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({ ok: true, data: [] })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({ rentalObjectCodes: ['code-1'] })

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'An error occurred while fetching parking spaces.'
      )
    })

    it('should return 200 when getParkingSpaces returns parking-spaces-not-found', async () => {
      // Arrange
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'code-1',
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: false, err: 'parking-spaces-not-found' })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({ ok: true, data: [availability] })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({ rentalObjectCodes: ['code-1'] })

      // Assert
      expect(res.status).toBe(200)
      // vacantFrom set to undefined since no parking space matched
      expect(res.body.content[0].vacantFrom).toBeUndefined()
    })

    it('should set vacantFrom based on blockEndDate when parking space is matched', async () => {
      // Arrange
      const tomorrow = new Date()
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
      tomorrow.setUTCHours(0, 0, 0, 0)
      const nextWeek = new Date()
      nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
      nextWeek.setUTCHours(0, 0, 0, 0)
      const expectedVacantFrom = new Date(nextWeek)
      expectedVacantFrom.setUTCDate(expectedVacantFrom.getUTCDate() + 1)

      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'code-1',
        blockStartDate: tomorrow,
        blockEndDate: nextWeek,
      })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'code-1',
        vacantFrom: new Date('2020-01-01'),
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [parkingSpace] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({ ok: true, data: [availability] })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({ rentalObjectCodes: ['code-1'] })

      // Assert
      expect(res.status).toBe(200)
      expect(new Date(res.body.content[0].vacantFrom)).toEqual(
        expectedVacantFrom
      )
    })

    it('should set vacantFrom to undefined when no matching parking space is found', async () => {
      // Arrange
      const parkingSpace = factory.rentalObject.build({
        rentalObjectCode: 'other-code',
      })
      const availability = factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'code-1',
        vacantFrom: new Date('2026-06-01'),
      })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [parkingSpace] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({ ok: true, data: [availability] })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({ rentalObjectCodes: ['code-1'] })

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].vacantFrom).toBeUndefined()
    })

    it('gives each rental object the rent on its own move-in day', async () => {
      // Arrange: a parking space, and two other rental objects of which one
      // has a move-in day
      const build = (rentalObjectCode: string, vacantFrom?: Date) =>
        factory.rentalObjectAvailabilityInfo.build({
          rentalObjectCode,
          vacantFrom,
          rent: buildRaisedRent(),
        })
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({
          ok: true,
          data: [factory.rentalObject.build({ rentalObjectCode: 'parking' })],
        })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            build('parking', new Date(MOVE_IN_DAY)),
            build('with-day'),
            build('without-day'),
          ],
        })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({
          rentalObjectCodes: ['parking', 'with-day', 'without-day'],
          rentAtByRentalObjectCode: { 'with-day': MOVE_IN_DAY },
        })

      // Assert
      expect(res.status).toBe(200)
      expect(
        res.body.content.map(
          (availability: { rent: { amount: number } }) =>
            availability.rent.amount
        )
      ).toEqual([RENT_ON_MOVE_IN_DAY, RENT_ON_MOVE_IN_DAY, RENT_TODAY])
    })

    it('matches move-in days to codes without regard to case or blanks, and says which day each rent is of', async () => {
      // Arrange
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: '306-007-05-0403A',
              vacantFrom: undefined,
              rent: buildRaisedRent(),
            }),
          ],
        })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({
          rentalObjectCodes: ['306-007-05-0403A'],
          rentAtByRentalObjectCode: { ' 306-007-05-0403a ': MOVE_IN_DAY },
        })

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].rent.amount).toBe(RENT_ON_MOVE_IN_DAY)
      expect(res.body.content[0].rent.asOf).toBe(
        new Date(MOVE_IN_DAY).toISOString()
      )
    })

    it('warns when a move-in day is given for a code that no returned rental object has', async () => {
      // Arrange
      const warnSpy = jest.spyOn(logger, 'warn')
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [] })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'code-1',
              rent: buildRaisedRent(),
            }),
          ],
        })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({
          rentalObjectCodes: ['code-1'],
          rentAtByRentalObjectCode: {
            'code-1': MOVE_IN_DAY,
            'not-returned': MOVE_IN_DAY,
          },
        })

      // Assert
      expect(res.status).toBe(200)
      expect(warnSpy).toHaveBeenCalledWith(
        { unmatchedRentAtCount: 1, rentAtCount: 2 },
        expect.stringContaining('match no returned rental object')
      )
    })

    it('ignores a move-in day given for a parking space', async () => {
      // Arrange: vacant today according to its leases
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({
          ok: true,
          data: [factory.rentalObject.build({ rentalObjectCode: 'parking' })],
        })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectAvailabilityInfo.build({
              rentalObjectCode: 'parking',
              vacantFrom: new Date(),
              rent: buildRaisedRent(),
            }),
          ],
        })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({
          rentalObjectCodes: ['parking'],
          rentAtByRentalObjectCode: { parking: MOVE_IN_DAY },
        })

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].rent.amount).toBe(RENT_TODAY)
    })

    it('responds with 400 when a move-in day is not a valid day', async () => {
      // Arrange
      const spy = jest.spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({
          rentalObjectCodes: ['code-1'],
          rentAtByRentalObjectCode: { 'code-1': '2100-13-01' },
        })

      // Assert
      expect(res.status).toBe(400)
      expect(spy).not.toHaveBeenCalled()
    })

    it('should call getRentalObjectAvailabilityInfo with the provided rentalObjectCodes', async () => {
      // Arrange
      const rentalObjectCodes = ['code-1', 'code-2']
      jest
        .spyOn(rentalObjectAdapter, 'getParkingSpaces')
        .mockResolvedValueOnce({ ok: true, data: [] })
      const spy = jest
        .spyOn(tenfastAdapter, 'getRentalObjectAvailabilityInfo')
        .mockResolvedValueOnce({ ok: true, data: [] })

      // Act
      await request(app.callback())
        .post('/rental-objects/availabilities')
        .send({ rentalObjectCodes })

      // Assert
      expect(spy).toHaveBeenCalledWith(rentalObjectCodes, false)
    })
  })

  describe('GET /rental-objects/by-code/:rentalObjectCode/rent', () => {
    it('responds with 200 and the mapped rent when the rental object is found', async () => {
      // Arrange
      const rentalObject = factory.tenfastRentalObject.build({
        externalId: 'code-1',
        hyraExcludingVat: 1000,
        hyraVat: 0,
        hyror: [
          factory.tenfastInvoiceRow.build({
            amount: 1000,
            vat: 0,
            article: 'article-1',
            label: 'Hyra bostad',
            from: toYearMonthDayString(new Date('2026-01-01')),
            to: undefined,
            includeInContract: true,
          }),
        ],
      })
      jest
        .spyOn(tenfastAdapter, 'getRentalObject')
        .mockResolvedValueOnce({ ok: true, data: rentalObject })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/by-code/code-1/rent'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({
        rentalObjectCode: 'code-1',
        rent: {
          amount: 1000,
          vat: 0,
          rows: [
            {
              code: 'article-1',
              description: 'Hyra bostad',
              amount: 1000,
              vatPercentage: 0,
              fromDate: new Date('2026-01-01').toISOString(),
              includedInRent: true,
            },
          ],
        },
      })
    })

    it('responds with 404 when the rental object is not found', async () => {
      // Arrange
      jest
        .spyOn(tenfastAdapter, 'getRentalObject')
        .mockResolvedValueOnce({ ok: true, data: null })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/by-code/missing-1/rent'
      )

      // Assert
      expect(res.status).toBe(404)
      expect(res.body.error).toBe('Rental object not found: missing-1')
    })

    it('responds with 500 when the adapter call fails', async () => {
      // Arrange
      jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValueOnce({
        ok: false,
        err: 'could-not-parse-rental-object',
      })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/by-code/code-1/rent'
      )

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe('could-not-parse-rental-object')
    })
  })

  describe('GET /rental-objects/by-code/:rentalObjectCode/rent-legacy', () => {
    it('responds with 200 and the rent when Xpand has rent rows', async () => {
      // Arrange
      const rent = factory.rentalObjectRent.build()
      jest
        .spyOn(rentalObjectAdapter, 'getRentalObjectRentRows')
        .mockResolvedValueOnce({ ok: true, data: rent })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/by-code/code-1/rent-legacy'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content.rentalObjectCode).toBe('code-1')
      expect(res.body.content.rent).toMatchObject({
        amount: rent.amount,
        vat: rent.vat,
        rows: rent.rows,
      })
    })

    it('responds with 404 when Xpand has no rent rows for the rental object', async () => {
      // Arrange
      jest
        .spyOn(rentalObjectAdapter, 'getRentalObjectRentRows')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/by-code/missing-1/rent-legacy'
      )

      // Assert
      expect(res.status).toBe(404)
      expect(res.body.error).toBe(
        'No rent rows found in Xpand for rental object: missing-1'
      )
    })

    it('responds with 500 when the adapter call fails', async () => {
      // Arrange
      jest
        .spyOn(rentalObjectAdapter, 'getRentalObjectRentRows')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/by-code/code-1/rent-legacy'
      )

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe('unknown')
    })
  })

  describe('POST /rental-objects/rent-rows/batch', () => {
    it('responds with the rent rows of the given codes', async () => {
      // Arrange
      const rentRows = [{ rentalObjectCode: 'R1', rows: [] }]
      const adapter = jest
        .spyOn(tenfastAdapter, 'getRentRowsByRentalObjectCodes')
        .mockResolvedValueOnce({ ok: true, data: rentRows })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/rent-rows/batch')
        .send({ rentalObjectCodes: ['R1', 'R2'] })

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content).toEqual(rentRows)
      expect(adapter).toHaveBeenCalledWith(['R1', 'R2'])
    })

    it.each([
      ['no codes', []],
      ['more than 500 codes', Array.from({ length: 501 }, (_, i) => `R${i}`)],
    ])('responds with 400 for %s', async (_case, rentalObjectCodes) => {
      // Arrange
      const adapter = jest.spyOn(
        tenfastAdapter,
        'getRentRowsByRentalObjectCodes'
      )

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/rent-rows/batch')
        .send({ rentalObjectCodes })

      // Assert
      expect(res.status).toBe(400)
      expect(adapter).not.toHaveBeenCalled()
    })

    it.each([
      ['could-not-find-rental-objects', 503],
      ['could-not-fetch-articles', 503],
      ['rent-rows-request-rejected', 500],
      ['could-not-parse-rental-objects', 500],
    ] as const)('responds to %s with %i', async (err, status) => {
      // Arrange
      jest
        .spyOn(tenfastAdapter, 'getRentRowsByRentalObjectCodes')
        .mockResolvedValueOnce({ ok: false, err })

      // Act
      const res = await request(app.callback())
        .post('/rental-objects/rent-rows/batch')
        .send({ rentalObjectCodes: ['R1'] })

      // Assert
      expect(res.status).toBe(status)
      expect(res.body.error).toBe(err)
    })
  })
})
