import KoaRouter from '@koa/router'

import { routes as componentCategoriesRoutes } from './routes/component-categories'
import { routes as componentTypesRoutes } from './routes/component-types'
import { routes as componentSubtypesRoutes } from './routes/component-subtypes'
import { routes as componentModelsRoutes } from './routes/component-models'
import { routes as componentInstancesRoutes } from './routes/component-instances'
import { routes as componentInstallationsRoutes } from './routes/component-installations'
import { routes as componentEventsRoutes } from './routes/component-events'
import { routes as componentActionsRoutes } from './routes/component-actions'
import { routes as residencesRoutes } from './routes/residences'
import { routes as buildingsRoutes } from './routes/buildings'
import { routes as propertiesRoutes } from './routes/properties'
import { routes as parkingSpacesRoutes } from './routes/parking-spaces'
import { routes as staircasesRoutes } from './routes/staircases'
import { routes as roomsRoutes } from './routes/rooms'
import { routes as companiesRoutes } from './routes/companies'
import { routes as maintenanceUnitsRoutes } from './routes/maintenance-units'
import { routes as facilitiesRoutes } from './routes/facilities'
import { routes as documentsRoutes } from './routes/documents'
import { routes as aiAnalysisRoutes } from './routes/ai-analysis'
import { routes as aiScannerRoutes } from './routes/ai-scanner'
import { routes as apartmentTemperaturesRoutes } from './routes/apartment-temperatures'
import { routes as costCentersRoutes } from './routes/cost-centers'
import { routes as kvvAreasRoutes } from './routes/kvv-areas'
import { routes as marketAreasRoutes } from './routes/market-areas'
import { routes as propertyTreeRoutes } from './routes/property-tree'
import { routes as rentalObjectsRoutes } from './routes/rental-objects'

import { routes as healthRoutes } from './routes/health'

const router = new KoaRouter()

documentsRoutes(router)
componentCategoriesRoutes(router)
componentTypesRoutes(router)
componentSubtypesRoutes(router)
componentModelsRoutes(router)
componentInstancesRoutes(router)
componentInstallationsRoutes(router)
componentEventsRoutes(router)
componentActionsRoutes(router)
residencesRoutes(router)
buildingsRoutes(router)
propertiesRoutes(router)
parkingSpacesRoutes(router)
staircasesRoutes(router)
roomsRoutes(router)
companiesRoutes(router)
maintenanceUnitsRoutes(router)
facilitiesRoutes(router)
aiAnalysisRoutes(router)
aiScannerRoutes(router)
apartmentTemperaturesRoutes(router)
costCentersRoutes(router)
kvvAreasRoutes(router)
marketAreasRoutes(router)
rentalObjectsRoutes(router)
propertyTreeRoutes(router)
healthRoutes(router)

export default router
