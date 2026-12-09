import { errorMessage, logger } from '@onecore/utilities'

import {
  serviceAxios,
  serviceBaseUrls,
  serviceClient,
  type ServiceName,
} from '../adapters/service-auth'
import { getServiceToken } from '../services/auth-service/service-token'

/**
 * Checks that core's own service token gets through every service's token
 * check, the way a CronJob's calls do: no request behind them, so no staff
 * member, so core's client-credentials token.
 *
 * Calls a path no service has, once through each of core's two transports
 * (the axios instance and the openapi-fetch middleware). Each service checks
 * the token before routing, so it answers 404 only when it accepted the
 * token; a refusal comes back from core as 502. Reads no data and writes
 * nothing, so it can run in any environment.
 *
 * Only meaningful with the services in `enforce`: in `log` they let every call
 * through. The services' own `service-auth: caller` lines for this path are
 * the full evidence.
 */

const SMOKE_PATH = '/service-token-smoke'

// openapi-fetch needs a paths type; this one path answers 404 everywhere.
type SmokePaths = {
  '/service-token-smoke': {
    get: { responses: { 404: { content: never } } }
  }
}

type Transport = 'axios' | 'fetch'

export type SmokeResult = {
  service: ServiceName
  transport: Transport
  ok: boolean
  status: number | 'error'
}

const result = (
  service: ServiceName,
  transport: Transport,
  status: number
): SmokeResult => ({ service, transport, ok: status === 404, status })

const callViaAxios = async (
  service: ServiceName,
  url: string
): Promise<SmokeResult> => {
  try {
    const response = await serviceAxios.get(`${url}${SMOKE_PATH}`, {
      validateStatus: () => true,
    })
    return result(service, 'axios', response.status)
  } catch (err: unknown) {
    logger.error(
      { service, transport: 'axios', error: errorMessage(err) },
      'service-token-smoke: call failed'
    )
    return { service, transport: 'axios', ok: false, status: 'error' }
  }
}

const callViaFetch = async (
  service: ServiceName,
  url: string
): Promise<SmokeResult> => {
  try {
    const { response } = await serviceClient<SmokePaths>(service, {
      baseUrl: url,
    }).GET(SMOKE_PATH)
    return result(service, 'fetch', response.status)
  } catch (err: unknown) {
    logger.error(
      { service, transport: 'fetch', error: errorMessage(err) },
      'service-token-smoke: call failed'
    )
    return { service, transport: 'fetch', ok: false, status: 'error' }
  }
}

/** Runs the check and logs each result. True when every call got through. */
export const runServiceTokenSmoke = async (): Promise<boolean> => {
  // Without a token every call would go out bare, and a service still in
  // `log` would answer 404 anyway: fail here instead of passing.
  if (!(await getServiceToken())) {
    logger.error(
      'service-token-smoke: core has no service token (is AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_ID set, and does Keycloak answer?)'
    )
    return false
  }

  const results = await Promise.all(
    serviceBaseUrls().flatMap(({ service, url }) => [
      callViaAxios(service, url),
      callViaFetch(service, url),
    ])
  )
  for (const r of results) {
    if (r.ok) logger.info(r, 'service-token-smoke: accepted')
    else logger.error(r, 'service-token-smoke: not accepted')
  }
  return results.every((r) => r.ok)
}

if (require.main === module) {
  runServiceTokenSmoke()
    .then((ok) => {
      logger.info({ ok }, 'service-token-smoke: done')
      if (!ok) process.exitCode = 1
    })
    .catch((err: unknown) => {
      logger.error({ error: errorMessage(err) }, 'service-token-smoke failed')
      process.exitCode = 1
    })
}
