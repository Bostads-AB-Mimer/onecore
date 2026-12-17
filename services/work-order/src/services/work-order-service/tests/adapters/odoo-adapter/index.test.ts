import * as factory from '../../factories'

const odooMock = {
  connect: jest.fn(),
  create: jest.fn(),
  execute_kw: jest.fn(),
  search: jest.fn(),
  searchRead: jest.fn(),
  update: jest.fn(),
}

jest.mock('odoo-await', () => {
  return jest.fn().mockImplementation(() => odooMock)
})

const loggerWarnMock = jest.fn()
const loggerErrorMock = jest.fn()

jest.mock('@onecore/utilities', () => {
  const { errorName, errorMessage, redactedMessage } =
    jest.requireActual('@onecore/utilities')
  return {
    errorName,
    errorMessage,
    redactedMessage,
    logger: {
      info: jest.fn(),
      error: jest.fn((...args: unknown[]) => loggerErrorMock(...args)),
      warn: (...args: unknown[]) => loggerWarnMock(...args),
    },
    generateRouteMetadata: jest.fn(() => ({})),
  }
})

import { logger } from '@onecore/utilities'
import {
  closeWorkOrder,
  CloseRequestConflictError,
  createInspectionWorkOrders,
  createWorkOrder,
  getMaintenanceTeams,
  getWorkOrderById,
  getWorkOrdersByContactCode,
  getWorkOrdersByRentalId,
  requestCloseWorkOrder,
  restoreContact,
  syncContact,
} from '../../../adapters/odoo-adapter'

describe('odoo-adapter createWorkOrder', () => {
  const setupCreateMocks = () => {
    odooMock.create
      .mockResolvedValueOnce(101) // rental property
      .mockResolvedValueOnce(102) // lease
      .mockResolvedValueOnce(103) // tenant
  }

  beforeEach(() => {
    jest.clearAllMocks()
    odooMock.connect.mockResolvedValue(undefined)
    odooMock.search.mockImplementation(async (model: string) => {
      if (model === 'maintenance.team') return [1]
      if (model === 'maintenance.request.category') return [42]
      return []
    })
  })

  it('creates a maintenance unit record when MaintenanceUnitCode matches one on the rental property', async () => {
    setupCreateMocks()
    odooMock.create
      .mockResolvedValueOnce(104) // maintenance unit
      .mockResolvedValueOnce(999) // work order

    const rentalProperty = factory.rentalProperty.build()
    const details = factory.CreateWorkOrderDetails.build({
      Rows: [
        {
          LocationCode: 'TV',
          PartOfBuildingCode: 'TM',
          Description: 'Trasig tvättmaskin',
          MaintenanceUnitCode: '705T15',
          MaintenanceUnitCaption: 'TVÄTTSTUGA Stentorpsgatan 7 C',
        },
      ],
    })

    const result = await createWorkOrder(
      rentalProperty,
      factory.tenant.build(),
      factory.lease.build(),
      details
    )

    expect(result).toEqual({ ok: true, data: 999 })

    const maintenanceUnitCall = odooMock.create.mock.calls.find(
      ([model]) => model === 'maintenance.maintenance.unit'
    )
    expect(maintenanceUnitCall).toBeDefined()
    expect(maintenanceUnitCall?.[1]).toMatchObject({
      code: '705T15',
      property_object_id: '_3SB0PK5VC9K1IT',
    })

    const requestCall = odooMock.create.mock.calls.find(
      ([model]) => model === 'maintenance.request'
    )
    expect(requestCall?.[1]).toMatchObject({ maintenance_unit_id: '104' })

    expect(loggerWarnMock).not.toHaveBeenCalled()
  })

  it('does not create a maintenance unit record when MaintenanceUnitCode is missing', async () => {
    setupCreateMocks()
    odooMock.create.mockResolvedValueOnce(999) // work order

    const rentalProperty = factory.rentalProperty.build()
    const details = factory.CreateWorkOrderDetails.build()

    const result = await createWorkOrder(
      rentalProperty,
      factory.tenant.build(),
      factory.lease.build(),
      details
    )

    expect(result).toEqual({ ok: true, data: 999 })

    const maintenanceUnitCall = odooMock.create.mock.calls.find(
      ([model]) => model === 'maintenance.maintenance.unit'
    )
    expect(maintenanceUnitCall).toBeUndefined()

    const requestCall = odooMock.create.mock.calls.find(
      ([model]) => model === 'maintenance.request'
    )
    expect(requestCall?.[1]).toMatchObject({ maintenance_unit_id: false })

    expect(loggerWarnMock).not.toHaveBeenCalled()
  })

  it('logs a warning and skips creating the maintenance unit when the code does not match any unit on the rental property', async () => {
    setupCreateMocks()
    odooMock.create.mockResolvedValueOnce(999) // work order

    const rentalProperty = factory.rentalProperty.build()
    const details = factory.CreateWorkOrderDetails.build({
      Rows: [
        {
          LocationCode: 'TV',
          PartOfBuildingCode: 'TM',
          Description: 'Trasig tvättmaskin',
          MaintenanceUnitCode: 'UNKNOWN-CODE',
          MaintenanceUnitCaption: 'Okänd enhet',
        },
      ],
    })

    const result = await createWorkOrder(
      rentalProperty,
      factory.tenant.build(),
      factory.lease.build(),
      details
    )

    expect(result).toEqual({ ok: true, data: 999 })

    const maintenanceUnitCall = odooMock.create.mock.calls.find(
      ([model]) => model === 'maintenance.maintenance.unit'
    )
    expect(maintenanceUnitCall).toBeUndefined()

    expect(loggerWarnMock).toHaveBeenCalledTimes(1)
    const [context, message] = loggerWarnMock.mock.calls[0]
    expect(context).toMatchObject({
      rowMaintenanceUnitCode: 'UNKNOWN-CODE',
      rentalPropertyId: rentalProperty.id,
      availableMaintenanceUnitCodes: rentalProperty.maintenanceUnits?.map(
        (mu) => mu.code
      ),
    })
    expect(message).toMatch(/maintenance unit code provided but not found/i)
  })

  describe('component ids picked by the tenant', () => {
    const kitchenRow = (
      PartOfBuildingCode: string,
      ComponentIds: string[] | null | undefined
    ) => ({
      LocationCode: 'KÖ',
      PartOfBuildingCode,
      Description: 'Trasig',
      ComponentIds,
    })

    const createRequestValues = async (
      rows: ReturnType<typeof kitchenRow>[]
    ) => {
      setupCreateMocks()
      odooMock.create.mockResolvedValueOnce(999) // work order
      const details = factory.CreateWorkOrderDetails.build({ Rows: rows })

      await createWorkOrder(
        factory.rentalProperty.build(),
        factory.tenant.build(),
        factory.lease.build(),
        details
      )

      return odooMock.create.mock.calls.find(
        ([model]) => model === 'maintenance.request'
      )?.[1]
    }

    it('sends the ids of a single row as onecore_component_ids', async () => {
      // Arrange
      const rows = [kitchenRow('DM', ['c1'])]

      // Act
      const values = await createRequestValues(rows)

      // Assert
      expect(values).toMatchObject({ onecore_component_ids: ['c1'] })
    })

    it('merges the ids of all rows without repeats', async () => {
      // Arrange
      const rows = [kitchenRow('DM', ['c1', 'c2']), kitchenRow('SP', ['c2'])]

      // Act
      const values = await createRequestValues(rows)

      // Assert
      expect(values?.onecore_component_ids).toEqual(['c1', 'c2'])
    })

    it.each([
      ['empty', []],
      ['undefined', undefined],
      ['null', null],
    ])(
      'omits onecore_component_ids when the ids are %s',
      async (_label, ComponentIds) => {
        // Arrange
        const rows = [kitchenRow('DM', ComponentIds)]

        // Act
        const values = await createRequestValues(rows)

        // Assert
        expect(values).toBeDefined()
        expect(values).not.toHaveProperty('onecore_component_ids')
      }
    )
  })
})

describe('odoo-adapter getWorkOrderById', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    odooMock.connect.mockResolvedValue(undefined)
  })

  it('returns the transformed work order with url and messages when found', async () => {
    const odooWorkOrder = factory.odooWorkOrder.build({ id: 12345 })
    const odooMessage = factory.odooWorkOrderMessage.build({ res_id: 12345 })

    odooMock.searchRead
      .mockResolvedValueOnce([odooWorkOrder]) // maintenance.request
      .mockResolvedValueOnce([odooMessage]) // mail.message

    const result = await getWorkOrderById(12345)

    // maintenance.request queried by id
    expect(odooMock.searchRead.mock.calls[0][0]).toBe('maintenance.request')
    expect(odooMock.searchRead.mock.calls[0][1]).toEqual([['id', '=', 12345]])

    expect(result).toMatchObject({
      Code: 'od-12345',
      Url: expect.stringContaining('id=12345'),
    })
    expect(result?.Messages).toHaveLength(1)
  })

  it('returns undefined when no work order matches the id', async () => {
    odooMock.searchRead.mockResolvedValueOnce([]) // maintenance.request

    const result = await getWorkOrderById(999)

    expect(result).toBeUndefined()
    // Should not query messages when there is no work order
    expect(odooMock.searchRead).toHaveBeenCalledTimes(1)
  })

  it('includes receipt_to_tenant in the message_type allowlist so Mina sidor sees handler/contractor acknowledgement receipts (MIM-1960)', async () => {
    const odooWorkOrder = factory.odooWorkOrder.build({ id: 12345 })
    const odooMessage = factory.odooWorkOrderMessage.build({ res_id: 12345 })

    odooMock.searchRead
      .mockResolvedValueOnce([odooWorkOrder]) // maintenance.request
      .mockResolvedValueOnce([odooMessage]) // mail.message

    await getWorkOrderById(12345)

    // mail.message queried with the tenant-visible message_type allowlist
    expect(odooMock.searchRead.mock.calls[1][0]).toBe('mail.message')
    const messageDomain = odooMock.searchRead.mock.calls[1][1]
    const messageTypeFilter = messageDomain.find(
      (clause: unknown[]) => clause[0] === 'message_type'
    )
    expect(messageTypeFilter[2]).toContain('receipt_to_tenant')
  })
})

describe('odoo-adapter getWorkOrdersByRentalId', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    odooMock.connect.mockResolvedValue(undefined)
  })

  // Odoo keeps the rentalId on a different related record per kind, so one
  // domain must match all three regardless of which kind the id belongs to.
  it.each([
    ['Lägenhet', '306-001-01-0101'],
    ['Lokal', '705-022-99-0002'],
    ['Bilplats', '216-704-00-0017'],
  ])('searches every rentalId path for a %s', async (_kind, rentalId) => {
    odooMock.searchRead
      .mockResolvedValueOnce([]) // maintenance.request
      .mockResolvedValueOnce([]) // mail.message

    await getWorkOrdersByRentalId(rentalId)

    expect(odooMock.searchRead.mock.calls[0][0]).toBe('maintenance.request')
    expect(odooMock.searchRead.mock.calls[0][1]).toEqual([
      '|',
      '|',
      ['rental_property_id.rental_property_id', '=', rentalId],
      ['facility_id.rental_property_id', '=', rentalId],
      ['parking_space_id.rental_property_id', '=', rentalId],
      ['building_code', '=', false],
      ['maintenance_unit_code', '=', false],
    ])
  })

  it('returns the transformed work orders with url and messages', async () => {
    const odooWorkOrder = factory.odooWorkOrder.build({ id: 12345 })
    const odooMessage = factory.odooWorkOrderMessage.build({ res_id: 12345 })

    odooMock.searchRead
      .mockResolvedValueOnce([odooWorkOrder]) // maintenance.request
      .mockResolvedValueOnce([odooMessage]) // mail.message

    const result = await getWorkOrdersByRentalId('705-022-99-0002')

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      Code: 'od-12345',
      Url: expect.stringContaining('id=12345'),
    })
    expect(result[0].Messages).toHaveLength(1)
  })

  it('rethrows when Odoo fails', async () => {
    const odooError = new Error('connection refused')
    odooMock.searchRead.mockRejectedValueOnce(odooError)

    await expect(getWorkOrdersByRentalId('306-001-01-0101')).rejects.toBe(
      odooError
    )
  })
})

describe('odoo-adapter getMaintenanceTeams', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    odooMock.connect.mockResolvedValue(undefined)
  })

  it('returns the teams from maintenance.team', async () => {
    const teams = [
      { id: 1, name: 'Snickare' },
      { id: 2, name: 'VVS' },
    ]
    odooMock.searchRead.mockResolvedValueOnce(teams)

    const result = await getMaintenanceTeams()

    expect(result).toEqual({ ok: true, data: teams })
    expect(odooMock.searchRead).toHaveBeenCalledWith(
      'maintenance.team',
      [],
      ['id', 'name']
    )
  })

  it('returns ok: false when Odoo is unreachable', async () => {
    odooMock.searchRead.mockRejectedValueOnce(new Error('connection refused'))

    const result = await getMaintenanceTeams()

    expect(result.ok).toBe(false)
  })
})

describe('odoo-adapter createInspectionWorkOrders', () => {
  const groups = [
    {
      maintenanceTeamId: 1,
      maintenanceTeamName: 'Snickare',
      descriptionHtml: 'A',
    },
    { maintenanceTeamId: 2, maintenanceTeamName: 'VVS', descriptionHtml: 'B' },
  ]

  // The groups run concurrently, so mocks are keyed by model/values rather
  // than by call order.
  const setupCreateMocks = (opts?: { failTeamId?: number }) => {
    odooMock.create.mockImplementation(
      async (model: string, values: Record<string, unknown>) => {
        if (model === 'maintenance.rental.property') return 101
        if (model === 'maintenance.request') {
          const teamId = values.maintenance_team_id as number
          if (teamId === opts?.failTeamId) {
            throw new Error('odoo create failed')
          }
          return 1000 + teamId
        }
        throw new Error(`unexpected model ${model}`)
      }
    )
  }

  beforeEach(() => {
    jest.clearAllMocks()
    odooMock.connect.mockResolvedValue(undefined)
    odooMock.update.mockResolvedValue(true)
    // Category lookup (Besiktning)
    odooMock.search.mockResolvedValue([42])
    // Default: no pre-existing requests
    odooMock.searchRead.mockResolvedValue([])
  })

  it('creates one request per group with back-ref, in input order', async () => {
    setupCreateMocks()
    const rentalProperty = factory.rentalProperty.build()

    const result = await createInspectionWorkOrders(rentalProperty, groups)

    expect(result).toEqual({
      ok: true,
      data: [
        { maintenanceTeamId: 1, ok: true, workOrderId: 1001 },
        { maintenanceTeamId: 2, ok: true, workOrderId: 1002 },
      ],
    })

    const requestCalls = odooMock.create.mock.calls.filter(
      ([model]) => model === 'maintenance.request'
    )
    expect(requestCalls).toHaveLength(2)
    // Without an inspectionId the name falls back to the rental property id.
    expect(requestCalls.map(([, values]) => values.name)).toEqual(
      expect.arrayContaining([
        `Besiktning ${rentalProperty.id} – Snickare`,
        `Besiktning ${rentalProperty.id} – VVS`,
      ])
    )
    expect(
      requestCalls.every(
        ([, values]) => values.maintenance_request_category_id === 42
      )
    ).toBe(true)

    // Each rental-property child is back-referenced to its request.
    const backRefCalls = odooMock.update.mock.calls.filter(
      ([model]) => model === 'maintenance.rental.property'
    )
    expect(backRefCalls).toHaveLength(2)
    expect(backRefCalls[0][1]).toBe(101)
  })

  it('reports per-group failures without aborting the other groups', async () => {
    setupCreateMocks({ failTeamId: 1 })
    const rentalProperty = factory.rentalProperty.build()

    const result = await createInspectionWorkOrders(rentalProperty, groups)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toEqual([
      { maintenanceTeamId: 1, ok: false, err: 'odoo create failed' },
      { maintenanceTeamId: 2, ok: true, workOrderId: 1002 },
    ])
  })

  it('updates the existing open request instead of creating a duplicate when inspectionId matches', async () => {
    setupCreateMocks()
    const rentalProperty = factory.rentalProperty.build()
    odooMock.searchRead.mockImplementation(
      async (model: string, domain: unknown[][]) => {
        if (
          model === 'maintenance.request' &&
          domain?.[0]?.[2] === 'Besiktning INSP-1 – Snickare'
        ) {
          return [{ id: 555 }]
        }
        return []
      }
    )

    const result = await createInspectionWorkOrders(
      rentalProperty,
      groups,
      'INSP-1'
    )

    expect(result).toEqual({
      ok: true,
      data: [
        { maintenanceTeamId: 1, ok: true, workOrderId: 555 },
        { maintenanceTeamId: 2, ok: true, workOrderId: 1002 },
      ],
    })

    // Team 1: existing request refreshed, nothing created.
    expect(odooMock.update).toHaveBeenCalledWith('maintenance.request', 555, {
      description: 'A',
    })
    const requestCalls = odooMock.create.mock.calls.filter(
      ([model]) => model === 'maintenance.request'
    )
    expect(requestCalls).toHaveLength(1)
    // Team 2: created with the inspection-scoped name.
    expect(requestCalls[0][1]).toMatchObject({
      name: 'Besiktning INSP-1 – VVS',
      description: 'B',
    })
    // The dedup search only considers open (not done) requests.
    const dedupCall = odooMock.searchRead.mock.calls.find(
      ([model]) => model === 'maintenance.request'
    )
    expect(dedupCall?.[1]).toEqual(
      expect.arrayContaining([['stage_id.done', '=', false]])
    )
  })

  it('sends each component with its note on create', async () => {
    setupCreateMocks()
    const rentalProperty = factory.rentalProperty.build()

    await createInspectionWorkOrders(rentalProperty, [
      {
        ...groups[0],
        components: [
          { id: 'comp-a', note: 'Byte: Sprucken lucka' },
          { id: 'comp-b' },
        ],
      },
    ])

    const requestCalls = odooMock.create.mock.calls.filter(
      ([model]) => model === 'maintenance.request'
    )
    expect(requestCalls).toHaveLength(1)
    expect(requestCalls[0][1]).toMatchObject({
      onecore_components: [
        { id: 'comp-a', note: 'Byte: Sprucken lucka' },
        { id: 'comp-b', note: null },
      ],
    })
    expect(requestCalls[0][1]).not.toHaveProperty('onecore_component_ids')
  })

  it('sends the components in the same update as the description on re-submit', async () => {
    setupCreateMocks()
    const rentalProperty = factory.rentalProperty.build()
    odooMock.searchRead.mockResolvedValue([{ id: 555 }])

    await createInspectionWorkOrders(
      rentalProperty,
      [
        {
          ...groups[0],
          components: [{ id: 'comp-a', note: 'N' }, { id: 'comp-b' }],
        },
      ],
      'INSP-1'
    )

    expect(odooMock.update).toHaveBeenCalledTimes(1)
    expect(odooMock.update).toHaveBeenCalledWith('maintenance.request', 555, {
      description: 'A',
      onecore_components: [
        { id: 'comp-a', note: 'N' },
        { id: 'comp-b', note: null },
      ],
    })
  })

  it('omits the component key when the list is empty or missing', async () => {
    setupCreateMocks()
    const rentalProperty = factory.rentalProperty.build()
    odooMock.searchRead.mockImplementation(
      async (model: string, domain: unknown[][]) =>
        model === 'maintenance.request' &&
        domain?.[0]?.[2] === 'Besiktning INSP-1 – Snickare'
          ? [{ id: 555 }]
          : []
    )

    await createInspectionWorkOrders(
      rentalProperty,
      [
        { ...groups[0], components: [] },
        groups[1], // no components
      ],
      'INSP-1'
    )

    expect(odooMock.update).toHaveBeenCalledWith('maintenance.request', 555, {
      description: 'A',
    })
    const requestCalls = odooMock.create.mock.calls.filter(
      ([model]) => model === 'maintenance.request'
    )
    expect(requestCalls).toHaveLength(1)
    expect(requestCalls[0][1]).not.toHaveProperty('onecore_components')
    expect(requestCalls[0][1]).not.toHaveProperty('onecore_component_ids')
  })

  it('returns ok: false when the Besiktning category cannot be resolved', async () => {
    setupCreateMocks()
    odooMock.search.mockResolvedValue([])
    const rentalProperty = factory.rentalProperty.build()

    const result = await createInspectionWorkOrders(rentalProperty, groups)

    expect(result.ok).toBe(false)
    expect(odooMock.create).not.toHaveBeenCalled()
  })
})

describe('odoo-adapter closeWorkOrder', () => {
  // A fault as the xmlrpc client builds it from an Odoo error response
  const fault = (faultCode: number, faultString: string) =>
    Object.assign(new Error(`XML-RPC fault: ${faultString}`), {
      faultCode,
      faultString,
    })

  beforeEach(() => {
    jest.clearAllMocks()
    odooMock.connect.mockResolvedValue(undefined)
    odooMock.searchRead.mockResolvedValue([{ id: 6 }])
  })

  it('moves the work order to the done stage', async () => {
    odooMock.update.mockResolvedValue(true)

    const result = await closeWorkOrder(13)

    expect(result).toEqual({ ok: true, data: undefined })
    expect(odooMock.update).toHaveBeenCalledWith('maintenance.request', 13, {
      stage_id: 6,
    })
  })

  it('returns refused with the reason when Odoo refuses the move', async () => {
    odooMock.update.mockRejectedValue(fault(2, 'Vägrad'))

    const result = await closeWorkOrder(13)

    expect(result).toEqual({
      ok: false,
      err: { code: 'refused', reason: 'Vägrad' },
    })
    expect(loggerWarnMock).toHaveBeenCalledTimes(1)
    expect(loggerErrorMock).not.toHaveBeenCalled()
  })

  it('returns odoo-error when Odoo fails with an application error', async () => {
    odooMock.update.mockRejectedValue(fault(1, 'Traceback …'))

    const result = await closeWorkOrder(13)

    expect(result).toEqual({ ok: false, err: { code: 'odoo-error' } })
    expect(loggerErrorMock).toHaveBeenCalledTimes(1)
  })

  it('returns odoo-error when no done stage exists', async () => {
    odooMock.searchRead.mockResolvedValue([])

    const result = await closeWorkOrder(13)

    expect(result).toEqual({ ok: false, err: { code: 'odoo-error' } })
    expect(odooMock.update).not.toHaveBeenCalled()
  })
})

describe('odoo-adapter syncContact', () => {
  beforeEach(() => jest.clearAllMocks())

  it('writes every tenant in one update and returns their old values', async () => {
    odooMock.searchRead.mockResolvedValueOnce([
      {
        id: 1,
        name: 'Gammal, Namn',
        email_address: 'gammal@test.se',
        phone_number: false,
      },
      {
        id: 2,
        name: 'Annat, Namn',
        email_address: false,
        phone_number: '0701',
      },
    ])
    odooMock.update.mockResolvedValueOnce(true)

    const result = await syncContact({
      contactCode: 'P1',
      fullName: 'Ny, Namn',
      emailAddress: 'ny@test.se',
      phoneNumber: null,
    })

    expect(odooMock.update).toHaveBeenCalledTimes(1)
    expect(odooMock.update).toHaveBeenCalledWith('maintenance.tenant', [1, 2], {
      name: 'Ny, Namn',
      email_address: 'ny@test.se',
    })
    expect(result).toEqual({
      ok: true,
      data: {
        updatedCount: 2,
        previous: [
          {
            id: 1,
            fullName: 'Gammal, Namn',
            emailAddress: 'gammal@test.se',
            phoneNumber: null,
          },
          {
            id: 2,
            fullName: 'Annat, Namn',
            emailAddress: null,
            phoneNumber: '0701',
          },
        ],
      },
    })
  })

  it('logs why Odoo refused, without the contact values', async () => {
    odooMock.searchRead.mockResolvedValueOnce([
      { id: 1, name: 'Gammal', email_address: false, phone_number: false },
    ])
    odooMock.update.mockRejectedValueOnce(
      new Error('Invalid value Ny, Namn for ny@test.se on 0709')
    )

    const result = await syncContact({
      contactCode: 'P1',
      fullName: 'Ny, Namn',
      emailAddress: 'ny@test.se',
      phoneNumber: '0709',
    })

    expect(result).toEqual({ ok: false, err: 'could-not-update-contact' })
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        contactCode: 'P1',
        message: 'Invalid value [redacted] for [redacted] on [redacted]',
      }),
      'Error syncing contact to Odoo'
    )
  })

  it('skips when no tenant has the contact code', async () => {
    odooMock.searchRead.mockResolvedValueOnce([])

    const result = await syncContact({ contactCode: 'P1', fullName: 'X' })

    expect(result).toEqual({ ok: true, data: null })
    expect(odooMock.update).not.toHaveBeenCalled()
  })
})

describe('odoo-adapter restoreContact', () => {
  beforeEach(() => jest.clearAllMocks())

  const tenants = [
    { id: 1, fullName: 'Gammal, Namn', emailAddress: null, phoneNumber: null },
    {
      id: 2,
      fullName: 'Annat, Namn',
      emailAddress: 'a@test.se',
      phoneNumber: '0701',
    },
  ]

  it('writes each tenant its own old values and clears empty fields', async () => {
    odooMock.searchRead.mockResolvedValueOnce([
      { id: 1, contact_code: 'P1' },
      { id: 2, contact_code: 'P1' },
    ])
    odooMock.update.mockResolvedValue(true)

    const result = await restoreContact('P1', tenants)

    expect(odooMock.update).toHaveBeenCalledWith('maintenance.tenant', [1], {
      name: 'Gammal, Namn',
      email_address: false,
      phone_number: false,
    })
    expect(odooMock.update).toHaveBeenCalledWith('maintenance.tenant', [2], {
      name: 'Annat, Namn',
      email_address: 'a@test.se',
      phone_number: '0701',
    })
    expect(result).toEqual({
      ok: true,
      data: { restored: [1, 2], missing: [] },
    })
  })

  it('writes tenants with the same old values in one call', async () => {
    odooMock.searchRead.mockResolvedValueOnce([
      { id: 1, contact_code: 'P1' },
      { id: 3, contact_code: 'P1' },
      { id: 2, contact_code: 'P1' },
    ])
    odooMock.update.mockResolvedValue(true)

    const result = await restoreContact('P1', [
      tenants[0],
      { ...tenants[0], id: 3 },
      tenants[1],
    ])

    expect(odooMock.update).toHaveBeenCalledTimes(2)
    expect(odooMock.update).toHaveBeenCalledWith('maintenance.tenant', [1, 3], {
      name: 'Gammal, Namn',
      email_address: false,
      phone_number: false,
    })
    expect(result).toEqual({
      ok: true,
      data: { restored: [1, 3, 2], missing: [] },
    })
  })

  it('logs why Odoo refused, without the restored values', async () => {
    odooMock.searchRead.mockResolvedValueOnce([
      { id: 1, contact_code: 'P1' },
      { id: 2, contact_code: 'P1' },
    ])
    odooMock.update.mockRejectedValueOnce(
      new Error('Access denied writing Gammal, Namn')
    )

    const result = await restoreContact('P1', tenants)

    expect(result).toEqual({ ok: false, err: 'could-not-restore-contact' })
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        contactCode: 'P1',
        message: 'Access denied writing [redacted]',
      }),
      'Error restoring contact in Odoo'
    )
  })

  it('skips a tenant that no longer exists', async () => {
    odooMock.searchRead.mockResolvedValueOnce([{ id: 2, contact_code: 'P1' }])
    odooMock.update.mockResolvedValue(true)

    const result = await restoreContact('P1', tenants)

    expect(odooMock.update).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ ok: true, data: { restored: [2], missing: [1] } })
  })

  it('refuses and writes nothing when a tenant belongs to another contact', async () => {
    odooMock.searchRead.mockResolvedValueOnce([
      { id: 1, contact_code: 'P1' },
      { id: 2, contact_code: 'P2' },
    ])

    const result = await restoreContact('P1', tenants)

    expect(result).toEqual({ ok: false, err: 'foreign-tenant' })
    expect(odooMock.update).not.toHaveBeenCalled()
  })
})

describe('odoo-adapter message domain', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    odooMock.connect.mockResolvedValue(undefined)
  })

  // The Mina sidor feed only returns message types named in MESSAGE_DOMAIN, so a
  // missing type is invisible to the tenant even though the message exists in
  // Odoo. tenant_my_pages is the MIM-1957 "publish without SMS/e-post" type.
  it('includes tenant_my_pages so Mina sidor-only messages reach the tenant', async () => {
    odooMock.searchRead
      .mockResolvedValueOnce([]) // maintenance.request
      .mockResolvedValueOnce([]) // mail.message

    await getWorkOrdersByContactCode('P123456')

    const messageCall = odooMock.searchRead.mock.calls.find(
      (call: unknown[]) => call[0] === 'mail.message'
    )
    expect(messageCall).toBeDefined()
    const domain = messageCall![1] as unknown[][]
    const messageTypeClause = domain.find(
      (clause) => clause[0] === 'message_type'
    )
    expect(messageTypeClause).toBeDefined()
    expect(messageTypeClause![2] as string[]).toContain('tenant_my_pages')
  })

  // Odoo stores the sender the tenant is shown on the message itself.
  // Leave it out of the read and every outbound message falls back to "Mimer",
  // silently losing the supplier's resource group.
  it('reads the tenant-facing sender Odoo stores on the message', async () => {
    odooMock.searchRead
      .mockResolvedValueOnce([]) // maintenance.request
      .mockResolvedValueOnce([]) // mail.message

    await getWorkOrdersByContactCode('P123456')

    const messageCall = odooMock.searchRead.mock.calls.find(
      (call: unknown[]) => call[0] === 'mail.message'
    )
    expect(messageCall).toBeDefined()
    expect(messageCall![2] as string[]).toContain('onecore_tenant_author_name')
  })

  // Both halves of a close request belong in the tenant's thread: their own
  // request echoed back, and the handler's reason when it is declined.
  it('includes both close-request message types in the Mina sidor allowlist', async () => {
    odooMock.searchRead
      .mockResolvedValueOnce([]) // maintenance.request
      .mockResolvedValueOnce([]) // mail.message

    await getWorkOrdersByContactCode('P123456')

    const messageCall = odooMock.searchRead.mock.calls.find(
      (call: unknown[]) => call[0] === 'mail.message'
    )
    expect(messageCall).toBeDefined()
    const domain = messageCall![1] as unknown[][]
    const messageTypeClause = domain.find(
      (clause) => clause[0] === 'message_type'
    )
    expect(messageTypeClause![2] as string[]).toEqual(
      expect.arrayContaining([
        'close_request_from_tenant',
        'close_request_declined',
      ])
    )
  })

  it('reads close_request_pending from maintenance.request', async () => {
    odooMock.searchRead
      .mockResolvedValueOnce([]) // maintenance.request
      .mockResolvedValueOnce([]) // mail.message

    await getWorkOrdersByContactCode('P123456')

    const workOrderCall = odooMock.searchRead.mock.calls.find(
      (call: unknown[]) => call[0] === 'maintenance.request'
    )
    expect(workOrderCall).toBeDefined()
    expect(workOrderCall![2] as string[]).toContain('close_request_pending')
  })
})

describe('odoo-adapter requestCloseWorkOrder', () => {
  // What the xmlrpc client rejects with when Odoo answers with a fault. On
  // /xmlrpc/2, Odoo sends a UserError as fault code 2 with str(e) as faultString.
  const xmlRpcFault = (faultString: string) =>
    Object.assign(new Error(`XML-RPC fault: ${faultString}`), {
      faultCode: 2,
      faultString,
    })

  beforeEach(() => {
    jest.clearAllMocks()
    odooMock.connect.mockResolvedValue(undefined)
    odooMock.execute_kw.mockResolvedValue(true)
  })

  it('asks Odoo without a reason when the tenant gave none', async () => {
    await requestCloseWorkOrder(13)

    expect(odooMock.execute_kw).toHaveBeenCalledWith(
      'maintenance.request',
      'request_close_from_tenant',
      [[13], {}]
    )
  })

  it('passes the tenant reason as a keyword argument', async () => {
    await requestCloseWorkOrder(13, 'Tvättmaskinen fungerar igen')

    expect(odooMock.execute_kw).toHaveBeenCalledWith(
      'maintenance.request',
      'request_close_from_tenant',
      [[13], { reason: 'Tvättmaskinen fungerar igen' }]
    )
  })

  it('does not send an empty reason', async () => {
    await requestCloseWorkOrder(13, '')

    expect(odooMock.execute_kw).toHaveBeenCalledWith(
      'maintenance.request',
      'request_close_from_tenant',
      [[13], {}]
    )
  })

  it.each(['already_pending', 'closed', 'hidden'] as const)(
    'throws CloseRequestConflictError when Odoo refuses with %s',
    async (reason) => {
      odooMock.execute_kw.mockRejectedValue(
        xmlRpcFault(`close_request_conflict:${reason}`)
      )

      await expect(requestCloseWorkOrder(13)).rejects.toThrow(
        CloseRequestConflictError
      )
      await expect(requestCloseWorkOrder(13)).rejects.toMatchObject({
        reason,
      })
    }
  )

  // Only the prefix and the reason code are the contract with Odoo. Whatever
  // text follows them is for people and may change.
  it('recognises the refusal when Odoo appends human-readable text', async () => {
    odooMock.execute_kw.mockRejectedValue(
      xmlRpcFault('close_request_conflict:closed Ärendet är redan avslutat.')
    )

    await expect(requestCloseWorkOrder(13)).rejects.toMatchObject({
      name: 'CloseRequestConflictError',
      reason: 'closed',
    })
  })

  it('rethrows any other Odoo fault unchanged', async () => {
    const fault = xmlRpcFault(
      'Traceback (most recent call last):\npsycopg2.errors.SerializationFailure'
    )
    odooMock.execute_kw.mockRejectedValue(fault)

    await expect(requestCloseWorkOrder(13)).rejects.toBe(fault)
  })

  it('rethrows a conflict prefix with a reason it does not know', async () => {
    const fault = xmlRpcFault('close_request_conflict:archived')
    odooMock.execute_kw.mockRejectedValue(fault)

    await expect(requestCloseWorkOrder(13)).rejects.toBe(fault)
  })

  it('rethrows when Odoo cannot be reached', async () => {
    const connectionError = new Error('connect ECONNREFUSED 127.0.0.1:8069')
    odooMock.connect.mockRejectedValue(connectionError)

    await expect(requestCloseWorkOrder(13)).rejects.toBe(connectionError)
    expect(odooMock.execute_kw).not.toHaveBeenCalled()
  })
})
