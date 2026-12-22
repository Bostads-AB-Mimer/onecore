import createClient from 'openapi-fetch'
import {
  errorMessage,
  logger,
  SERVICE_AUTH_HEADER,
  SERVICE_AUTH_REJECTED,
} from '@onecore/utilities'

import {
  serviceAxios,
  serviceBaseUrls,
  serviceClient,
  type ServiceName,
} from '../adapters/service-auth'
import { getServiceToken } from '../services/auth-service/service-token'

/**
 * Checks that every service enforces the token check and accepts core's own
 * token, the way a CronJob's calls need: no request behind them, so no staff
 * member, so core's client-credentials token.
 *
 * Calls a path no service has. Each service checks the token before routing,
 * so:
 * - without a token, a service that enforces answers 401 with the rejection
 *   header; one in `log` or `off` answers 404, which fails the check;
 * - with core's token, through each of core's two transports (the axios
 *   instance and the openapi-fetch middleware), it answers 404 only after
 *   accepting the token; a refusal comes back from core as 502.
 *
 * Reads no data and writes nothing, so it can run in any environment. The
 * services' own `service-auth: caller` lines for this path are the evidence
 * that the calls arrived as `onecore-core`.
 */

const SMOKE_PATH = '/service-token-smoke'

// openapi-fetch needs a paths type; this one path exists on no service.
type SmokePaths = {
  '/service-token-smoke': {
    get: { responses: { 401: { content: never }; 404: { content: never } } }
  }
}

type Call = 'no-token' | 'axios' | 'fetch'

export type SmokeResult = {
  service: ServiceName
  call: Call
  ok: boolean
  status: number | 'error'
}

const failed = (
  service: ServiceName,
  call: Call,
  err: unknown
): SmokeResult => {
  logger.error(
    { service, call, error: errorMessage(err) },
    'service-token-smoke: call failed'
  )
  return { service, call, ok: false, status: 'error' }
}

// A plain client: the call must go out without core's token.
const callWithoutToken = async (
  service: ServiceName,
  baseUrl: string
): Promise<SmokeResult> => {
  try {
    const { response } = await createClient<SmokePaths>({ baseUrl }).GET(
      SMOKE_PATH
    )
    const refused =
      response.status === 401 &&
      response.headers.get(SERVICE_AUTH_HEADER) === SERVICE_AUTH_REJECTED
    return { service, call: 'no-token', ok: refused, status: response.status }
  } catch (err: unknown) {
    return failed(service, 'no-token', err)
  }
}

const callViaAxios = async (
  service: ServiceName,
  baseURL: string
): Promise<SmokeResult> => {
  try {
    const response = await serviceAxios.get(SMOKE_PATH, {
      baseURL,
      validateStatus: () => true,
    })
    const status = response.status
    return { service, call: 'axios', ok: status === 404, status }
  } catch (err: unknown) {
    return failed(service, 'axios', err)
  }
}

const callViaFetch = async (
  service: ServiceName,
  baseUrl: string
): Promise<SmokeResult> => {
  try {
    const { response } = await serviceClient<SmokePaths>(service, {
      baseUrl,
    }).GET(SMOKE_PATH)
    const status = response.status
    return { service, call: 'fetch', ok: status === 404, status }
  } catch (err: unknown) {
    return failed(service, 'fetch', err)
  }
}

/** Runs the check and logs each result. `ok` when every call passed. */
export const runServiceTokenSmoke = async (): Promise<{
  ok: boolean
  results: SmokeResult[]
}> => {
  if (!(await getServiceToken())) {
    logger.error(
      'service-token-smoke: core has no service token (is AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_ID set, and does Keycloak answer?)'
    )
    return { ok: false, results: [] }
  }

  const results = await Promise.all(
    serviceBaseUrls().flatMap(({ service, url }) => [
      callWithoutToken(service, url),
      callViaAxios(service, url),
      callViaFetch(service, url),
    ])
  )
  for (const r of results) {
    if (r.ok) logger.info(r, 'service-token-smoke: as expected')
    else logger.error(r, 'service-token-smoke: not as expected')
  }
  return { ok: results.every((r) => r.ok), results }
}

/** The CronJob entry point: exit code 1 unless every call passed. */
export const main = async () => {
  try {
    const { ok } = await runServiceTokenSmoke()
    logger.info({ ok }, 'service-token-smoke: done')
    if (!ok) process.exitCode = 1
  } catch (err: unknown) {
    logger.error({ error: errorMessage(err) }, 'service-token-smoke failed')
    process.exitCode = 1
  }
}

if (require.main === module) {
  void main()
}
