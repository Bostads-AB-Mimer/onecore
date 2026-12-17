import KoaRouter from '@koa/router'
import { routes as offerRoutes } from './routes/offers'
import { routes as commentRoutes } from './routes/comments'
import { routes as contactRoutes } from './routes/contacts'
import { routes as leaseRoutes } from './routes/leases'
import { routes as listingRoutes } from './routes/listings'
import { routes as applicantsRoutes } from './routes/applicants'
import { routes as rentalObjectsRoutes } from './routes/rental-objects'
import { routes as listingTextContentRoutes } from './routes/listing-text-content'
import { routes as leaseSyncRoutes } from './routes/lease-sync'
import { routes as rentalObjectTypeSyncRoutes } from './routes/rental-object-type-sync'
import { routes as listingAreaTextContentRoutes } from './routes/listing-area-text-content'
import { routes as listSettingsRoutes } from './routes/list-settings'

export const routes = (router: KoaRouter) => {
  applicantsRoutes(router)
  offerRoutes(router)
  commentRoutes(router)
  leaseSyncRoutes(router)
  rentalObjectTypeSyncRoutes(router)
  leaseRoutes(router)
  contactRoutes(router)
  listingRoutes(router)
  rentalObjectsRoutes(router)
  listingTextContentRoutes(router)
  listingAreaTextContentRoutes(router)
  listSettingsRoutes(router)
}
