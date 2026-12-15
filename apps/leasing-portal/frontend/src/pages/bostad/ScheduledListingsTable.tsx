import { useMemo, useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ResponsiveTable,
  type ResponsiveTableColumn,
  Skeleton,
  toast,
} from '@onecore/ui'
import { MoreHorizontal } from 'lucide-react'

import { QueryError } from '../QueryError'
import { EditListingDialog } from './EditListingDialog'
import { formatDate, formatRent, rentalRuleLabel } from './format'
import { splitVacantApartments } from './scheduled'
import { LISTING_STATUS_DRAFT, useUpdateListing } from './useUpdateListing'
import {
  useVacantApartments,
  type VacantApartment,
} from './useVacantApartments'

const buildColumns = (
  onEdit: (apartment: VacantApartment) => void,
  onCancel: (apartment: VacantApartment) => void
): ResponsiveTableColumn<VacantApartment>[] => [
  {
    key: 'address',
    label: 'Adress',
    render: (a) => (
      <>
        {a.address?.street ?? '–'}
        <span className="block text-xs text-muted-foreground">
          {a.rentalObjectCode}
        </span>
        {!a.vacant && (
          <span className="block text-xs text-muted-foreground">
            Inte längre ledig
          </span>
        )}
      </>
    ),
  },
  { key: 'area', label: 'Område', render: (a) => a.marketAreaName ?? '–' },
  {
    key: 'rentalMethod',
    label: 'Uthyrningsmetod',
    render: (a) => rentalRuleLabel(a.listing?.rentalRule),
  },
  { key: 'rooms', label: 'Rum', render: (a) => a.roomCount ?? '–' },
  {
    key: 'size',
    label: 'Yta',
    render: (a) => (a.area != null ? `${a.area} m²` : '–'),
  },
  { key: 'rent', label: 'Hyra', render: (a) => formatRent(a.rent) },
  {
    key: 'publishedFrom',
    label: 'Publicera från',
    render: (a) => (
      <Badge variant="outline">
        Schemalagd {formatDate(a.listing?.publishedFrom ?? null)}
      </Badge>
    ),
  },
  {
    key: 'publishedTo',
    label: 'Publicera till',
    render: (a) =>
      a.listing?.publishedTo
        ? formatDate(a.listing.publishedTo)
        : 'Tillsvidare',
  },
  {
    key: 'actions',
    label: '',
    className: 'w-10',
    render: (a) => (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => e.stopPropagation()}
            aria-label="Fler alternativ"
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => onEdit(a)}>
            Redigera annons
          </DropdownMenuItem>
          {/* The public listing preview is not built yet (UTH-403). */}
          <DropdownMenuItem disabled>Förhandsgranska</DropdownMenuItem>
          <DropdownMenuItem
            className="text-destructive"
            onClick={() => onCancel(a)}
          >
            Avbryt schemaläggning
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  },
]

const getId = (a: VacantApartment) => a.rentalObjectCode

/** The Schemalagda tab: listings published with a Publicera från still
 * ahead. No row selection — there are no bulk actions for them. */
export function ScheduledListingsTable() {
  const { data, isPending, isError, error } = useVacantApartments()
  const rows = useMemo(
    () => (data ? splitVacantApartments(data).scheduled : []),
    [data]
  )

  const [editing, setEditing] = useState<VacantApartment | null>(null)
  const [cancelling, setCancelling] = useState<VacantApartment | null>(null)
  const updateListing = useUpdateListing()

  const columns = useMemo(() => buildColumns(setEditing, setCancelling), [])

  // Back to Publicera as a draft; leasing clears Publicera från and refuses
  // (409) if the listing is no longer scheduled.
  const confirmCancel = () => {
    const listing = cancelling?.listing
    setCancelling(null)
    if (!listing) return
    updateListing.mutate(
      { listingId: listing.id, status: LISTING_STATUS_DRAFT },
      { onSuccess: () => toast({ title: 'Schemaläggningen avbruten' }) }
    )
  }

  if (isError) return <QueryError error={error} />

  if (isPending) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    )
  }

  return (
    <>
      <ResponsiveTable
        data={rows}
        columns={columns}
        keyExtractor={getId}
        emptyMessage="Inga schemalagda annonser"
      />
      <EditListingDialog apartment={editing} onClose={() => setEditing(null)} />
      <AlertDialog
        open={cancelling !== null}
        onOpenChange={(open) => {
          if (!open) setCancelling(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Avbryt schemaläggning?</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelling?.vacant === false
                ? 'Annonsen publiceras inte och sparas som utkast. Lägenheten är inte längre ledig, så den visas inte under Publicera.'
                : 'Annonsen publiceras inte och flyttas tillbaka till Publicera som utkast.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Avbryt</AlertDialogCancel>
            <AlertDialogAction onClick={confirmCancel}>
              Avbryt schemaläggning
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
