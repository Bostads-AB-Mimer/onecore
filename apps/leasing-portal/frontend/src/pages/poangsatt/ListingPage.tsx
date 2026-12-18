import { ArrowLeft } from 'lucide-react'
import { Link, useLocation, useParams, useResolvedPath } from 'react-router-dom'
import {
  Badge,
  Button,
  FloorplanImage,
  SegmentedTabs,
  Skeleton,
} from '@onecore/ui'

import { BffRequestError } from '../../api/errors'
import { QueryError } from '../QueryError'
import { ListingNotes } from './ListingNotes'
import { ObjectInformation } from './ObjectInformation'
import { BOSTAD_TABS, stageForListingStatus, stageLabel } from './stages'
import { useBostadListing } from './useBostadListing'

/**
 * Where to go back to, when a list in the portal linked here (router state).
 * Only a path on this site: anything else is ignored. The origin check also
 * catches what a browser reads as another host, such as `//host` or `/\host`.
 */
const backTarget = (state: unknown): string | undefined => {
  if (!state || typeof state !== 'object' || !('from' in state)) return
  const { from } = state
  if (typeof from !== 'string' || !from.startsWith('/')) return
  const { origin } = window.location
  return new URL(from, origin).origin === origin ? from : undefined
}

/**
 * One apartment listing, at a URL that holds whatever stage the listing is in,
 * so a shared link keeps working. The tab follows the listing's status; Back
 * returns to the list that linked here, or to the list for the current stage.
 */
export function ListingPage() {
  const { listingId = '' } = useParams<{ listingId: string }>()
  const { state } = useLocation()
  // The listing URL stays bostad/poangsatt/annons/:id so shared links keep
  // working; its stage tabs live on the Bostad page.
  const bostadPath = useResolvedPath('../../..', { relative: 'path' }).pathname
  const {
    data: listing,
    isPending,
    isError,
    error,
  } = useBostadListing(listingId)

  const stage = listing ? stageForListingStatus(listing.status) : undefined
  const backTo =
    backTarget(state) ?? (stage ? `${bostadPath}/${stage}` : bostadPath)

  return (
    <div className="space-y-6 p-6">
      <SegmentedTabs
        tabs={BOSTAD_TABS}
        value={stage ?? ''}
        basePath={bostadPath}
      />
      <Button asChild variant="outline" size="sm">
        <Link to={backTo}>
          <ArrowLeft className="h-4 w-4" />
          Tillbaka
        </Link>
      </Button>

      {isError ? (
        // A mistyped id (400) or a listing that does not exist (404).
        error instanceof BffRequestError &&
        (error.status === 400 || error.status === 404) ? (
          <p role="alert" className="py-8 text-center text-muted-foreground">
            Annonsen finns inte.
          </p>
        ) : (
          <QueryError error={error} />
        )
      ) : isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-9 w-80" />
          <Skeleton className="h-64 w-full max-w-xl" />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold">{listing.address}</h1>
            <Badge variant="info">
              {stage ? stageLabel(stage) : 'Ej publicerad'}
            </Badge>
          </div>
          <div className="grid gap-8 lg:grid-cols-3">
            <ObjectInformation listing={listing} />
            <section aria-labelledby="floorplan-heading">
              <h2 id="floorplan-heading" className="text-lg font-semibold">
                Planritning
              </h2>
              {/* Square like the mockup; portrait and landscape plans scale to fit it. */}
              <div className="mt-4 flex aspect-square items-center justify-center rounded-lg border p-4">
                <FloorplanImage
                  rentalId={listing.rentalObjectCode}
                  className="max-h-full max-w-full object-contain"
                  expandable
                />
              </div>
            </section>
            <ListingNotes listingId={listingId} />
          </div>
        </>
      )}
    </div>
  )
}
