import KoaRouter from '@koa/router'
import {
  HealthCheckTarget,
  pollSystemHealth,
  probe,
  SystemHealth,
} from '@onecore/utilities'
import config from '../../common/config'
import { db as rcoDb } from '../booking-service/adapters/rco/db'

const healthChecks: Map<string, SystemHealth> = new Map()

const subsystems: HealthCheckTarget[] = [
  {
    probe: async (): Promise<SystemHealth> =>
      probe(
        config.health.rcoDatabase.systemName,
        healthChecks,
        config.health.rcoDatabase.minimumMinutesBetweenRequests,
        async () => {
          await rcoDb('ZBookObjects').select('PkObject').limit(1)
        }
      ),
  },
]

export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /health:
   *   get:
   *     summary: Check system health status
   *     tags:
   *       - Health
   *     responses:
   *       '200':
   *         description: Health status of the service and the RCO database
   */
  router.get('(.*)/health', async (ctx) => {
    ctx.body = await pollSystemHealth('booking', subsystems)
  })
}
