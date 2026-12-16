import { SystemHealth } from '@onecore/utilities'
import makeApp from '@src/app'
import config from '@src/common/config'
import { makeAppContext } from '@src/context'
import { CoreClient, CoreRequest, CoreResult } from '@src/adapters/core-adapter'

export interface FakeCore extends CoreClient {
  calls: Array<{ accessToken: string; req: CoreRequest }>
  respondWith: (result: CoreResult) => void
  /** Answers requests to one path, ahead of respondWith's answer. */
  respondWithFor: (path: string, result: CoreResult) => void
}

export const makeFakeCore = (): FakeCore => {
  let next: CoreResult = { ok: true, statusCode: 200, data: {} }
  const calls: FakeCore['calls'] = []
  const byPath = new Map<string, CoreResult>()

  return {
    calls,
    respondWith: (result) => {
      next = result
    },
    respondWithFor: (path, result) => {
      byPath.set(path, result)
    },
    request: async (accessToken, req) => {
      calls.push({ accessToken, req })
      return byPath.get(req.path) ?? next
    },
    health: async (): Promise<SystemHealth> => ({
      name: 'core',
      status: 'active',
      timeStamp: new Date(),
    }),
  }
}

export const makeTestApp = () => {
  const coreClient = makeFakeCore()
  const app = makeApp(
    makeAppContext({ ...config, logging: { enabled: false } }, { coreClient })
  )
  return { app, coreClient }
}
