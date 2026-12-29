import { logger } from '@onecore/utilities'
import {
  createUser,
  IdentityLink,
  KeycloakUser,
  listAllUsers,
  listIdentityLinks,
  NewKeycloakUser,
  updateUser,
} from '../services/auth-service/keycloak-admin-adapter'
import {
  GraphUser,
  listUsers as listGraphUsers,
} from '../adapters/microsoft-graph-adapter'
import { AdapterResult } from '../adapters/types'

export type Provisioning = {
  listIdentityLinks: (
    userId: string
  ) => Promise<AdapterResult<IdentityLink[], string>>
  createUser: (
    u: NewKeycloakUser
  ) => Promise<AdapterResult<{ id: string }, string>>
}

type Deps = {
  listKeycloakUsers: () => Promise<AdapterResult<KeycloakUser[], string>>
  listGraphUsers: () => Promise<AdapterResult<GraphUser[], string>>
  updateKeycloakUser: (
    u: KeycloakUser
  ) => Promise<AdapterResult<undefined, string>>
  /** Creates Keycloak users for employees who have none. Off when left out. */
  provisioning?: Provisioning
  dryRun?: boolean
}

export type SyncReport = {
  total: number
  created: number
  updated: number
  skipped: number
  missing: number
  failed: number
  dryRun: boolean
}

// Mimer's employees are the enabled Entra accounts whose employeeId starts with "YY".
const isEmployee = (user: GraphUser) =>
  user.accountEnabled === true && /^yy/i.test(user.employeeId ?? '')

// A few stale links are expected, e.g. an Entra account that was deleted and
// recreated under the same UPN. More than one mismatch per ten matches suggests
// that links no longer hold the object id (e.g. the provider was replaced under
// the same alias), and then every new link would be wrong.
const MATCHES_REQUIRED_PER_MISMATCH = 10

// How many mismatching links an abort lists, to keep the log entry small.
const MISMATCHES_LOGGED_ON_ABORT = 10

type LinkMismatch = { userId: string; identityProvider: string }

/**
 * Creates the employees who have no Keycloak account, and returns the created
 * accounts.
 *
 * A new account is linked to Entra by object id. A wrong link would lock the
 * person out, and a second account with the same link breaks login for both, so
 * every existing link is read first: nobody is created unless the links are
 * readable and, apart from a few stale ones, hold the object id for the users
 * we can compare, and anyone already linked (e.g. under an older UPN) is left
 * out.
 */
async function createMissingEmployees(
  { listIdentityLinks, createUser }: Provisioning,
  keycloakUsers: KeycloakUser[],
  graphByUpn: Map<string, GraphUser>,
  report: SyncReport
): Promise<KeycloakUser[]> {
  const usernames = new Set(keycloakUsers.map((u) => u.username.toLowerCase()))
  const missing = [...graphByUpn].filter(
    ([upn, user]) => isEmployee(user) && !usernames.has(upn)
  )
  if (missing.length === 0) return []

  const abort = (reason: string, details: Record<string, unknown> = {}) => {
    logger.error(
      { reason, missing: missing.length, ...details },
      'sync-keycloak-entra-id-attributes.createSkipped'
    )
    report.failed += 1
    return []
  }

  const linkedEntraIds = new Set<string>()
  const matchesByProvider = new Map<string, number>()
  const mismatches: LinkMismatch[] = []
  for (const user of keycloakUsers) {
    const links = await listIdentityLinks(user.id)
    if (!links.ok)
      return abort(`identity links unreadable: ${links.err}`, {
        userId: user.id,
      })
    const entraId = graphByUpn.get(user.username.toLowerCase())?.id
    for (const link of links.data) {
      // Also for a link we can't compare or that mismatches: whoever holds
      // this id must not get a second account.
      linkedEntraIds.add(link.userId)
      if (!entraId) continue
      if (link.userId === entraId) {
        matchesByProvider.set(
          link.identityProvider,
          (matchesByProvider.get(link.identityProvider) ?? 0) + 1
        )
      } else {
        mismatches.push({
          userId: user.id,
          identityProvider: link.identityProvider,
        })
      }
    }
  }

  // Entra is the provider whose links hold the object id. Links to any other
  // provider say nothing about the format and are left out of the check.
  const [entra, ...otherProviders] = matchesByProvider
  if (!entra) {
    return abort(
      mismatches.length > 0
        ? 'identity links do not hold the Entra object id'
        : 'could not tell which identity provider is Entra',
      { mismatches: mismatches.slice(0, MISMATCHES_LOGGED_ON_ABORT) }
    )
  }
  if (otherProviders.length > 0) {
    return abort('could not tell which identity provider is Entra', {
      providers: [...matchesByProvider.keys()],
    })
  }
  const [identityProvider, matched] = entra
  const staleLinks = mismatches.filter(
    (m) => m.identityProvider === identityProvider
  )
  if (staleLinks.length * MATCHES_REQUIRED_PER_MISMATCH > matched) {
    return abort('too many identity links do not hold the Entra object id', {
      matched,
      mismatched: staleLinks.length,
      mismatches: staleLinks.slice(0, MISMATCHES_LOGGED_ON_ABORT),
    })
  }
  for (const staleLink of staleLinks) {
    logger.warn(
      staleLink,
      'sync-keycloak-entra-id-attributes.identityLinkMismatch'
    )
  }

  const created: KeycloakUser[] = []
  for (const [username, user] of missing) {
    if (linkedEntraIds.has(user.id)) {
      logger.warn(
        { username },
        'sync-keycloak-entra-id-attributes.alreadyLinkedUnderOtherUsername'
      )
      continue
    }
    if (report.dryRun) {
      logger.info({ username }, 'sync-keycloak-entra-id-attributes.wouldCreate')
      report.created += 1
      continue
    }
    const profile = {
      username,
      email: user.mail || user.userPrincipalName,
      firstName: user.givenName ?? undefined,
      lastName: user.surname ?? undefined,
    }
    const result = await createUser({
      ...profile,
      identityLink: {
        identityProvider,
        userId: user.id,
        userName: user.userPrincipalName,
      },
    })
    if (!result.ok) {
      logger.error(
        { username, err: result.err },
        'sync-keycloak-entra-id-attributes.createFailed'
      )
      report.failed += 1
      continue
    }
    logger.info(`created ${username}`)
    report.created += 1
    created.push({ id: result.data.id, ...profile, enabled: true })
  }
  return created
}

export async function syncKeycloakEntraIdAttributes(
  deps: Deps
): Promise<SyncReport> {
  const kcResult = await deps.listKeycloakUsers()
  if (!kcResult.ok) throw new Error(`Keycloak list failed: ${kcResult.err}`)

  const graphResult = await deps.listGraphUsers()
  if (!graphResult.ok) throw new Error(`Graph list failed: ${graphResult.err}`)

  const graphByUpn = new Map<string, GraphUser>()
  for (const g of graphResult.data) {
    if (g.userPrincipalName) {
      graphByUpn.set(g.userPrincipalName.toLowerCase(), g)
    }
  }

  const report: SyncReport = {
    total: kcResult.data.length,
    created: 0,
    updated: 0,
    skipped: 0,
    missing: 0,
    failed: 0,
    dryRun: deps.dryRun ?? false,
  }

  // Before the attributes, so new users get theirs in the same run and can be
  // referenced as managers.
  const createdUsers = deps.provisioning
    ? await createMissingEmployees(
        deps.provisioning,
        kcResult.data,
        graphByUpn,
        report
      )
    : []
  const keycloakUsers = [...kcResult.data, ...createdUsers]

  // Maps every Keycloak user's UPN (== username) to their Keycloak id, so a Graph
  // manager UPN can be resolved to the manager's Keycloak id with no extra calls.
  const kcIdByUpn = new Map<string, string>()
  for (const u of keycloakUsers) {
    const upn = (u.username || u.email || '').toLowerCase()
    if (upn) kcIdByUpn.set(upn, u.id)
  }

  // Attributes synced from Microsoft Graph to Keycloak. The Graph property name
  // is reused as the Keycloak attribute key. Null Graph values are skipped — we
  // never clear an existing Keycloak value from a sync run.
  const SYNCED_ATTRIBUTES = [
    'employeeId',
    'mobilePhone',
    'jobTitle',
    'officeLocation',
  ] as const

  // Derived from the Graph `manager` relationship rather than a flat property, so
  // handled separately from SYNCED_ATTRIBUTES. Listed here for dry-run reporting.
  const MANAGER_ATTRIBUTES = ['managerUpn', 'managerId'] as const

  for (const kcUser of keycloakUsers) {
    const key = (kcUser.username || kcUser.email || '').toLowerCase()
    const match = graphByUpn.get(key)
    if (!match) {
      report.missing += 1
      continue
    }
    const mergedAttributes: Record<string, string[]> = {
      ...(kcUser.attributes ?? {}),
    }
    let hasChanges = false
    for (const attr of SYNCED_ATTRIBUTES) {
      const graphValue = match[attr]
      if (!graphValue) continue
      const current = kcUser.attributes?.[attr]?.[0]
      if (current === graphValue) continue
      mergedAttributes[attr] = [graphValue]
      hasChanges = true
    }
    // manager is a Graph relationship, not a flat attribute. Store the manager's
    // UPN (readable) and their resolved Keycloak id (downstream apps match it to the
    // manager's token `sub`). Same policy as scalars: never clear on a null value.
    const managerUpn = match.managerUpn
    if (managerUpn) {
      if (kcUser.attributes?.managerUpn?.[0] !== managerUpn) {
        mergedAttributes.managerUpn = [managerUpn]
        hasChanges = true
      }
      const managerId = kcIdByUpn.get(managerUpn.toLowerCase())
      if (managerId && kcUser.attributes?.managerId?.[0] !== managerId) {
        mergedAttributes.managerId = [managerId]
        hasChanges = true
      }
    }
    if (!hasChanges) {
      report.skipped += 1
      continue
    }
    const merged: KeycloakUser = {
      ...kcUser,
      attributes: mergedAttributes,
    }
    if (deps.dryRun) {
      const changedAttrs = [...SYNCED_ATTRIBUTES, ...MANAGER_ATTRIBUTES].filter(
        (attr) => mergedAttributes[attr]?.[0] !== kcUser.attributes?.[attr]?.[0]
      )
      logger.info(
        { username: merged.username, changedAttrs },
        'sync-keycloak-entra-id-attributes.wouldUpdate'
      )
      report.updated += 1
      continue
    }
    const updateResult = await deps.updateKeycloakUser(merged)
    if (updateResult.ok) {
      logger.info(`updated ${merged.username}`)
      report.updated += 1
    } else {
      logger.warn(`failed to update ${merged.username}`)
      report.failed += 1
      logger.error(
        { userId: kcUser.id, err: updateResult.err },
        'sync-keycloak-entra-id-attributes.updateFailed'
      )
    }
  }

  return report
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run')
  if (dryRun) {
    logger.info('sync-keycloak-entra-id-attributes running in --dry-run mode')
  }
  syncKeycloakEntraIdAttributes({
    listKeycloakUsers: listAllUsers,
    listGraphUsers,
    updateKeycloakUser: updateUser,
    provisioning: { listIdentityLinks, createUser },
    dryRun,
  }).then((report) => {
    logger.info(report, 'sync-keycloak-entra-id-attributes complete')
    if (report.failed > 0) {
      throw new Error(`Sync completed with ${report.failed} failures`)
    }
  })
}
