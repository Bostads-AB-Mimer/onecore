import {
  syncKeycloakEntraIdAttributes,
  type Provisioning,
} from '../sync-keycloak-entra-id-attributes'
import type { KeycloakUser } from '../../services/auth-service/keycloak-admin-adapter'
import type { GraphUser } from '../../adapters/microsoft-graph-adapter'

function graphUser(name: string, over: Partial<GraphUser> = {}): GraphUser {
  return {
    id: `entra-${name}`,
    userPrincipalName: `${name}@x.se`,
    accountEnabled: true,
    givenName: name,
    surname: 'Ek',
    mail: null,
    employeeId: 'YY1',
    mobilePhone: null,
    jobTitle: null,
    officeLocation: null,
    managerUpn: null,
    ...over,
  }
}

/** A Keycloak realm in memory. Users are linked to Entra as `entra-<name>`. */
function realm(names: string[]) {
  const users: KeycloakUser[] = names.map((n) => ({
    id: `kc-${n}`,
    username: `${n}@x.se`,
    attributes: { employeeId: ['YY1'] },
  }))
  const links = new Map(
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

describe('syncKeycloakEntraIdAttributes creating missing employees', () => {
  it('creates a missing employee linked to their Entra account', async () => {
    const r = realm(['ann'])
    const { report } = await run(r, [
      graphUser('ann'),
      graphUser('bo', { userPrincipalName: 'Bo@x.se', mail: 'bo.ek@x.se' }),
    ])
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

  it('gives a new account its attributes in the same run', async () => {
    const r = realm(['ann'])
    const { updates } = await run(r, [
      graphUser('ann'),
      graphUser('bo', { jobTitle: 'Städare', officeLocation: 'Service' }),
    ])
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
    const r = realm(['ann'])
    const { updates } = await run(r, [
      graphUser('ann', { managerUpn: 'bo@x.se' }),
      graphUser('bo'),
    ])
    const ann = updates.find((u) => u.id === 'kc-ann')
    expect(ann?.attributes?.managerId).toEqual(['kc-new-1'])
  })

  it.each([
    ['has no employeeId', { employeeId: null }],
    ['has an employeeId without YY', { employeeId: 'K12' }],
    ['is disabled in Entra', { accountEnabled: false }],
  ])('does not create a user who %s', async (_, over) => {
    const r = realm(['ann'])
    const { report } = await run(r, [graphUser('ann'), graphUser('bo', over)])
    expect(r.created).toEqual([])
    expect(report.created).toBe(0)
  })

  it('does not create a second account for someone whose UPN changed', async () => {
    const r = realm(['ann', 'oldname'])
    const { report } = await run(r, [
      graphUser('ann'),
      graphUser('newname', { id: 'entra-oldname' }),
    ])
    expect(r.created).toEqual([])
    expect(report).toMatchObject({ created: 0, missing: 1 })
  })

  it('creates nobody when existing links do not hold the Entra object id', async () => {
    const r = realm(['ann'])
    r.links.set('kc-ann', [
      { identityProvider: 'microsoft', userId: 'something-else' },
    ])
    const { report } = await run(r, [graphUser('ann'), graphUser('bo')])
    expect(r.created).toEqual([])
    expect(report.failed).toBe(1)
  })

  it('creates nobody when the links cannot be read, but still syncs attributes', async () => {
    const r = realm(['ann'])
    r.provisioning.listIdentityLinks = async () => ({
      ok: false,
      err: 'forbidden',
    })
    const { report, updates } = await run(r, [
      graphUser('ann', { jobTitle: 'Chef' }),
      graphUser('bo'),
    ])
    expect(r.created).toEqual([])
    expect(updates.map((u) => u.id)).toEqual(['kc-ann'])
    expect(report).toMatchObject({ created: 0, updated: 1, failed: 1 })
  })

  it('counts a failed creation and carries on with the next', async () => {
    const r = realm(['ann'])
    const create = r.provisioning.createUser
    r.provisioning.createUser = async (input) =>
      input.username === 'bo@x.se'
        ? { ok: false, err: 'conflict' }
        : create(input)
    const { report } = await run(r, [
      graphUser('ann'),
      graphUser('bo'),
      graphUser('cia'),
    ])
    expect(r.created.map((c) => c.username)).toEqual(['cia@x.se'])
    expect(report).toMatchObject({ created: 1, failed: 1 })
  })

  it('only reports what it would create in a dry run', async () => {
    const r = realm(['ann'])
    const { report, updates } = await run(
      r,
      [graphUser('ann'), graphUser('bo')],
      true
    )
    expect(r.created).toEqual([])
    expect(updates).toEqual([])
    expect(report).toMatchObject({ created: 1, dryRun: true })
  })
})
