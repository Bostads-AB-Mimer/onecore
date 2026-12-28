import KoaRouter from '@koa/router'

import { routes as bookingRoutes } from './services/booking-service'
import { routes as healthRoutes } from './services/health-service'

const router = new KoaRouter()

bookingRoutes(router)
healthRoutes(router)

export default router
