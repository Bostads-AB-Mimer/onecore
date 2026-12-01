import Koa from 'koa'
import bodyParser from 'koa-bodyparser'
import cors from '@koa/cors'

import api from './api'
import { errorHandler, logger, loggerMiddlewares } from '@onecore/utilities'
import {
  WORK_ORDER_MESSAGE_MAX_FILE_BYTES,
  WORK_ORDER_MESSAGE_MAX_FILES,
} from '@onecore/types'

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

// A work order message may carry WORK_ORDER_MESSAGE_MAX_FILES images of up to
// WORK_ORDER_MESSAGE_MAX_FILE_BYTES each, base64 encoded (4/3 of the raw
// size). The margin covers the message text and the JSON around it, so that
// the update route, not the body parser, answers for a file over the limit.
const JSON_BODY_MARGIN_BYTES = 1024 * 1024
const jsonLimitBytes =
  Math.ceil(
    (WORK_ORDER_MESSAGE_MAX_FILES * WORK_ORDER_MESSAGE_MAX_FILE_BYTES * 4) / 3
  ) + JSON_BODY_MARGIN_BYTES

// koa-bodyparser types jsonLimit as a string; the 'b' unit means bytes.
app.use(bodyParser({ jsonLimit: `${jsonLimitBytes}b` }))

app.use(
  swaggerMiddleware({
    serviceName: '@onecore/work-order',
    routes: [
      `${__dirname}/services/health-service/*.{ts,js}`,
      `${__dirname}/services/work-order-service/*.{ts,js}`,
    ],
  })
)

// Log the start and completion of all incoming requests
app.use(loggerMiddlewares.pre)
app.use(loggerMiddlewares.post)

app.use(api.routes())

export default app
