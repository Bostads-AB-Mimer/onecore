import { requiredRolesFor } from '../route-roles'

describe('requiredRolesFor', () => {
  it('gates creating a contact on contacts:write alone', () => {
    expect(requiredRolesFor('/v1/contacts', 'POST')).toEqual(['contacts:write'])
  })

  it('gates making leasing re-pull contacts on contacts:write alone', () => {
    expect(requiredRolesFor('/v1/contacts/sync-to-leasing', 'POST')).toEqual([
      'contacts:write',
    ])
  })

  // Relations are reversible, so they sit with the other caseworker writes
  // rather than behind the Xpand-write role. Pinned in both directions so
  // neither policy drifts into the other.
  it('does not gate relation writes on contacts:write', () => {
    expect(requiredRolesFor('/v1/contacts/P1/relations', 'POST')).toEqual([
      'api-access',
    ])
    expect(
      requiredRolesFor('/v1/contacts/P1/relations/god_man/P2', 'DELETE')
    ).toEqual(['api-access'])
  })

  it('lets api-access or contacts:read read contacts', () => {
    expect(requiredRolesFor('/v1/contacts/P1', 'GET')).toEqual([
      'api-access',
      'contacts:read',
    ])
  })

  it('gates lease termination confirmation on its role or api-access', () => {
    expect(
      requiredRolesFor(
        '/v1/tenant-notifications/lease-termination-confirmation',
        'POST'
      )
    ).toEqual(['tenant-notifications:lease-termination', 'api-access'])
    expect(requiredRolesFor('/v1/tenant-notifications', 'POST')).toEqual([
      'api-access',
    ])
  })

  it('gates the integration invoice email on its role or api-access', () => {
    expect(requiredRolesFor('/v1/invoices/55123456/send', 'POST')).toEqual([
      'invoices:send-email',
      'api-access',
    ])
    expect(requiredRolesFor('/V1/Invoices/55123456/SEND', 'POST')).toEqual([
      'invoices:send-email',
      'api-access',
    ])
    // Only that one route: the role opens nothing else under /v1/invoices.
    expect(requiredRolesFor('/v1/invoices/55123456', 'GET')).toEqual([
      'api-access',
    ])
    expect(requiredRolesFor('/v1/invoices/55123456/send', 'GET')).toEqual([
      'api-access',
    ])
    expect(requiredRolesFor('/v1/invoices/a/b/send', 'POST')).toEqual([
      'api-access',
    ])
    // The internal property-tree route keeps plain api-access.
    expect(requiredRolesFor('/invoices/55123456/send', 'POST')).toEqual([
      'api-access',
    ])
  })

  it('gates reading all rental blocks and block reasons on its role or api-access', () => {
    expect(requiredRolesFor('/residences/rental-blocks/all', 'GET')).toEqual([
      'rental-blocks:read',
      'api-access',
    ])
    expect(requiredRolesFor('/residences/block-reasons', 'GET')).toEqual([
      'rental-blocks:read',
      'api-access',
    ])
    expect(requiredRolesFor('/Residences/Rental-Blocks/ALL', 'GET')).toEqual([
      'rental-blocks:read',
      'api-access',
    ])
    // The router also serves the paths with a trailing slash.
    expect(requiredRolesFor('/residences/rental-blocks/all/', 'GET')).toEqual([
      'rental-blocks:read',
      'api-access',
    ])
    expect(requiredRolesFor('/residences/block-reasons/', 'GET')).toEqual([
      'rental-blocks:read',
      'api-access',
    ])
    // Wrong method keeps plain api-access.
    expect(requiredRolesFor('/residences/rental-blocks/all', 'POST')).toEqual([
      'api-access',
    ])
    // Only those two routes: the role opens nothing nested under or beside them.
    expect(
      requiredRolesFor('/residences/rental-blocks/all/files', 'GET')
    ).toEqual(['api-access'])
    expect(requiredRolesFor('/residences/rental-blocks/search', 'GET')).toEqual(
      ['api-access']
    )
    expect(requiredRolesFor('/residences/rental-blocks/export', 'GET')).toEqual(
      ['api-access']
    )
    expect(requiredRolesFor('/x/residences/rental-blocks/all', 'GET')).toEqual([
      'api-access',
    ])
  })

  it('gates listing properties on its role or api-access', () => {
    expect(requiredRolesFor('/properties', 'GET')).toEqual([
      'properties:read',
      'api-access',
    ])
    expect(requiredRolesFor('/Properties', 'GET')).toEqual([
      'properties:read',
      'api-access',
    ])
    // The router also serves the path with a trailing slash.
    expect(requiredRolesFor('/properties/', 'GET')).toEqual([
      'properties:read',
      'api-access',
    ])
    // Wrong method keeps plain api-access.
    expect(requiredRolesFor('/properties', 'POST')).toEqual(['api-access'])
    // Only that one route: the role opens nothing nested under or beside it.
    expect(requiredRolesFor('/properties/search', 'GET')).toEqual([
      'api-access',
    ])
    expect(requiredRolesFor('/properties/1234-567', 'GET')).toEqual([
      'api-access',
    ])
    expect(requiredRolesFor('/properties/1234-567/kvv-area', 'GET')).toEqual([
      'api-access',
    ])
    expect(requiredRolesFor('/x/properties', 'GET')).toEqual(['api-access'])
    expect(requiredRolesFor('/rental-properties/1', 'GET')).toEqual([
      'api-access',
    ])
  })

  it.each(['/leases/search', '/Leases/Search', '/leases/search/'])(
    'gates the lease search on leases:read or api-access: %s',
    (path) => {
      // Act
      const roles = requiredRolesFor(path, 'GET')

      // Assert
      expect(roles).toEqual(['leases:read', 'api-access'])
    }
  )

  it.each([
    ['/leases/search', 'POST'],
    ['/leases/search/x', 'GET'],
    ['/x/leases/search', 'GET'],
    ['/leases/export', 'GET'],
    ['/leases/by-pnr/198001011234', 'GET'],
    ['/leases/by-contact-code/P158770', 'GET'],
    ['/leases/705-001-01-0101/1', 'GET'],
  ])('keeps %s %s on plain api-access', (path, method) => {
    // Act
    const roles = requiredRolesFor(path, method)

    // Assert
    expect(roles).toEqual(['api-access'])
  })

  it('keeps /leases/for-csc off leases:read', () => {
    // Act
    const roles = requiredRolesFor('/leases/for-csc', 'GET')

    // Assert
    expect(roles).not.toContain('leases:read')
  })

  it.each([
    '/rental-objects/search',
    '/Rental-Objects/SEARCH',
    // The router also serves the path with a trailing slash.
    '/rental-objects/search/',
  ])('gates the rental-object search on its role or api-access: %s', (path) => {
    expect(requiredRolesFor(path, 'GET')).toEqual([
      'rental-objects:read',
      'api-access',
    ])
  })

  it.each([
    ['/rental-objects/search', 'POST'],
    // Only the search: the role opens nothing nested under or beside it,
    // the Excel export included.
    ['/rental-objects/search/export', 'GET'],
    ['/rental-objects', 'GET'],
    ['/rental-objects/details', 'GET'],
    ['/x/rental-objects/search', 'GET'],
  ])('keeps %s %s on plain api-access', (path, method) => {
    expect(requiredRolesFor(path, method)).toEqual(['api-access'])
  })

  it('keeps the existing special cases', () => {
    expect(requiredRolesFor('/scan-receipt/x', 'POST')).toEqual([
      'scanner-upload',
    ])
    expect(requiredRolesFor('/leases/for-csc', 'GET')).toEqual([
      'csc:get',
      'api-access',
    ])
    expect(requiredRolesFor('/invoices/notify-batch', 'POST')).toEqual([
      'invoice-notify:post',
      'api-access',
    ])
    expect(requiredRolesFor('/webhooks/infobip/x', 'POST')).toEqual([
      'infobip-webhook',
    ])
    expect(requiredRolesFor('/invoice-channels/x', 'GET')).toEqual([
      'invoice-channels:read',
      'api-access',
    ])
  })

  // These three rules gate exactly one route, so a crafted sibling path under
  // the same prefix must fall back to api-access. A startsWith prefix would
  // instead grant the narrow role to /leases/:id/... or /invoices/:invoiceId/send.
  it('does not leak a single-route rule to sibling routes under its prefix', () => {
    // /leases/for-csc vs /leases/:id/... — a plain collision, no encoding needed.
    expect(requiredRolesFor('/leases/for-csc/home-insurance', 'GET')).toEqual([
      'api-access',
    ])
    expect(requiredRolesFor('/leases/for-csc/12345', 'GET')).toEqual([
      'api-access',
    ])
    // /invoices/notify-batch vs /invoices/:invoiceId/send, including the
    // encoded-slash form that collapses into one :invoiceId segment.
    expect(
      requiredRolesFor('/invoices/notify-batch/55123456/send', 'POST')
    ).toEqual(['api-access'])
    expect(
      requiredRolesFor('/invoices/notify-batch%2f..%2f55123456/send', 'POST')
    ).toEqual(['api-access'])
    // The tenant-notifications rule is exact too.
    expect(
      requiredRolesFor(
        '/v1/tenant-notifications/lease-termination-confirmation/x',
        'POST'
      )
    ).toEqual(['api-access'])
    // The legit exact paths still grant the role, trailing slash included.
    expect(requiredRolesFor('/leases/for-csc/', 'GET')).toEqual([
      'csc:get',
      'api-access',
    ])
    expect(requiredRolesFor('/invoices/notify-batch/', 'POST')).toEqual([
      'invoice-notify:post',
      'api-access',
    ])
  })

  it('falls back to api-access', () => {
    expect(requiredRolesFor('/leases/1', 'GET')).toEqual(['api-access'])
    expect(requiredRolesFor('/v1/contacts/P1', 'PUT')).toEqual(['api-access'])
  })

  it('is case-insensitive like the router', () => {
    expect(requiredRolesFor('/V1/Contacts', 'POST')).toEqual(['contacts:write'])
    expect(
      requiredRolesFor('/V1/contacts/P1/Relations/god_man/P2', 'DELETE')
    ).toEqual(['api-access'])
    expect(requiredRolesFor('/Scan-Receipt/x', 'POST')).toEqual([
      'scanner-upload',
    ])
    expect(
      requiredRolesFor(
        '/V1/Tenant-Notifications/Lease-Termination-Confirmation',
        'POST'
      )
    ).toEqual(['tenant-notifications:lease-termination', 'api-access'])
  })

  it('pins the method conjunctions on the special cases', () => {
    expect(requiredRolesFor('/leases/for-csc', 'POST')).toEqual(['api-access'])
    expect(requiredRolesFor('/invoices/notify-batch', 'GET')).toEqual([
      'api-access',
    ])
  })

  it('does not gate deletes outside contacts on contacts:write', () => {
    expect(requiredRolesFor('/keys/abc', 'DELETE')).toEqual(['api-access'])
  })
})
