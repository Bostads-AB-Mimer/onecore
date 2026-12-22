import request from 'supertest'
import type Koa from 'koa'

// This test loads the whole app, so it needs the real utilities, not the
// partial mock some suites' jest setup installs.
jest.unmock('@onecore/utilities')

// The app reads SERVICE_AUTH__* through its config when it loads, so it is
// loaded after the env is set, in its own module registry.
const ENV = {
  SERVICE_AUTH__MODE: 'enforce',
  SERVICE_AUTH__ISSUER: 'http://keycloak.test/realms/onecore',
  SERVICE_AUTH__JWKS_URL: 'http://127.0.0.1:9/unused',
  SERVICE_AUTH__AUDIENCE: 'onecore-services',
  SERVICE_AUTH__SERVICE_CLIENTS: 'onecore-core',
}

let app: Koa
beforeAll(() => {
  Object.assign(process.env, ENV)
  jest.isolateModules(() => {
    app = jest.requireActual<{ default: Koa }>('../app').default
  })
})
afterAll(() => {
  for (const key of Object.keys(ENV)) delete process.env[key]
})

describe('service auth in enforce', () => {
  it('refuses a call without a token before parsing its body', async () => {
    // Act
    const res = await request(app.callback())
      .post('/__service-auth-probe')
      .set('Content-Type', 'application/json')
      .send('{"not json')

    // Assert
    expect(res.status).toBe(401)
    expect(res.headers['x-onecore-service-auth']).toBe('rejected')
  })

  it('rejects a call without a token', async () => {
    // Act
    const res = await request(app.callback()).get('/__service-auth-probe')

    // Assert
    expect(res.status).toBe(401)
    expect(res.headers['x-onecore-service-auth']).toBe('rejected')
  })

  it('keeps the API docs route open', async () => {
    // Act
    const res = await request(app.callback()).get('/swagger.json')

    // Assert
    expect(res.status).toBe(200)
  })

  it('reads the mode from SERVICE_AUTH__MODE', () => {
    // Act
    let mode: string | undefined
    jest.isolateModules(() => {
      mode = jest.requireActual<{ default: { serviceAuth: { mode: string } } }>(
        '../common/config'
      ).default.serviceAuth.mode
    })

    // Assert
    expect(mode).toBe('enforce')
  })
})
