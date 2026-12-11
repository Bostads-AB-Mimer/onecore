import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { AppContext } from '@src/context'
import type { ContactWriter } from '@src/adapters/contact-writer'

// The token check logs through the utilities logger itself, and this
// package's jest setup mocks pino with an object that has no log methods.
// A no-op pino keeps that logger usable without reaching Elasticsearch.
jest.mock('pino', () => {
  const noop = () => undefined
  const pinoLogger = {
    info: noop,
    warn: noop,
    error: noop,
    debug: noop,
    trace: noop,
    fatal: noop,
    child: () => pinoLogger,
  }
  return jest.fn(() => pinoLogger)
})

// The app reads SERVICE_AUTH__* through its config when it loads, so it is
// loaded after the env is set, in its own module registry.
const ENV = {
  SERVICE_AUTH__MODE: 'enforce',
  SERVICE_AUTH__ISSUER: 'http://keycloak.test/realms/onecore',
  SERVICE_AUTH__JWKS_URL: 'http://127.0.0.1:9/unused',
  SERVICE_AUTH__AUDIENCE: 'onecore-services',
  SERVICE_AUTH__SERVICE_CLIENTS: 'onecore-core',
}

// No request in this file gets past the token check, so nothing writes;
// this writer only makes sure of that.
const refusingContactWriter: ContactWriter = {
  async createContact() {
    throw new Error('Refusing to create a contact from the test suite.')
  },
}

let server: Server
let baseUrl: string
let ctx: AppContext
beforeAll(async () => {
  Object.assign(process.env, ENV)
  jest.isolateModules(() => {
    const config = jest.requireActual('@src/common/config').default
    const { makeAppContext } = jest.requireActual('@src/context')
    const { makeApp } = jest.requireActual('@src/app')
    ctx = makeAppContext(config, { contactWriter: refusingContactWriter })
    server = makeApp(ctx).listen(0)
  })
  await new Promise((resolve) => server.once('listening', resolve))
  // A server listening on a TCP port reports an AddressInfo, never a string.
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  for (const key of Object.keys(ENV)) delete process.env[key]
  await new Promise((resolve) => server.close(resolve))
  await Promise.allSettled([
    ctx.infrastructure.xpandDb.close(),
    ctx.infrastructure.contactsDb.close(),
  ])
})

describe('service auth in enforce', () => {
  it('rejects a call without a token', async () => {
    // Act
    const res = await fetch(`${baseUrl}/__service-auth-probe`)

    // Assert
    expect(res.status).toBe(401)
    expect(res.headers.get('x-onecore-service-auth')).toBe('rejected')
  })

  it('refuses a call without a token before parsing its body', async () => {
    // Act
    const res = await fetch(`${baseUrl}/__service-auth-probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"not json',
    })

    // Assert
    expect(res.status).toBe(401)
    expect(res.headers.get('x-onecore-service-auth')).toBe('rejected')
  })

  it('keeps the API docs route open', async () => {
    // Act
    const res = await fetch(`${baseUrl}/openapi.json`)

    // Assert
    expect(res.status).not.toBe(401)
  })
})
