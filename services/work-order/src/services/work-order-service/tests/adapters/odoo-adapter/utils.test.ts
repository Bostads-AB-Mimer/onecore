import {
  transformWorkOrder,
  transformMessages,
  odooUserErrorMessage,
} from '../../../adapters/odoo-adapter/utils'
import * as factory from '../../factories'

describe('odoo-adapter utils', () => {
  describe('transformWorkOrder', () => {
    const odooWorkOrderMock = factory.odooWorkOrder.build()

    it('should transform a work order correctly', () => {
      const result = transformWorkOrder(odooWorkOrderMock)

      expect(result).toHaveProperty('AccessCaption')
      expect(result).toHaveProperty('Caption')
      expect(result).toHaveProperty('Code')
      expect(result).toHaveProperty('ContactCode')
      expect(result).toHaveProperty('Description')
      expect(result).toHaveProperty('DetailsCaption')
      expect(result).toHaveProperty('ExternalResource')
      expect(result).toHaveProperty('Id')
      expect(result).toHaveProperty('LastChanged')
      expect(result).toHaveProperty('Priority')
      expect(result).toHaveProperty('Registered')
      expect(result).toHaveProperty('RentalObjectCode')
      expect(result).toHaveProperty('Status')
      expect(result).toHaveProperty('HiddenFromMyPages')
      expect(result).toHaveProperty('UseMasterKey')
      expect(result).toHaveProperty('WorkOrderRows')

      expect(result.WorkOrderRows).toBeInstanceOf(Array)
      expect(result.WorkOrderRows[0]).toHaveProperty('Description')
      expect(result.WorkOrderRows[0]).toHaveProperty('LocationCode')
      expect(result.WorkOrderRows[0]).toHaveProperty('EquipmentCode')

      // Check that some properties contain expected substrings
      expect(result.Description).toContain('Ärendebeskrivning')
      expect(result.Description).toContain('Kund nås enklast mellan')
      expect(result.Description).toContain('på telefonnummer')
    })

    // Mina sidor disables "Jag vill avsluta ärendet" while this is true, so a
    // tenant cannot pile up requests the handler has not answered yet.
    it('should expose a pending close request', () => {
      const result = transformWorkOrder(
        factory.odooWorkOrder.build({ close_request_pending: true })
      )

      expect(result.CloseRequestPending).toBe(true)
    })

    it('should treat a missing close_request_pending as no pending request', () => {
      const odooWorkOrder = factory.odooWorkOrder.build()
      delete odooWorkOrder.close_request_pending

      const result = transformWorkOrder(odooWorkOrder)

      expect(result.CloseRequestPending).toBe(false)
    })

    it('should read RentalObjectCode from the linked rental property', () => {
      const result = transformWorkOrder({
        ...odooWorkOrderMock,
        rental_property_id: [7, '306-001-01-0101'],
      })

      expect(result.RentalObjectCode).toBe('306-001-01-0101')
    })

    // Lokal and Bilplats ärenden keep their rentalId on facility_id or
    // parking_space_id, so Odoo returns false here.
    it('should fall back to an empty RentalObjectCode when no rental property is linked', () => {
      const result = transformWorkOrder({
        ...odooWorkOrderMock,
        rental_property_id: false,
      })

      expect(result.RentalObjectCode).toBe('')
    })

    it('should map maintenance team to resursgrupp name', () => {
      const withTeam = transformWorkOrder({
        ...odooWorkOrderMock,
        maintenance_team_id: [3, 'Kundcenter'],
      })
      expect(withTeam.MaintenanceTeam).toBe('Kundcenter')

      const withoutTeam = transformWorkOrder({
        ...odooWorkOrderMock,
        maintenance_team_id: false,
      })
      expect(withoutTeam.MaintenanceTeam).toBeNull()
    })
  })

  describe('transformMessages', () => {
    const odooWorkOrderMessageMock = factory.odooWorkOrderMessage.buildList(2)

    it('should transform messages correctly', () => {
      const result = transformMessages(odooWorkOrderMessageMock)

      expect(result).toBeInstanceOf(Array)
      expect(result.length).toBe(2)

      result.forEach((message) => {
        expect(message).toHaveProperty('id')
        expect(message).toHaveProperty('body')
        expect(message).toHaveProperty('messageType')
        expect(message).toHaveProperty('author')
        expect(message).toHaveProperty('createDate')
      })

      expect(result[0].id).toBe(1)
      expect(result[0].body).toBe('Hej, här är ett meddelande från kunden')
      expect(result[0].messageType).toBe('from_tenant')
      expect(result[0].author).toBe('Kund')
    })

    // A tenant on Mina sidor is answered by an organisation, never by a named
    // handläggare. Odoo works out the label when the message is written and
    // stores it on the message; this adapter only carries it across.
    it('should use the sender Odoo captured for the tenant, not the author name', () => {
      const result = transformMessages([
        factory.odooWorkOrderMessage.build({
          message_type: 'tenant_mail',
          author_id: [7, 'Bostads AB Mimer, Sebastian Handläggare'],
          onecore_tenant_author_name: 'Mimer',
        }),
      ])

      expect(result[0].author).toBe('Mimer')
    })

    it('should keep an external contractor sender whole', () => {
      const result = transformMessages([
        factory.odooWorkOrderMessage.build({
          message_type: 'tenant_my_pages',
          author_id: [9, 'Bostads AB Mimer, Erik Entreprenör'],
          onecore_tenant_author_name: 'Mimers Leverantör - VVS Service AB',
        }),
      ])

      expect(result[0].author).toBe('Mimers Leverantör - VVS Service AB')
    })

    // Odoo leaves the field empty on from_tenant — the tenant wrote it, and
    // Mina sidor labels their own messages "Du" regardless of what we send.
    it('should keep naming the author on a message the tenant wrote', () => {
      const result = transformMessages([
        factory.odooWorkOrderMessage.build({
          message_type: 'from_tenant',
          author_id: [3, 'Bostads AB Mimer, Anna Hyresgäst'],
          onecore_tenant_author_name: false,
        }),
      ])

      expect(result[0].author).toBe('Anna Hyresgäst')
    })

    // Belt and braces for a message written before the Odoo upgrade that the
    // backfill missed: falling back to author_id here would put a handläggare's
    // name in front of a tenant, which is the whole bug.
    it('should fall back to Mimer on an outbound message Odoo left unlabelled', () => {
      const result = transformMessages([
        factory.odooWorkOrderMessage.build({
          message_type: 'failed_tenant_sms',
          author_id: [7, 'Bostads AB Mimer, Sebastian Handläggare'],
          onecore_tenant_author_name: false,
        }),
      ])

      expect(result[0].author).toBe('Mimer')
    })

    // The integration writes the close request on the tenant's behalf, so it
    // is the tenant's message, not an outbound one. It must take the same path
    // as from_tenant. Otherwise it is labelled "Mimer" and shown as our reply.
    it('should author a close request as the tenant', () => {
      const result = transformMessages([
        factory.odooWorkOrderMessage.build({
          message_type: 'close_request_from_tenant',
          author_id: [3, 'Bostads AB Mimer, Anna Hyresgäst'],
          onecore_tenant_author_name: false,
        }),
      ])

      expect(result[0].author).toBe('Anna Hyresgäst')
      expect(result[0].messageType).toBe('close_request_from_tenant')
    })

    it('should ignore a stored sender on a close request', () => {
      const result = transformMessages([
        factory.odooWorkOrderMessage.build({
          message_type: 'close_request_from_tenant',
          author_id: [3, 'Bostads AB Mimer, Anna Hyresgäst'],
          onecore_tenant_author_name: 'Mimer',
        }),
      ])

      expect(result[0].author).toBe('Anna Hyresgäst')
    })

    // A declined request is the handler answering the tenant: outbound, so
    // it carries the sender Odoo stored, like any other reply.
    it('should use the stored sender on a declined close request', () => {
      const result = transformMessages([
        factory.odooWorkOrderMessage.build({
          message_type: 'close_request_declined',
          author_id: [7, 'Bostads AB Mimer, Sebastian Handläggare'],
          onecore_tenant_author_name: 'Mimer',
        }),
      ])

      expect(result[0].author).toBe('Mimer')
    })
  })

  describe('odooUserErrorMessage', () => {
    it('returns the message of a fault Odoo raised as a UserError', () => {
      expect(
        odooUserErrorMessage({
          faultCode: 2,
          faultString: 'Alla komponenter behöver ett utfall',
        })
      ).toBe('Alla komponenter behöver ett utfall')
    })

    it('returns undefined for an application error fault', () => {
      expect(
        odooUserErrorMessage({ faultCode: 1, faultString: 'Traceback …' })
      ).toBeUndefined()
    })

    it('returns undefined for an access error fault', () => {
      expect(
        odooUserErrorMessage({ faultCode: 4, faultString: 'x' })
      ).toBeUndefined()
    })

    it('returns undefined for errors that are not faults', () => {
      expect(odooUserErrorMessage(new Error('ECONNREFUSED'))).toBeUndefined()
      expect(odooUserErrorMessage('string')).toBeUndefined()
      expect(odooUserErrorMessage(null)).toBeUndefined()
    })
  })
})
