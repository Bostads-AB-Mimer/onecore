import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-body'
import cors from '@koa/cors'

import api from './api'

import {
  logger,
  loggerMiddlewares,
  serviceAuthFromConfig,
} from '@onecore/utilities'
import { koaSwagger } from 'koa2-swagger-ui'
import { routes as swaggerRoutes } from './routes/swagger'
import serviceAuthSettings from './config/service-auth'

const app = new Koa()

// Configure CORS with specific options
app.use(
  cors({
    origin: '*', // Allow all origins
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'Accept'],
    exposeHeaders: ['Content-Length', 'Date', 'X-Request-Id'],
    maxAge: 5, // Preflight requests are cached for 5 seconds
    credentials: true, // Allow credentials (cookies, authorization headers, etc)
  })
)

// No compression here on purpose: the only consumer is core, in-cluster,
// where gzip measured ~4-5ms CPU to save ~0.3-2.5ms of transfer. Core
// compresses the browser hop, which is where the 17x ratio pays.
app.use(
  koaSwagger({
    routePrefix: '/swagger',
    swaggerOptions: {
      url: '/swagger.json',
      defaultModelsExpandDepth: '-1',
      tryItOutEnabled: true,
      displayRequestDuration: true,
      persistAuthorization: true,
      tagsSorter: 'alpha',
    },
  })
)

app.on('error', (err) => {
  logger.error(err)
})

app.use(loggerMiddlewares.pre)
app.use(loggerMiddlewares.post)

const publicRouter = new KoaRouter()

swaggerRoutes(publicRouter)
app.use(publicRouter.routes())

// After the swagger routes, so they stay public, and before the body
// parser: a call without a valid token is refused before its body is read.
app.use(serviceAuthFromConfig(serviceAuthSettings))

const koaBodyMiddleware = bodyParser({
  multipart: false,
  urlencoded: true,
})

// /components/analyze-image accepts up to two base64 images of 14M chars each
// (~28MB of JSON). Matches core's jsonLimit so bodies forwarded by the proxy
// aren't rejected here with 413. Every other route keeps koa-body's 1mb
// default.
const ANALYZE_IMAGE_PATH = '/components/analyze-image'
const largeJsonBodyMiddleware = bodyParser({
  multipart: false,
  urlencoded: true,
  jsonLimit: '50mb',
})

app.use(async (ctx, next) => {
  const contentType = ctx.request.headers['content-type'] || ''
  if (contentType.includes('multipart/form-data')) {
    return await next()
  }

  if (ctx.path.endsWith(ANALYZE_IMAGE_PATH)) {
    return await largeJsonBodyMiddleware(ctx, next)
  }

  return await koaBodyMiddleware(ctx, next)
})

app.use(api.routes())

export default app
