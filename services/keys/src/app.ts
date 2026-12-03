import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import cors from '@koa/cors'
import {
  logger,
  loggerMiddlewares,
  parseClientList,
  parseServiceAuthMode,
  serviceAuth,
} from '@onecore/utilities'
import api from './api'
import config from './common/config'
const app = new Koa()

import { koaSwagger } from 'koa2-swagger-ui'

import { routes as swagggerRoutes } from './services/swagger'

app.use(cors())

app.use(
  koaSwagger({
    routePrefix: '/swagger',
    swaggerOptions: {
      url: '/swagger.json',
    },
  })
)

app.on('error', (err) => {
  logger.error(err)
})

app.use(
  bodyParser({
    enableTypes: ['json', 'text'], // Skip multipart parsing
    formLimit: '10mb',
    jsonLimit: '10mb',
    textLimit: '10mb',
  })
)
app.use(loggerMiddlewares.pre)
app.use(loggerMiddlewares.post)

const publicRouter = new KoaRouter()
swagggerRoutes(publicRouter)
app.use(publicRouter.routes())

// After the swagger routes, so they stay public.
app.use(
  serviceAuth({
    mode: parseServiceAuthMode(config.serviceAuth.mode),
    issuer: config.serviceAuth.issuer,
    jwksUrl: config.serviceAuth.jwksUrl,
    audience: config.serviceAuth.audience,
    userClients: parseClientList(config.serviceAuth.userClients),
    serviceClients: parseClientList(config.serviceAuth.serviceClients),
  })
)

app.use(api.routes())
app.use(api.allowedMethods())

export default app
