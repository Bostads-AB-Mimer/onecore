import { z } from 'zod'
import { zodToOpenApiSchemas } from '@onecore/utilities'

import { Contact, Lease } from '../schemas/lease'

/**
 * Guards "all tenants are contacts" for schemas/lease.ts: a tenant carries every
 * Contact field (may add/narrow, never drop/loosen). The compile-time assertion is
 * authoritative; the runtime test documents intent and keeps the suite non-empty.
 */
type ContactType = z.infer<typeof Contact>
type TenantType = NonNullable<z.infer<typeof Lease>['tenants']>[number]

// Fails tsc if a tenant stops being assignable to a Contact — fix lease.ts, not this.
const _assertTenantIsContact = (tenant: TenantType): ContactType => tenant
void _assertTenantIsContact

describe('Contact / tenant schema sync', () => {
  // Converter output is untyped JSON; the casts name the paths this test reads
  const contactJson = zodToOpenApiSchemas('Contact', Contact).Contact as {
    properties: Record<string, unknown>
  }
  const leaseJson = zodToOpenApiSchemas('Lease', Lease).Lease as {
    properties: { tenants: { items: { properties: Record<string, unknown> } } }
  }
  const tenantProps = leaseJson.properties.tenants.items.properties

  it('lists every Contact field in the converted schema', () => {
    expect(Object.keys(contactJson.properties).sort()).toEqual(
      Object.keys(Contact.shape).sort()
    )
  })

  it('carries every Contact field on a tenant (all tenants are contacts)', () => {
    for (const field of Object.keys(contactJson.properties)) {
      expect(tenantProps).toHaveProperty(field)
    }
  })
})
