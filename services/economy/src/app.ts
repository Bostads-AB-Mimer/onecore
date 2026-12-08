import Koa from 'koa'
import { koaBody } from 'koa-body'
import cors from '@koa/cors'

import api from './api'
import {
  errorHandler,
  logger,
  loggerMiddlewares,
  serviceAuthFromConfig,
} from '@onecore/utilities'
import config from './common/config'

const app = new Koa()

app.use(cors())
app.use(koaBody({ multipart: true, patchKoa: true }))

app.on('error', (err) => {
  logger.error(err, 'Uncaught error')
})

app.on('timeout', (err) => {
  logger.error(err, 'Timeout')
})

app.use(loggerMiddlewares.pre)
app.use(loggerMiddlewares.post)

app.use(errorHandler())
// Checks the token core attaches. Health and API docs paths stay open
// (serviceAuth's exempt list).
app.use(serviceAuthFromConfig(config.serviceAuth))

app.use(api.routes())

export default app
