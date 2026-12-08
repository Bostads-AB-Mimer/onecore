import Koa, { DefaultContext, DefaultState } from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-body'
import cors from '@koa/cors'
import session from 'koa-session'
import { logger, loggerMiddlewares } from '@onecore/utilities'

import api from './api'
import { routes as authRoutes } from './services/auth-service'
import { MemoryStore } from './common/memory-store'

const app = new Koa()

app.keys = ['some secret hurr']

const CONFIG: Partial<session.opts<DefaultState, DefaultContext, unknown>> = {
  key: 'koa.sess' /** (string) cookie key (default is koa.sess) */,
  /** (number || 'session') maxAge in ms (default is 1 day) */
  /** 'session' will result in a cookie that expires when session/browser is closed */
  /** Warning: If a session cookie is stolen, this cookie will never expire */
  store: new MemoryStore(),
  maxAge: 86400000,
  autoCommit: true /** (boolean) automatically commit headers (default true) */,
  overwrite: true /** (boolean) can overwrite or not (default true) */,
  httpOnly: true /** (boolean) httpOnly or not (default true) */,
  signed: true /** (boolean) signed or not (default true) */,
  rolling: true /** (boolean) Force a session identifier cookie to be set on every response. The expiration is reset to the original maxAge, resetting the expiration countdown. (default is false) */,
  renew: false /** (boolean) renew session when session is nearly expired, so we can always keep user logged in. (default is false)*/,
  secure: false /** (boolean) secure cookie*/,
  sameSite: undefined,
}

app.use(session(CONFIG, app))

app.use(cors({ credentials: true }))

app.on('error', (err) => {
  logger.error(err)
})

app.use(bodyParser())

const publicRouter = new KoaRouter()

// Log the start and completion of all incoming requests
app.use(loggerMiddlewares.pre)
app.use(loggerMiddlewares.post)

// Public routes: login and the Keycloak/MSAL callback chain. They are mounted
// before the session gate so they are reachable without a session; everything
// after the gate requires one.
authRoutes(publicRouter)
app.use(publicRouter.routes())

// Session gate. Every route below requires an authenticated session. The check
// is on the session alone, not the path: a path-based exception (e.g. "let
// anything containing /auth/ through") can be defeated by putting that segment
// in front of another route, so authenticated access is decided by where a
// route is mounted relative to this gate, not by matching the request path.
app.use(async (ctx, next) => {
  if (process.env.DISABLE_AUTHENTICATION) {
    return next()
  }

  if (!ctx.session?.isAuthenticated) {
    ctx.status = 401
    return
  }

  return next()
})

app.use(api.routes())

export default app
