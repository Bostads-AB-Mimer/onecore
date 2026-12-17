/**
 * Which Keycloak realm roles a request needs, by path and method.
 *
 * requireRole is ANY-of, so a list means "one of these".
 */
export const requiredRolesFor = (rawPath: string, method: string): string[] => {
  // @koa/router matches paths case-insensitively, so compare in lower case —
  // otherwise POST /V1/contacts reaches the handler but is gated as api-access.
  const path = rawPath.toLowerCase()

  if (path.startsWith('/scan-receipt')) return ['scanner-upload']

  // Exact match (one route): a startsWith prefix would also grant the role to
  // parametric sibling routes under /leases, which this rule must not cover.
  if (/^\/leases\/for-csc\/?$/.test(path) && method === 'GET') {
    return ['csc:get', 'api-access']
  }

  // Exact match (one route): a startsWith prefix would also grant the role to
  // parametric sibling routes under /invoices.
  if (/^\/invoices\/notify-batch\/?$/.test(path) && method === 'POST') {
    return ['invoice-notify:post', 'api-access']
  }

  // Exact match (one route), consistent with the single-route rules above.
  if (
    /^\/v1\/tenant-notifications\/lease-termination-confirmation\/?$/.test(
      path
    ) &&
    method === 'POST'
  ) {
    return ['tenant-notifications:lease-termination', 'api-access']
  }

  // Lets an integration (Tenfast) email an invoice without the broad
  // api-access role. Exact match, so no other /v1/invoices route opens up.
  if (/^\/v1\/invoices\/[^/]+\/send$/.test(path) && method === 'POST') {
    return ['invoices:send-email', 'api-access']
  }

  // Lets an integration (Homepal) read every rental block, active and
  // historical, and the block reasons without the broad api-access role.
  // Exact match, so no other /residences route opens up. The optional
  // trailing slash mirrors the router, which is not strict about it.
  if (
    /^\/residences\/(rental-blocks\/all|block-reasons)\/?$/.test(path) &&
    method === 'GET'
  ) {
    return ['rental-blocks:read', 'api-access']
  }

  // Lets an integration (Homepal) list properties without the broad
  // api-access role. Exact match (one route): a prefix rule would also open
  // /properties/search and /properties/:propertyCode and everything nested
  // under them.
  if (/^\/properties\/?$/.test(path) && method === 'GET') {
    return ['properties:read', 'api-access']
  }

  // Lets an integration (Homepal) read every lease, running and ended,
  // without the broad api-access role. Exact match, so /leases/export,
  // /leases/by-pnr and the other /leases routes stay on api-access. The route
  // itself limits what a token without api-access sees: only the fields in
  // LeaseSearchResultForIntegration, contacts as ids only, and no search on
  // q, name, sortBy=tenantName or buildingManager.
  if (/^\/leases\/search\/?$/.test(path) && method === 'GET') {
    return ['leases:read', 'api-access']
  }

  // Lets an integration (Homepal) page through every rental object without
  // the broad api-access role. Exact match: the route is declared as
  // '(.*)/rental-objects/search', so a prefix rule would also open the Excel
  // export at /rental-objects/search/export.
  if (/^\/rental-objects\/search\/?$/.test(path) && method === 'GET') {
    return ['rental-objects:read', 'api-access']
  }

  // Infobip email delivery-report webhook — authenticated via a Keycloak
  // service account (client_credentials) holding the infobip-webhook role.
  if (path.startsWith('/webhooks/infobip')) return ['infobip-webhook']

  // Creating a contact writes to Xpand, the system of record, and ONECore
  // cannot remove it again — so it is gated separately from reading, on
  // contacts:write alone: requireRole is ANY-of, so listing api-access
  // alongside it would open the write to every api-access holder.
  //
  // Relations are deliberately NOT gated on it. They mutate the contacts DB,
  // removal is a soft delete that keeps history, and a failed propagation
  // rolls the whole change back — so they are no more consequential than the
  // lease and invoice writes that already sit behind plain api-access, and
  // they fall through to it below.
  if (
    path.startsWith('/v1/contacts') &&
    !path.includes('/relations') &&
    (method === 'POST' || method === 'DELETE')
  ) {
    return ['contacts:write']
  }

  if (path.startsWith('/v1/contacts') && method === 'GET') {
    return ['api-access', 'contacts:read']
  }

  if (path.startsWith('/invoice-channels')) {
    return ['invoice-channels:read', 'api-access']
  }

  return ['api-access']
}
