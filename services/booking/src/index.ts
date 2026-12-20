import app from './app'
import config from './common/config'
import { logger } from '@onecore/utilities'

app.listen(config.port, () => {
  logger.info(`listening on http://localhost:${config.port}`)
  logger.info(`Swagger exposed on http://localhost:${config.port}/swagger`)
})
