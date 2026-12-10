import {
  AxiosError,
  isAxiosError,
  type AxiosInstance,
  type AxiosResponse,
} from 'axios'
import createClient, {
  type Client,
  type ClientOptions,
  type Middleware,
} from 'openapi-fetch'
import {
  isServiceAuthExemptPath,
  loggedAxios,
  SERVICE_AUTH_HEADER,
  SERVICE_AUTH_REJECTED,
} from '@onecore/utilities'
import config from '../common/config'
import {
  getServiceToken,
  handleServiceAuthRejection,
} from '../services/auth-service/service-token'

/**
 * Attaches core's service token (see service-token.ts) to every call core
 * makes to an onecore service, whichever HTTP client the adapter uses:
 *
 * - `serviceAxios`: the shared axios instance (`loggedAxios`).
 * - `withServiceAuth(instance)`: an axios instance an adapter creates itself.
 * - `serviceClient(service, options)`: an `openapi-fetch` client.
 *
 * Only the services' configured base URLs get a token, and on those not the
 * paths every service leaves open (/health and the API docs). The same axios
 * instance also calls Keycloak (core's own token request), Microsoft Graph and
 * the APIM documents API, which must never see it.
 *
 * Why and how, with the service side: DOCS_Service_Auth.md next to this file.
 */

export type ServiceName =
  | 'leasing'
  | 'property-management'
  | 'contacts'
  | 'communication'
  | 'work-order'
  | 'property-base'
  | 'economy'
  | 'inspection'
  | 'keys'
  | 'file-storage'

// Read on every call: tests change config, and it is cheap.
const SERVICE_BASE_URLS: Record<ServiceName, () => string> = {
  leasing: () => config.tenantsLeasesService.url,
  'property-management': () => config.propertyInfoService.url,
  contacts: () => config.contactsService.url,
  communication: () => config.communicationService.url,
  'work-order': () => config.workOrderService.url,
  'property-base': () => config.propertyBaseService.url,
  economy: () => config.economyService.url,
  inspection: () => config.inspectionService.url,
  keys: () => config.keysService.url,
  'file-storage': () => config.fileStorageService.url,
}

/** Every service core calls, with its configured base URL. */
export const serviceBaseUrls = (): { service: ServiceName; url: string }[] =>
  Object.entries(SERVICE_BASE_URLS).map(([service, url]) => ({
    // Object.entries loses the key type; the keys are ServiceName.
    service: service as ServiceName,
    url: url(),
  }))

const parseUrl = (url: string): URL | undefined => {
  try {
    return new URL(url)
  } catch {
    return undefined
  }
}

/** `url`'s path below `base`, or undefined when `url` is not under it. */
const pathUnder = (url: URL, base: URL): string | undefined => {
  if (url.origin !== base.origin) return undefined
  const basePath = base.pathname.replace(/\/+$/, '')
  if (basePath === '') return url.pathname
  if (url.pathname === basePath) return '/'
  if (url.pathname.startsWith(`${basePath}/`)) {
    return url.pathname.slice(basePath.length)
  }
  return undefined
}

/**
 * The service `url` belongs to and the path below its base URL, or
 * undefined for any other URL. Never throws: it runs on every request of the
 * shared axios instance.
 */
const serviceCall = (
  url: string
): { service: ServiceName; path: string } | undefined => {
  const parsed = parseUrl(url)
  if (!parsed) return undefined
  for (const [name, baseUrl] of Object.entries(SERVICE_BASE_URLS)) {
    const base = parseUrl(baseUrl())
    const path = base && pathUnder(parsed, base)
    // Object.entries loses the key type; the keys are ServiceName.
    if (path !== undefined) return { service: name as ServiceName, path }
  }
  return undefined
}

/** The service `url` belongs to, or undefined for any other URL. */
export const serviceForUrl = (url: string): ServiceName | undefined =>
  serviceCall(url)?.service

const bearerToken = (authorization: unknown): string | undefined =>
  typeof authorization === 'string' && authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : undefined

// A refusal by the service's token check, not a 401 the route itself chose.
const isServiceAuthRejection = (
  status: number,
  header: string | null | undefined
) => status === 401 && header === SERVICE_AUTH_REJECTED

const withAuthInstalled = new WeakSet<AxiosInstance>()

/**
 * Adds the service-token interceptors to `instance`, once, and returns it.
 * A refused token is logged and evicted (handleServiceAuthRejection), and the
 * response becomes a 502, as from `serviceClient`: a fault between core and
 * the service, never a 401, which a frontend would take as "logged out". The
 * request's own `validateStatus` then decides, as for any other 502, whether
 * the call resolves or rejects.
 */
export const withServiceAuth = <T extends AxiosInstance>(instance: T): T => {
  if (withAuthInstalled.has(instance)) return instance
  withAuthInstalled.add(instance)

  instance.interceptors.request.use(async (request) => {
    // Checked before asking for a token: core's own token request to
    // Keycloak runs on this instance too, and must not wait for itself.
    const call = serviceCall(instance.getUri(request))
    if (!call) return request
    // The service lets these through without a token. Skipping it keeps
    // core's health probes from waiting on Keycloak.
    if (isServiceAuthExemptPath(call.path)) return request
    if (request.headers.has('Authorization')) return request
    const token = await getServiceToken()
    if (token) request.headers.set('Authorization', `Bearer ${token}`)
    return request
  })

  /** True when `response` is the service refusing the token; logs it. */
  const noteRejection = (response: AxiosResponse): boolean => {
    const header: unknown = response.headers[SERVICE_AUTH_HEADER]
    if (
      !isServiceAuthRejection(
        response.status,
        typeof header === 'string' ? header : undefined
      )
    ) {
      return false
    }
    const url = instance.getUri(response.config)
    const service = serviceForUrl(url)
    if (!service) return false
    handleServiceAuthRejection(
      bearerToken(response.config.headers.get('Authorization')),
      {
        service,
        method: (response.config.method ?? 'get').toUpperCase(),
        path: parseUrl(url)?.pathname ?? url,
        status: response.status,
      }
    )
    return true
  }

  // Settles the refusal as axios settles a 502 from the service.
  const asBadGateway = (response: AxiosResponse) => {
    const badGateway: AxiosResponse = {
      ...response,
      status: 502,
      statusText: 'Bad Gateway',
    }
    const validateStatus = response.config.validateStatus
    if (!validateStatus || validateStatus(502)) return badGateway
    return Promise.reject(
      new AxiosError(
        'Request failed with status code 502',
        AxiosError.ERR_BAD_RESPONSE,
        response.config,
        response.request,
        badGateway
      )
    )
  }

  instance.interceptors.response.use(
    (response) => (noteRejection(response) ? asBadGateway(response) : response),
    (error: unknown) => {
      if (
        isAxiosError(error) &&
        error.response &&
        noteRejection(error.response)
      ) {
        return asBadGateway(error.response)
      }
      return Promise.reject(error)
    }
  )
  return instance
}

/** The shared axios instance, attaching the service token. */
export const serviceAxios = withServiceAuth(loggedAxios)

/**
 * openapi-fetch middleware attaching the service token, with the same skips
 * as the axios interceptor: no token on the open paths, and an
 * `Authorization` header the call already sets is kept. A refused token comes
 * back as 502: a fault between core and the service, not the caller's, and
 * never a 401, which a frontend would take as "logged out".
 */
export const serviceAuthFetchMiddleware = (
  service: ServiceName
): Middleware => ({
  async onRequest({ request }) {
    // The path below the service's configured base URL. A client built with
    // another base URL falls back to the whole path, which is never exempt,
    // so it still gets a token.
    const url = new URL(request.url)
    const base = parseUrl(SERVICE_BASE_URLS[service]())
    const path = (base && pathUnder(url, base)) ?? url.pathname
    if (isServiceAuthExemptPath(path)) return request
    if (request.headers.has('Authorization')) return request
    const token = await getServiceToken()
    if (token) request.headers.set('Authorization', `Bearer ${token}`)
    return request
  },
  async onResponse({ request, response }) {
    if (
      !isServiceAuthRejection(
        response.status,
        response.headers.get(SERVICE_AUTH_HEADER)
      )
    ) {
      return response
    }
    handleServiceAuthRejection(
      bearerToken(request.headers.get('Authorization')),
      {
        service,
        method: request.method,
        path: new URL(request.url).pathname,
        status: response.status,
      }
    )
    return new Response(response.body, {
      status: 502,
      headers: response.headers,
    })
  },
})

/** An openapi-fetch client for `service` that attaches the service token. */
export const serviceClient = <Paths extends object>(
  service: ServiceName,
  options: ClientOptions
): Client<Paths> => {
  const client = createClient<Paths>(options)
  client.use(serviceAuthFetchMiddleware(service))
  return client
}
