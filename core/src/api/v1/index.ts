import { OkapiRouter } from 'koa-okapi-router'

import { routes as contactsRoutes } from './contacts'
import { routes as invoicesRoutes } from './invoices'
import { routes as tenantNotificationsRoutes } from './tenant-notifications'
import { Config } from '@/common/config'

export const routes = (router: OkapiRouter, config: Config) => {
  contactsRoutes(router, config)
  invoicesRoutes(router, config)
  tenantNotificationsRoutes(router, config)
}
