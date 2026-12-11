import Koa from 'koa'
import bodyParser from 'koa-bodyparser'
import cors from '@koa/cors'

import api from './api'
import errorHandler from './middlewares/error-handler'
import {
  logger,
  loggerMiddlewares,
  serviceAuthFromConfig,
} from '@onecore/utilities'
import config from './common/config'

const app = new Koa()

import { koaSwagger } from 'koa2-swagger-ui'
import { swaggerMiddleware } from './middlewares/swagger-middleware'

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

app.use(errorHandler())

app.use(
  swaggerMiddleware({
    serviceName: '@onecore/file-storage',
    routes: [
      `${__dirname}/services/health-service/*.{ts,js}`,
      `${__dirname}/services/file-storage-service/*.{ts,js}`,
    ],
  })
)

// Log the start and completion of all incoming requests
app.use(loggerMiddlewares.pre)
app.use(loggerMiddlewares.post)

// Checks the token core attaches. Health and API docs paths stay open
// (serviceAuth's exempt list). Before the body parser: a call without a
// valid token is refused before its body is read.
app.use(serviceAuthFromConfig(config.serviceAuth))
app.use(bodyParser({ jsonLimit: '50mb' }))

app.use(api.routes())

export default app
