import { type ReactNode, useState } from 'react'
import { Pencil } from 'lucide-react'

import { useSetHomeInsuranceEndDate } from '@/entities/lease/hooks/useLeaseRentRows'
import { HOME_INSURANCE_WRITE_ROLE, useHasRole } from '@/entities/user'

import {
  type LeaseRentRow,
  type SetHomeInsuranceEndDateError,
  SetHomeInsuranceEndDateFailed,
} from '@/services/api/core/leaseRentRowService'

import { useToast } from '@/shared/hooks/useToast'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/AlertDialog'
import { Button } from '@/shared/ui/Button'
import { Input } from '@/shared/ui/Input'

import { RentalObjectCategoryIcon } from './RentalObjectCategoryIcon'

const ERROR_TEXT: Record<SetHomeInsuranceEndDateError, string> = {
  'lease-not-found': 'Kontraktet finns inte längre.',
  'row-not-found':
    'Raden finns inte längre på kontraktet. Ladda om listan och försök igen.',
  'not-home-insurance': 'Bara hemförsäkringsrader kan ändras.',
  'end-before-start': 'T.o.m. kan inte vara före Fr.o.m.',
  unchanged: 'Raden har redan det datumet.',
  'lease-fetch-failed': 'Kontraktet kunde inte hämtas. Försök igen.',
  'update-failed': 'Ändringen kunde inte sparas. Försök igen.',
  unknown: 'Något gick fel. Försök igen.',
}

/** T.o.m. as text, "Tillsvidare" when open-ended, then the badge if any. */
const EndDateValue = ({
  row,
  badge,
}: {
  row: LeaseRentRow
  badge?: ReactNode
}) => (
  <span className="inline-flex items-center gap-2">
    {row.to === null ? (
      <span className="italic text-muted-foreground">Tillsvidare</span>
    ) : (
      <span>{row.to}</span>
    )}
    {badge}
  </span>
)

interface HomeInsuranceEndDateCellProps {
  row: LeaseRentRow
  /** Shown after the date, before the edit button; hidden while editing */
  badge?: ReactNode
}

/**
 * Shows T.o.m. and, on home insurance rows only and for users with the
 * home-insurance:write role, lets the user change it. The server enforces the
 * same restrictions; this only decides what is shown.
 */
export function HomeInsuranceEndDateCell({
  row,
  badge,
}: HomeInsuranceEndDateCellProps) {
  const { toast } = useToast()
  const mutation = useSetHomeInsuranceEndDate()
  const [isEditing, setIsEditing] = useState(false)
  const [endDate, setEndDate] = useState(row.to ?? '')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const canWrite = useHasRole(HOME_INSURANCE_WRITE_ROLE)

  if (!row.isHomeInsurance || !canWrite)
    return <EndDateValue row={row} badge={badge} />

  if (!isEditing) {
    return (
      <span className="inline-flex items-center gap-2">
        <EndDateValue row={row} badge={badge} />
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2"
          onClick={() => {
            setEndDate(row.to ?? '')
            setIsEditing(true)
          }}
          aria-label={`Ändra T.o.m. för ${row.leaseId}`}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </span>
    )
  }

  const save = () => {
    mutation.mutate(
      { leaseId: row.leaseId, rowId: row.rowId, endDate },
      {
        onSuccess: () => {
          setConfirmOpen(false)
          setIsEditing(false)
          toast({ title: `T.o.m. ändrat till ${endDate} på ${row.leaseId}` })
        },
        onError: (error: unknown) => {
          setConfirmOpen(false)
          const reason =
            error instanceof SetHomeInsuranceEndDateFailed
              ? error.reason
              : 'unknown'
          toast({
            title: 'T.o.m. ändrades inte',
            description: ERROR_TEXT[reason],
            variant: 'destructive',
          })
        },
      }
    )
  }

  const canSave = /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate !== row.to

  return (
    <span className="inline-flex items-center gap-2">
      <Input
        type="date"
        value={endDate}
        min={row.from ?? undefined}
        onChange={(e) => setEndDate(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && canSave) setConfirmOpen(true)
          if (e.key === 'Escape') setIsEditing(false)
        }}
        className="h-8 w-40"
        aria-label="Nytt T.o.m."
        autoFocus
      />
      <Button
        size="sm"
        className="h-8"
        disabled={!canSave || mutation.isPending}
        onClick={() => setConfirmOpen(true)}
      >
        Spara
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-8"
        disabled={mutation.isPending}
        onClick={() => setIsEditing(false)}
      >
        Avbryt
      </Button>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Ändra T.o.m. på hemförsäkringen?
            </AlertDialogTitle>
            {/* asChild: the description holds blocks, not just a <p> */}
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-4 pt-2">
                <div className="flex items-center gap-3 rounded-lg border border-stone-300 px-3 py-2.5 text-foreground">
                  <RentalObjectCategoryIcon
                    category={row.rentalObjectCategory}
                  />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-base font-bold tabular-nums">
                      {row.leaseId}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {[
                        row.address,
                        row.contactNames.length > 0
                          ? row.contactNames.join(', ')
                          : row.contactCodes.join(', '),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {[row.articleCode, row.label].filter(Boolean).join(' · ')}
                  </span>
                  <span className="flex flex-wrap items-center gap-3 text-lg tabular-nums">
                    <span className="w-14 text-sm text-muted-foreground">
                      T.o.m.
                    </span>
                    <span className="text-muted-foreground line-through">
                      {row.to ?? 'Tillsvidare'}
                    </span>
                    <span
                      className="text-muted-foreground"
                      aria-label="ändras till"
                    >
                      →
                    </span>
                    <span className="rounded-md bg-green-100 px-2 py-0.5 font-bold text-green-800">
                      {endDate}
                    </span>
                  </span>
                </div>
                <p>
                  Sparas direkt i hyressystemet. Raden ersätts av en likadan rad
                  med det nya datumet och får därför ett nytt hyresrad-id.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutation.isPending}>
              Avbryt
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault()
                save()
              }}
              disabled={mutation.isPending}
            >
              {mutation.isPending ? 'Sparar...' : 'Spara ändringen'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </span>
  )
}
