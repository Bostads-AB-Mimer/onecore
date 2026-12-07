import createClient, { type Middleware } from 'openapi-fetch'
import { z } from 'zod'
import { SERVICE_AUTH_HEADER, SERVICE_AUTH_REJECTED } from '@onecore/utilities'
import Config from '../../common/config'
import {
  getServiceToken,
  handleServiceAuthRejection,
} from '../../services/auth-service/service-token'
import { paths } from './generated/api-types'
import {
  CommonErr,
  AdapterResult,
  PaginatedResponse,
  PaginationMetaSchema,
  PaginationLinksSchema,
} from './types'

const serviceAuthMiddleware: Middleware = {
  async onRequest({ request }) {
    const token = await getServiceToken()
    if (token) request.headers.set('Authorization', `Bearer ${token}`)
    return request
  },
  async onResponse({ request, response }) {
    // The service refused core's token, or a call sent without one: a fault
    // between core and the service, not the caller's. Never pass it on as a
    // 401, which a frontend would take as "logged out".
    if (response.headers.get(SERVICE_AUTH_HEADER) === SERVICE_AUTH_REJECTED) {
      const auth = request.headers.get('Authorization')
      handleServiceAuthRejection(
        auth?.startsWith('Bearer ') ? auth.slice('Bearer '.length) : undefined,
        {
          service: 'keys',
          method: request.method,
          path: new URL(request.url).pathname,
          status: response.status,
        }
      )
      return new Response(response.body, {
        status: 502,
        headers: response.headers,
      })
    }
    return response
  },
}

export const client = () => {
  const c = createClient<paths>({
    baseUrl: Config.keysService.url,
    headers: { 'Content-Type': 'application/json' },
  })
  c.use(serviceAuthMiddleware)
  return c
}

export function mapFetchError(response: { status: number }): CommonErr {
  const status = response.status
  if (status === 400) return 'bad-request'
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not-found'
  if (status === 409) return 'conflict'
  if (status === 503) return 'unavailable'
  return 'unknown'
}

export function ok<T>(data: T): AdapterResult<T, never> {
  return { ok: true, data }
}

export function fail<E extends CommonErr>(err: E): AdapterResult<never, E> {
  return { ok: false, err }
}

export function parsePaginated<S extends z.ZodTypeAny>(
  itemSchema: S,
  data: unknown
): PaginatedResponse<z.output<S>> {
  const obj = data as Record<string, unknown>
  return {
    content: z.array(itemSchema).parse(obj.content),
    _meta: PaginationMetaSchema.parse(obj._meta),
    _links: z.array(PaginationLinksSchema).parse(obj._links),
  }
}
