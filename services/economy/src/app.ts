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

app.on('error', (err) => {
  logger.error(err, 'Uncaught error')
})

app.on('timeout', (err) => {
  logger.error(err, 'Timeout')
})

app.use(loggerMiddlewares.pre)
app.use(loggerMiddlewares.post)

// Checks the token core attaches. Health and API docs paths stay open
// (serviceAuth's exempt list). Before the body parser: a call without a
// valid token is refused before its body is read.
app.use(serviceAuthFromConfig(config.serviceAuth))
app.use(koaBody({ multipart: true, patchKoa: true }))

app.use(errorHandler())

app.use(api.routes())

export default app
