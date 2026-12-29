import { logger } from '@onecore/utilities'
import {
  syncKeycloakEntraIdAttributes,
  type Provisioning,
} from '../sync-keycloak-entra-id-attributes'
import type {
  IdentityLink,
  KeycloakUser,
} from '../../services/auth-service/keycloak-admin-adapter'
import type { GraphUser } from '../../adapters/microsoft-graph-adapter'
import * as factory from '../../../test/factories'

/** An employee in Entra, with object id `entra-<name>`. */
function employee(name: string, over: Partial<GraphUser> = {}): GraphUser {
  return factory.graphUser.build({
    id: `entra-${name}`,
    userPrincipalName: `${name}@x.se`,
    givenName: name,
    surname: 'Ek',
    employeeId: 'YY1',
    ...over,
  })
}

/** A Keycloak realm in memory. Users are linked to Entra as `entra-<name>`. */
function realm(names: string[]) {
  const users: KeycloakUser[] = names.map((n) =>
    factory.keycloakUser.build({
      id: `kc-${n}`,
      username: `${n}@x.se`,
      attributes: { employeeId: ['YY1'] },
    })
  )
  const links = new Map<string, IdentityLink[]>(
    names.map((n) => [
      `kc-${n}`,
      [{ identityProvider: 'microsoft', userId: `entra-${n}` }],
    ])
  )
  const created: Parameters<Provisioning['createUser']>[0][] = []
  const provisioning: Provisioning = {
    listIdentityLinks: async (id) => ({ ok: true, data: links.get(id) ?? [] }),
    createUser: async (input) => {
      created.push(input)
      return { ok: true, data: { id: `kc-new-${created.length}` } }
    },
  }
  return { users, links, created, provisioning }
}

async function run(
  r: ReturnType<typeof realm>,
  graph: GraphUser[],
  dryRun = false
) {
  const updates: KeycloakUser[] = []
  const report = await syncKeycloakEntraIdAttributes({
    listKeycloakUsers: async () => ({ ok: true, data: r.users }),
    listGraphUsers: async () => ({ ok: true, data: graph }),
    updateKeycloakUser: async (u) => {
      updates.push(u)
      return { ok: true, data: undefined }
    },
    provisioning: r.provisioning,
    dryRun,
  })
  return { report, updates }
}

// Ten employees who already have a correctly linked Keycloak account.
const TEN_LINKED = Array.from({ length: 10 }, (_, i) => `linked${i}`)

describe('syncKeycloakEntraIdAttributes creating missing employees', () => {
  afterEach(() => jest.restoreAllMocks())

  it('creates a missing employee linked to their Entra account', async () => {
    // Arrange
    const r = realm(['ann'])

    // Act
    const { report } = await run(r, [
      employee('ann'),
      employee('bo', { userPrincipalName: 'Bo@x.se', mail: 'bo.ek@x.se' }),
    ])

    // Assert
    expect(r.created).toEqual([
      {
        username: 'bo@x.se',
        email: 'bo.ek@x.se',
        firstName: 'bo',
        lastName: 'Ek',
        identityLink: {
          identityProvider: 'microsoft',
          userId: 'entra-bo',
          userName: 'Bo@x.se',
        },
      },
    ])
    expect(report).toMatchObject({ created: 1, failed: 0 })
  })

  it('uses the UPN as email when the employee has no mail in Entra', async () => {
    // Arrange
    const r = realm(['ann'])

    // Act
    await run(r, [employee('ann'), employee('bo', { mail: null })])

    // Assert
    expect(r.created[0].email).toBe('bo@x.se')
  })

  it('gives a new account its attributes in the same run', async () => {
    // Arrange
    const r = realm(['ann'])

    // Act
    const { updates } = await run(r, [
      employee('ann'),
      employee('bo', { jobTitle: 'Städare', officeLocation: 'Service' }),
    ])

    // Assert
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({
      id: 'kc-new-1',
      firstName: 'bo',
      attributes: {
        employeeId: ['YY1'],
        jobTitle: ['Städare'],
        officeLocation: ['Service'],
      },
    })
  })

  it('links an existing employee to a manager created in the same run', async () => {
    // Arrange
    const r = realm(['ann'])

    // Act
    const { updates } = await run(r, [
      employee('ann', { managerUpn: 'bo@x.se' }),
      employee('bo'),
    ])

    // Assert
    const ann = updates.find((u) => u.id === 'kc-ann')
    expect(ann?.attributes?.managerId).toEqual(['kc-new-1'])
  })

  it.each([
    ['has no employeeId', { employeeId: null }],
    ['has an employeeId without YY', { employeeId: 'K12' }],
    ['is disabled in Entra', { accountEnabled: false }],
    ['has no enabled state in Entra', { accountEnabled: null }],
  ])('does not create a user who %s', async (_, over) => {
    // Arrange
    const r = realm(['ann'])

    // Act
    const { report } = await run(r, [employee('ann'), employee('bo', over)])

    // Assert
    expect(r.created).toEqual([])
    expect(report.created).toBe(0)
  })

  it('does not create a second account for someone whose UPN changed', async () => {
    // Arrange
    const r = realm(['ann', 'oldname'])

    // Act
    const { report } = await run(r, [
      employee('ann'),
      employee('newname', { id: 'entra-oldname' }),
    ])

    // Assert
    expect(r.created).toEqual([])
    expect(report).toMatchObject({ created: 0, missing: 1 })
  })

  it('creates nobody when no existing link holds the Entra object id', async () => {
    // Arrange
    const r = realm(['ann'])
    r.links.set('kc-ann', [
      { identityProvider: 'microsoft', userId: 'something-else' },
    ])
    const logError = jest.spyOn(logger, 'error')

    // Act
    const { report } = await run(r, [employee('ann'), employee('bo')])

    // Assert
    expect(r.created).toEqual([])
    expect(report.failed).toBe(1)
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'identity links do not hold the Entra object id',
        mismatches: [{ userId: 'kc-ann', identityProvider: 'microsoft' }],
      }),
      'sync-keycloak-entra-id-attributes.createSkipped'
    )
  })

  it('still creates when one link among many is stale, and names the stale one', async () => {
    // Arrange
    const r = realm([...TEN_LINKED, 'ann'])
    // Ann's Entra account was recreated under the same UPN, so her link holds
    // the old object id.
    r.links.set('kc-ann', [
      { identityProvider: 'microsoft', userId: 'entra-ann-old' },
    ])
    const logWarn = jest.spyOn(logger, 'warn')

    // Act
    const { report } = await run(r, [
      ...TEN_LINKED.map((n) => employee(n)),
      employee('ann'),
      employee('bo'),
    ])

    // Assert
    expect(r.created.map((c) => c.username)).toEqual(['bo@x.se'])
    expect(report).toMatchObject({ created: 1, failed: 0 })
    expect(logWarn).toHaveBeenCalledWith(
      { userId: 'kc-ann', identityProvider: 'microsoft' },
      'sync-keycloak-entra-id-attributes.identityLinkMismatch'
    )
  })

  it('creates nobody when more than one link in ten is stale', async () => {
    // Arrange
    const linked = TEN_LINKED.slice(0, 9)
    const r = realm([...linked, 'ann'])
    r.links.set('kc-ann', [
      { identityProvider: 'microsoft', userId: 'entra-ann-old' },
    ])

    // Act
    const { report } = await run(r, [
      ...linked.map((n) => employee(n)),
      employee('ann'),
      employee('bo'),
    ])

    // Assert
    expect(r.created).toEqual([])
    expect(report).toMatchObject({ created: 0, failed: 1 })
  })

  it('does not create a second account for the holder of a stale link', async () => {
    // Arrange
    const r = realm([...TEN_LINKED, 'ann'])
    // Ann's UPN was reused: her old account is linked to the object id that
    // now belongs to Bo's Entra account.
    r.links.set('kc-ann', [
      { identityProvider: 'microsoft', userId: 'entra-bo' },
    ])

    // Act
    const { report } = await run(r, [
      ...TEN_LINKED.map((n) => employee(n)),
      employee('ann'),
      employee('bo'),
    ])

    // Assert
    expect(r.created).toEqual([])
    expect(report).toMatchObject({ created: 0, failed: 0 })
  })

  it('ignores a mismatching link to another identity provider', async () => {
    // Arrange
    const r = realm(['ann'])
    r.links.set('kc-ann', [
      { identityProvider: 'microsoft', userId: 'entra-ann' },
      { identityProvider: 'other-idp', userId: 'another-format' },
    ])

    // Act
    const { report } = await run(r, [employee('ann'), employee('bo')])

    // Assert
    expect(r.created[0].identityLink.identityProvider).toBe('microsoft')
    expect(report).toMatchObject({ created: 1, failed: 0 })
  })

  it('creates nobody when no existing user has an identity link', async () => {
    // Arrange
    const r = realm(['ann'])
    r.links.set('kc-ann', [])

    // Act
    const { report } = await run(r, [employee('ann'), employee('bo')])

    // Assert
    expect(r.created).toEqual([])
    expect(report).toMatchObject({ created: 0, failed: 1 })
  })

  it('creates nobody when two identity providers hold the Entra object id', async () => {
    // Arrange
    const r = realm(['ann', 'cia'])
    r.links.set('kc-cia', [
      { identityProvider: 'other-idp', userId: 'entra-cia' },
    ])

    // Act
    const { report } = await run(r, [
      employee('ann'),
      employee('cia'),
      employee('bo'),
    ])

    // Assert
    expect(r.created).toEqual([])
    expect(report).toMatchObject({ created: 0, failed: 1 })
  })

  it('creates nobody when the links cannot be read, but still syncs attributes', async () => {
    // Arrange
    const r = realm(['ann'])
    r.provisioning.listIdentityLinks = async () => ({
      ok: false,
      err: 'forbidden',
    })
    const logError = jest.spyOn(logger, 'error')

    // Act
    const { report, updates } = await run(r, [
      employee('ann', { jobTitle: 'Chef' }),
      employee('bo'),
    ])

    // Assert
    expect(r.created).toEqual([])
    expect(updates.map((u) => u.id)).toEqual(['kc-ann'])
    expect(report).toMatchObject({ created: 0, updated: 1, failed: 1 })
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'identity links unreadable: forbidden',
        userId: 'kc-ann',
      }),
      'sync-keycloak-entra-id-attributes.createSkipped'
    )
  })

  it('counts a failed creation and carries on with the next', async () => {
    // Arrange
    const r = realm(['ann'])
    const create = r.provisioning.createUser
    r.provisioning.createUser = async (input) =>
      input.username === 'bo@x.se'
        ? { ok: false, err: 'conflict' }
        : create(input)

    // Act
    const { report } = await run(r, [
      employee('ann'),
      employee('bo'),
      employee('cia'),
    ])

    // Assert
    expect(r.created.map((c) => c.username)).toEqual(['cia@x.se'])
    expect(report).toMatchObject({ created: 1, failed: 1 })
  })

  it('only reports what it would create in a dry run', async () => {
    // Arrange
    const r = realm(['ann'])

    // Act
    const { report, updates } = await run(
      r,
      [employee('ann'), employee('bo')],
      true
    )

    // Assert
    expect(r.created).toEqual([])
    expect(updates).toEqual([])
    expect(report).toMatchObject({ created: 1, dryRun: true })
  })
})
