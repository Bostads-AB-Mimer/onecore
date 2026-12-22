import Koa from 'koa'
import bodyParser from 'koa-bodyparser'
import cors from '@koa/cors'
import { koaSwagger } from 'koa2-swagger-ui'
import { logger, loggerMiddlewares } from '@onecore/utilities'

import api from './api'
import errorHandler from './middlewares/error-handler'
import { swaggerMiddleware } from './middlewares/swagger-middleware'

const app = new Koa()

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

app.use(bodyParser())

app.use(
  swaggerMiddleware({
    serviceName: '@onecore/booking',
    routes: [
      `${__dirname}/services/health-service/*.{ts,js}`,
      `${__dirname}/services/booking-service/*.{ts,js}`,
    ],
  })
)

app.use(loggerMiddlewares.pre)
app.use(loggerMiddlewares.post)

app.use(api.routes())

export default app
