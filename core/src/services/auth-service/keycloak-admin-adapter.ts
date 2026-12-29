import axios, { AxiosError } from 'axios'
import { loggedAxios, logger } from '@onecore/utilities'
import config from '../../common/config'
import { AdapterResult } from '../../adapters/types'

type GetUsersByRoleError =
  | 'keycloak_unreachable'
  | 'unauthorized'
  | 'forbidden'
  | 'role_not_found'
  | 'user_not_found'
  | 'conflict'
  | 'unknown'

// Shape of a user object returned by Keycloak's admin REST API
// (e.g. GET /admin/realms/{realm}/groups/{id}/members). `attributes` is an
// open-ended map of custom user attributes — each value is an array of strings
// in Keycloak, and the set of keys is realm-configurable.
export type KeycloakUser = {
  id: string
  username: string
  firstName?: string
  lastName?: string
  email?: string
  emailVerified?: boolean
  attributes?: Record<string, string[]>
  createdTimestamp?: number
  enabled?: boolean
  totp?: boolean
  disableableCredentialTypes?: string[]
  requiredActions?: string[]
  notBefore?: number
}

// A user's link to an external identity provider. For the Microsoft provider,
// `userId` is the user's Entra object id.
export type IdentityLink = {
  identityProvider: string
  userId: string
  userName?: string
}

export type NewKeycloakUser = {
  username: string
  email: string
  firstName?: string
  lastName?: string
  identityLink: IdentityLink
}

// client_credentials grant does not issue a refresh token — the client authenticates
// directly with its own credentials, so re-requesting a new token is the only option.
let cachedToken: { value: string; expiresAt: number } | null = null
// Holds the in-flight token request so concurrent callers share one request instead of
// each firing their own, preventing a thundering herd when the token expires.
let tokenPromise: Promise<string> | null = null

async function fetchNewToken(): Promise<string> {
  const { url, realm, clientId, clientSecret } = config.auth.keycloak
  const res = await axios.post(
    `${url}/realms/${realm}/protocol/openid-connect/token`,
    new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  )
  cachedToken = {
    value: res.data.access_token,
    // expires_in is in seconds; subtract 30 s in getAdminToken to renew before expiry
    expiresAt: Date.now() + res.data.expires_in * 1000,
  }
  return cachedToken.value
}

export async function getAdminToken(): Promise<string> {
  // Serve from cache if the token is still valid with 30 s to spare
  if (cachedToken && Date.now() < cachedToken.expiresAt - 30_000) {
    return cachedToken.value
  }
  // Deduplicate concurrent refresh attempts — only one HTTP call goes out
  if (!tokenPromise) {
    tokenPromise = fetchNewToken().finally(() => (tokenPromise = null))
  }
  return tokenPromise
}

export function invalidateAdminToken() {
  cachedToken = null
}

// Returns users with the role directly assigned (not via group).
// Kept for potential future use — prefixed with _ to satisfy lint.
async function _fetchUsersByRole(roleName: string, token: string) {
  const { url, realm } = config.auth.keycloak
  return loggedAxios.get(
    `${url}/admin/realms/${realm}/roles/${encodeURIComponent(roleName)}/users`,
    { headers: { Authorization: `Bearer ${token}` } }
  )
}

async function fetchGroupsByRole(roleName: string, token: string) {
  const { url, realm } = config.auth.keycloak
  return loggedAxios.get(
    `${url}/admin/realms/${realm}/roles/${encodeURIComponent(roleName)}/groups`,
    {
      headers: { Authorization: `Bearer ${token}` },
      validateStatus: (status) => status >= 200 && status < 300,
    }
  )
}

async function fetchGroupMembers(groupId: string, token: string) {
  const { url, realm } = config.auth.keycloak
  return loggedAxios.get(
    `${url}/admin/realms/${realm}/groups/${encodeURIComponent(groupId)}/members`,
    {
      params: { max: 1000, briefRepresentation: false },
      headers: { Authorization: `Bearer ${token}` },
      validateStatus: (status) => status >= 200 && status < 300,
    }
  )
}

// Keycloak's role-mapping is set on a single group, but users in its subgroups
// inherit the role too. `/groups/{id}/members` returns only direct members and
// has no flag to descend, so we walk the hierarchy via `/groups/{id}/children`
// and collect every descendant group id ourselves.
async function fetchGroupChildren(
  groupId: string,
  token: string,
  first: number
) {
  const { url, realm } = config.auth.keycloak
  return loggedAxios.get(
    `${url}/admin/realms/${realm}/groups/${encodeURIComponent(groupId)}/children`,
    {
      params: { first, max: GROUP_CHILDREN_PAGE_SIZE },
      headers: { Authorization: `Bearer ${token}` },
      validateStatus: (status) => status >= 200 && status < 300,
    }
  )
}

const GROUP_CHILDREN_PAGE_SIZE = 100

async function fetchAllChildren(
  groupId: string,
  token: string
): Promise<{ id: string }[]> {
  const children: { id: string }[] = []
  let first = 0
  while (true) {
    const res = await fetchGroupChildren(groupId, token, first)
    const page: { id: string }[] = Array.isArray(res.data) ? res.data : []
    children.push(...page)
    if (page.length < GROUP_CHILDREN_PAGE_SIZE) break
    first += GROUP_CHILDREN_PAGE_SIZE
  }
  return children
}

async function expandGroupTree(
  rootGroupIds: string[],
  token: string
): Promise<string[]> {
  const visited = new Set<string>()
  let frontier: string[] = []

  for (const id of rootGroupIds) {
    if (!visited.has(id)) {
      visited.add(id)
      frontier.push(id)
    }
  }

  while (frontier.length > 0) {
    const childrenPerGroup = await Promise.all(
      frontier.map((id) => fetchAllChildren(id, token))
    )
    const nextFrontier: string[] = []
    for (const children of childrenPerGroup) {
      for (const child of children) {
        if (!visited.has(child.id)) {
          visited.add(child.id)
          nextFrontier.push(child.id)
        }
      }
    }
    frontier = nextFrontier
  }

  return Array.from(visited)
}

async function fetchUsersByRoleViaGroups(roleName: string, token: string) {
  const groupsRes = await fetchGroupsByRole(roleName, token)
  const groups: { id: string }[] = Array.isArray(groupsRes.data)
    ? groupsRes.data
    : []

  if (groups.length === 0) return []

  const allGroupIds = await expandGroupTree(
    groups.map((g) => g.id),
    token
  )

  const memberResults = await Promise.all(
    allGroupIds.map((id) => fetchGroupMembers(id, token))
  )

  const seen = new Set<string>()
  const uniqueUsers: KeycloakUser[] = []

  for (const res of memberResults) {
    const members: KeycloakUser[] = Array.isArray(res.data) ? res.data : []
    for (const user of members) {
      if (!seen.has(user.id)) {
        seen.add(user.id)
        uniqueUsers.push(user)
      }
    }
  }

  return uniqueUsers
}

const PAGE_SIZE = 100

export async function listAllUsers(): Promise<
  AdapterResult<KeycloakUser[], GetUsersByRoleError>
> {
  try {
    const token = await getAdminToken()
    const { url, realm } = config.auth.keycloak
    const all: KeycloakUser[] = []
    let first = 0
    while (true) {
      const res = await loggedAxios.get<KeycloakUser[]>(
        `${url}/admin/realms/${realm}/users`,
        {
          params: {
            first,
            max: PAGE_SIZE,
            briefRepresentation: false,
          },
          headers: { Authorization: `Bearer ${token}` },
        }
      )
      const page: KeycloakUser[] = Array.isArray(res.data) ? res.data : []
      all.push(...page)
      if (page.length < PAGE_SIZE) break
      first += PAGE_SIZE
    }
    return { ok: true, data: all }
  } catch (err) {
    logger.error(err, 'keycloak-admin-adapter.listAllUsers')
    return mapAdminError(err)
  }
}

export async function getUserById(
  userId: string
): Promise<AdapterResult<KeycloakUser, GetUsersByRoleError>> {
  try {
    const token = await getAdminToken()
    const { url, realm } = config.auth.keycloak
    const res = await loggedAxios.get<KeycloakUser>(
      `${url}/admin/realms/${realm}/users/${encodeURIComponent(userId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        // leasing-adapter sets `axios.defaults.validateStatus` to accept <500
        // process-wide. Without this, a 404 resolves and Keycloak's error body
        // is returned as a "user". Same guard as fetchGroupsByRole/-Members.
        validateStatus: (status) => status >= 200 && status < 300,
      }
    )
    return { ok: true, data: res.data }
  } catch (err) {
    logger.error(err, 'keycloak-admin-adapter.getUserById')
    return mapAdminError(err)
  }
}

export async function updateUser(
  user: KeycloakUser
): Promise<AdapterResult<undefined, GetUsersByRoleError>> {
  try {
    const token = await getAdminToken()
    const { url, realm } = config.auth.keycloak
    await loggedAxios.put(
      `${url}/admin/realms/${realm}/users/${encodeURIComponent(user.id)}`,
      user,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    return { ok: true, data: undefined }
  } catch (err) {
    logger.error(err, 'keycloak-admin-adapter.updateUser')
    return mapAdminError(err)
  }
}

export async function listIdentityLinks(
  userId: string
): Promise<AdapterResult<IdentityLink[], GetUsersByRoleError>> {
  try {
    const token = await getAdminToken()
    const { url, realm } = config.auth.keycloak
    const res = await loggedAxios.get<IdentityLink[]>(
      `${url}/admin/realms/${realm}/users/${encodeURIComponent(userId)}/federated-identity`,
      {
        headers: { Authorization: `Bearer ${token}` },
        validateStatus: (status) => status >= 200 && status < 300,
      }
    )
    return { ok: true, data: res.data }
  } catch (err: unknown) {
    logger.error(describeError(err), 'keycloak-admin-adapter.listIdentityLinks')
    if (err instanceof AxiosError && err.response?.status === 404)
      return { ok: false, err: 'user_not_found', statusCode: 404 }
    return mapAdminError(err)
  }
}

// Creates a user already linked to their identity provider account, so their
// first login lands in this account instead of Keycloak's "account already
// exists" flow.
export async function createUser(
  user: NewKeycloakUser
): Promise<AdapterResult<{ id: string }, GetUsersByRoleError>> {
  try {
    const token = await getAdminToken()
    const { url, realm } = config.auth.keycloak
    const { identityLink, ...profile } = user
    const res = await loggedAxios.post(
      `${url}/admin/realms/${realm}/users`,
      { ...profile, enabled: true, federatedIdentities: [identityLink] },
      {
        headers: { Authorization: `Bearer ${token}` },
        validateStatus: (status) => status === 201,
      }
    )
    // Keycloak answers with an empty body and the new user's URL.
    const id = String(res.headers.location ?? '')
      .split('/')
      .pop()
    if (!id) return { ok: false, err: 'unknown', statusCode: 502 }
    return { ok: true, data: { id } }
  } catch (err: unknown) {
    logger.error(describeError(err), 'keycloak-admin-adapter.createUser')
    return mapAdminError(err)
  }
}

// Never the raw error: an AxiosError carries the admin token in its headers.
// `reason` is Keycloak's own explanation of a 400 or 409, e.g. which field
// is already taken.
function describeError(err: unknown) {
  const body: unknown =
    err instanceof AxiosError ? err.response?.data : undefined
  const reason =
    typeof body === 'object' &&
    body !== null &&
    'errorMessage' in body &&
    typeof body.errorMessage === 'string'
      ? body.errorMessage
      : undefined
  return {
    status: err instanceof AxiosError ? err.response?.status : undefined,
    error: err instanceof Error ? err.message : String(err),
    reason,
  }
}

function mapAdminError(
  err: unknown
): AdapterResult<never, GetUsersByRoleError> {
  if (err instanceof AxiosError) {
    if (!err.response)
      return { ok: false, err: 'keycloak_unreachable', statusCode: 502 }
    const status = err.response.status
    if (status === 401)
      return { ok: false, err: 'unauthorized', statusCode: status }
    if (status === 403)
      return { ok: false, err: 'forbidden', statusCode: status }
    if (status === 404)
      return { ok: false, err: 'role_not_found', statusCode: status }
    if (status === 409)
      return { ok: false, err: 'conflict', statusCode: status }
    return { ok: false, err: 'unknown', statusCode: status }
  }
  return { ok: false, err: 'unknown', statusCode: 500 }
}

export async function getUsersByRole(
  roleName: string
): Promise<AdapterResult<KeycloakUser[], GetUsersByRoleError>> {
  try {
    const token = await getAdminToken()
    try {
      const data = await fetchUsersByRoleViaGroups(roleName, token)
      return { ok: true, data }
    } catch (error) {
      // Token may have been revoked — clear cache and retry once with a fresh token
      if (error instanceof AxiosError && error.response?.status === 401) {
        cachedToken = null
        const freshToken = await getAdminToken()
        const data = await fetchUsersByRoleViaGroups(roleName, freshToken)
        return { ok: true, data }
      }
      throw error
    }
  } catch (error) {
    logger.error(error, 'keycloak-admin-adapter.getUsersByRole')
    if (error instanceof AxiosError) {
      if (!error.response)
        return { ok: false, err: 'keycloak_unreachable', statusCode: 502 }
      const status = error.response.status
      if (status === 401)
        return { ok: false, err: 'unauthorized', statusCode: status }
      if (status === 403)
        return { ok: false, err: 'forbidden', statusCode: status }
      if (status === 404)
        return { ok: false, err: 'role_not_found', statusCode: status }
      return {
        ok: false,
        err: 'unknown',
        statusCode: status,
      }
    }
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}
