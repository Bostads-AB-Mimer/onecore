import app from './app'
import { logger } from '@onecore/utilities'
import { startLeaseCache } from './common/lease-cache'
import { archivedLeaseCache } from './common/archived-lease-cache'
import {
  fetchAllLeasesForCache,
  fetchLeasesUpdatedSinceForCache,
} from './services/lease-service/adapters/tenfast/tenfast-lease-search-adapter'
import { startXpandEndedLeaseCache } from './common/xpand-ended-lease-cache'
import { getAllEndedLeasesForSearch } from './services/lease-service/adapters/xpand/ended-lease-adapter'

const PORT = process.env.PORT || 5020
app.listen(PORT, () => {
  logger.info(`listening on http://localhost:${PORT}`)
})

startLeaseCache(fetchAllLeasesForCache, fetchLeasesUpdatedSinceForCache)
// refresh() catches and logs its own errors; the catch is a safety net
archivedLeaseCache.refresh().catch(() => {})
startXpandEndedLeaseCache(getAllEndedLeasesForSearch).catch(() => {})
