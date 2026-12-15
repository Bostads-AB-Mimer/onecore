import { useEffect, useState } from 'react'
import { type Control, useForm } from 'react-hook-form'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Calendar,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Field,
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@onecore/ui'
import { format, startOfToday } from 'date-fns'
import { sv } from 'date-fns/locale'
import { CalendarIcon } from 'lucide-react'

import { isScheduled } from './scheduled'
import { LISTING_STATUS_ACTIVE, useUpdateListing } from './useUpdateListing'
import type { VacantApartment } from './useVacantApartments'

type RentalRule = 'SCORED' | 'NON_SCORED'

interface ListingFormValues {
  rentalRule: RentalRule
  publishedFrom: Date | undefined
  publishedTo: Date | undefined
  publishUntilFurtherNotice: boolean
  tentativeAvailableFrom: Date | undefined
}

interface EditListingDialogProps {
  apartment: VacantApartment | null
  onClose: () => void
}

// Lovable sizing: default 40px Button height, 10px radius. Disabled fields
// still show a real value (e.g. Tillgänglig från), so they keep full opacity
// on a muted background instead of the Button default of 50%.
const DATE_FIELD_CLASS =
  'w-full justify-start rounded-[10px] text-left font-normal disabled:bg-muted/50 disabled:text-foreground disabled:opacity-100'

const FOOTER_BUTTON_CLASS = 'rounded-[10px]'

const formatAddress = (address: VacantApartment['address']) =>
  address?.street ?? '–'

const formatDate = (value: string | null | undefined) =>
  value ? format(new Date(value), 'd MMMM yyyy', { locale: sv }) : '–'

// Date-only (no time-of-day), so z.coerce.date() parses it as UTC midnight for
// the picked calendar day — toISOString() would instead shift the day back by
// the local UTC offset (e.g. a day earlier in Swedish timezones).
const toDateOnlyString = (date: Date) => format(date, 'yyyy-MM-dd')

const isFutureDate = (date: Date) =>
  toDateOnlyString(date) > toDateOnlyString(new Date())

const lastRentalMethodLabel = (apartment: VacantApartment): string =>
  apartment.rentalTags.find(
    (t) => t.name === 'Köpoäng' || t.name === 'Poängfri'
  )?.name ?? '–'

// Same rule as parking space rental: not published since the apartment was
// last let → Köpoäng. Already published (with either method) without
// renting it out since then → Poängfri, regardless of which it was (UTH-356).
const recommendedRentalRule = (apartment: VacantApartment): RentalRule =>
  apartment.closedListingsSinceLastLease === 0 ? 'SCORED' : 'NON_SCORED'

// A listing must either run until further notice or have a chosen end
// date — not neither. No rule ties this to rentalRule itself: Köpoäng
// defaults to an explicit end date (see defaultValues) but can run until
// further notice too, same as Poängfri, unless told otherwise (UTH-356).
const requiresEndDate = (values: ListingFormValues): boolean =>
  !values.publishUntilFurtherNotice && !values.publishedTo

const defaultValues = (apartment: VacantApartment): ListingFormValues => {
  // A stored start date that has already passed means "published from now":
  // only a future date is an explicit scheduling choice worth keeping.
  const storedPublishedFrom = apartment.listing?.publishedFrom
    ? new Date(apartment.listing.publishedFrom)
    : undefined
  const publishedFrom =
    storedPublishedFrom && isFutureDate(storedPublishedFrom)
      ? storedPublishedFrom
      : undefined
  const rentalRule =
    apartment.listing?.rentalRule ?? recommendedRentalRule(apartment)
  return {
    rentalRule,
    publishedFrom,
    publishedTo: apartment.listing?.publishedTo
      ? new Date(apartment.listing.publishedTo)
      : undefined,
    // Just a sensible default per rule (Poängfri tends to run until further
    // notice, Köpoäng tends to have a round's end date) — not a hard rule,
    // see requiresEndDate. An already-stored publishedTo is an explicit
    // choice and wins regardless of rule.
    publishUntilFurtherNotice: apartment.listing?.publishedTo
      ? false
      : rentalRule === 'NON_SCORED',
    tentativeAvailableFrom: apartment.listing?.tentativeAvailableFrom
      ? new Date(apartment.listing.tentativeAvailableFrom)
      : undefined,
  }
}

interface DateFieldProps {
  control: Control<ListingFormValues>
  name: 'publishedFrom' | 'publishedTo' | 'tentativeAvailableFrom'
  label: string
  placeholder?: string
  // Shown instead of the picked date, as a value rather than a placeholder
  // (e.g. "Tillsvidare", "Idag (omgående)").
  displayText?: string
  disabled?: boolean
  // Earliest day that can be picked; earlier days are disabled.
  minDate?: Date
  // Called with the picked day, for fields that constrain another one.
  onPick?: (date: Date | undefined) => void
  // Offers a way back to the empty state once a date has been picked.
  clearLabel?: string
}

function DateField({
  control,
  name,
  label,
  placeholder,
  displayText,
  disabled,
  minDate,
  onPick,
  clearLabel,
}: DateFieldProps) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => {
        const text =
          displayText ??
          (field.value
            ? format(field.value, 'd MMMM yyyy', { locale: sv })
            : placeholder)
        const isPlaceholder = !displayText && !field.value
        return (
          <FormItem className="flex flex-col">
            <FormLabel>{label}</FormLabel>
            <Popover>
              <PopoverTrigger asChild>
                <FormControl>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={disabled}
                    className={`${DATE_FIELD_CLASS} ${isPlaceholder ? 'text-muted-foreground' : ''}`}
                  >
                    <CalendarIcon className="h-4 w-4 text-muted-foreground" />
                    {text}
                  </Button>
                </FormControl>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={field.value}
                  onSelect={(date) => {
                    field.onChange(date)
                    onPick?.(date)
                  }}
                  disabled={minDate ? { before: minDate } : undefined}
                />
                {clearLabel && field.value && (
                  <div className="border-t p-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full"
                      onClick={() => field.onChange(undefined)}
                    >
                      {clearLabel}
                    </Button>
                  </div>
                )}
              </PopoverContent>
            </Popover>
            <FormMessage />
          </FormItem>
        )
      }}
    />
  )
}

/**
 * Create/edit dialog for a listing's "Grundläggande" tab. The other three
 * tabs (Detaljerad beskrivning, Media, Planritning) are still placeholders
 * on the design — see UTH-354.
 */
export function EditListingDialog({
  apartment,
  onClose,
}: EditListingDialogProps) {
  const updateListing = useUpdateListing()
  const form = useForm<ListingFormValues>({
    // apartment is only ever null before the early `return null` below, so
    // this initializer never actually needs a no-apartment fallback — the
    // mount-time useEffect reset() is what populates the form for real.
    defaultValues: apartment ? defaultValues(apartment) : undefined,
  })

  // Holds the values a Publicera click validated, while the user confirms —
  // publishing has a real, outward-facing effect, so it isn't fire-and-forget.
  const [pendingPublish, setPendingPublish] =
    useState<ListingFormValues | null>(null)
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false)
  // Uthyrningsmetod is a plain radio pair, not a registered/Controller field
  // like the rest of the form, so form.formState.isDirty never sees it change.
  const [rentalRuleChanged, setRentalRuleChanged] = useState(false)

  useEffect(() => {
    if (apartment) {
      form.reset(defaultValues(apartment))
      setRentalRuleChanged(false)
    }
  }, [apartment, form])

  if (!apartment) return null

  const publishUntilFurtherNotice = form.watch('publishUntilFurtherNotice')
  const publishedFromValue = form.watch('publishedFrom')
  // Opened from Schemalagda: saving keeps it scheduled, not a draft.
  const scheduled = isScheduled(apartment)

  const handleOpenChange = (open: boolean) => {
    if (open) return
    // Esc and the ✕ both land here; an unsaved edit shouldn't vanish silently.
    if (form.formState.isDirty || rentalRuleChanged) {
      setConfirmDiscardOpen(true)
      return
    }
    onClose()
  }

  // Shared by both actions below: everything except the status change that
  // only onPublish sends. publishedFrom is included too (not just onPublish's
  // explicit override) so a scheduled date survives a plain draft save — but
  // only when the user actually touched it this session. defaultValues()
  // resets a stored date to undefined once it's no longer in the future
  // (display-only, see its own comment), so sending it unconditionally would
  // silently null out a still-stored schedule the user never asked to clear.
  const buildPayload = (values: ListingFormValues) => ({
    rentalRule: values.rentalRule,
    ...(form.formState.dirtyFields.publishedFrom
      ? {
          publishedFrom: values.publishedFrom
            ? toDateOnlyString(values.publishedFrom)
            : null,
        }
      : {}),
    publishedTo: values.publishUntilFurtherNotice
      ? null
      : values.publishedTo
        ? toDateOnlyString(values.publishedTo)
        : null,
    tentativeAvailableFrom: values.tentativeAvailableFrom
      ? toDateOnlyString(values.tentativeAvailableFrom)
      : null,
  })

  // Blocks the save instead of letting the backend reject it after the fact —
  // there's no server-side rule for this, it's purely a letting-process one.
  const validatePublicationPeriod = (values: ListingFormValues): boolean => {
    if (!requiresEndDate(values)) return true
    form.setError('publishedTo', {
      message: 'Välj ett slutdatum, eller publicera tillsvidare.',
    })
    return false
  }

  // A scheduled listing is already published (Active) and stays so on a plain
  // save, so it needs a Publicera från after today; clearing it or picking
  // today means publishing now, which is the Publicera button's job, behind
  // its confirmation (UTH-402).
  const validateScheduledStart = (values: ListingFormValues): boolean => {
    if (
      !scheduled ||
      (values.publishedFrom && isFutureDate(values.publishedFrom))
    )
      return true
    form.setError('publishedFrom', {
      message: 'Välj ett datum, eller publicera nu.',
    })
    return false
  }

  const onSaveDraft = (values: ListingFormValues) => {
    // The menu item that opens this dialog creates a draft listing first if
    // the apartment doesn't have one yet (see VacantApartmentsTable's
    // handleEdit), so this should never actually be missing here — just a
    // type-narrowing guard.
    if (!apartment.listing) return
    if (!validatePublicationPeriod(values)) return
    if (!validateScheduledStart(values)) return
    // No status in the payload: a draft stays a draft, a scheduled listing
    // stays scheduled.
    updateListing.mutate(
      { listingId: apartment.listing.id, ...buildPayload(values) },
      {
        onSuccess: () => {
          toast({ title: scheduled ? 'Annonsen sparad' : 'Utkast sparat' })
          onClose()
        },
      }
    )
  }

  // There is no separate "scheduled" status: the listing becomes Active
  // right away, and whether it's actually live yet is read off publishedFrom
  // being today/past vs. a future date (UTH-356).
  const onPublish = (values: ListingFormValues) => {
    if (!apartment.listing) return
    const publishedFrom = values.publishedFrom
    updateListing.mutate(
      {
        listingId: apartment.listing.id,
        ...buildPayload(values),
        publishedFrom: toDateOnlyString(publishedFrom ?? new Date()),
        status: LISTING_STATUS_ACTIVE,
      },
      {
        onSuccess: () => {
          toast({
            title: publishedFrom
              ? `Annons schemalagd till ${toDateOnlyString(publishedFrom)}`
              : 'Annons publicerad',
          })
          onClose()
        },
      }
    )
  }

  const confirmPublish = () => {
    if (pendingPublish) onPublish(pendingPublish)
    setPendingPublish(null)
  }

  const publishLabel = publishedFromValue
    ? `Schemalägg ${toDateOnlyString(publishedFromValue)}`
    : 'Publicera'

  // One shared mutation backs both actions — tell them apart by what was
  // actually sent, so a draft save doesn't flip the Publicera button's label.
  const publishing =
    updateListing.isPending &&
    updateListing.variables?.status === LISTING_STATUS_ACTIVE
  const savingDraft = updateListing.isPending && !publishing

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="flex h-[90vh] max-w-[896px] flex-col">
        <DialogHeader>
          <DialogTitle>Redigera Annons</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Redigera detaljer för {formatAddress(apartment.address)}
          </p>
        </DialogHeader>

        <Form {...form}>
          {/* Two separate actions (Spara utkast / Publicera), not one
              submit — native form submit stays a no-op. */}
          <form
            onSubmit={(e) => e.preventDefault()}
            className="flex min-h-0 flex-1 flex-col gap-6"
          >
            {/* Only the tab panels scroll; the header and the action footer stay
                put, so the modal keeps the same size on every tab. */}
            <Tabs
              defaultValue="grundlaggande"
              className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-1"
            >
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger value="grundlaggande">Grundläggande</TabsTrigger>
                <TabsTrigger value="beskrivning">
                  Detaljerad beskrivning
                </TabsTrigger>
                <TabsTrigger value="media">Media</TabsTrigger>
                <TabsTrigger value="planritning">Planritning</TabsTrigger>
              </TabsList>

              <TabsContent value="grundlaggande" className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Grundläggande information</CardTitle>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <Field
                      label="Adress"
                      value={formatAddress(apartment.address)}
                    />
                    <Field label="Nummer" value={apartment.apartmentNumber} />
                    <Field label="Område" value={apartment.marketAreaName} />
                    <Field label="Rum" value={apartment.roomCount} />
                    <Field
                      label="Yta"
                      value={
                        apartment.area != null
                          ? `${apartment.area}m²`
                          : undefined
                      }
                    />
                    <Field
                      label="Hiss"
                      value={
                        apartment.elevator == null
                          ? undefined
                          : apartment.elevator
                            ? 'Ja'
                            : 'Nej'
                      }
                    />
                    <Field
                      label="Hyra/månad"
                      value={`${Math.round(apartment.rent).toLocaleString('sv-SE')}kr/mån`}
                    />
                    <Field
                      label="Byggnadsår"
                      value={apartment.constructionYear ?? undefined}
                    />
                    <Field
                      label="Objektsnummer"
                      value={apartment.rentalObjectCode}
                    />
                    {/* No backing field yet — which inspection concept this
                        means (Fastighet-level Xpand date, or the per-residence
                        inspection-service protocol) still needs confirming. */}
                    <Field label="Besiktning genomförd" />
                  </CardContent>
                </Card>

                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1 text-sm font-medium">
                      Uthyrningsmetod{' '}
                      <span className="text-destructive">*</span>
                    </legend>
                    {(
                      [
                        { value: 'SCORED', label: 'Köpoäng' },
                        { value: 'NON_SCORED', label: 'Poängfri' },
                      ] as const
                    ).map((option) => (
                      <label
                        key={option.value}
                        className={`flex min-h-[42px] cursor-pointer items-center gap-3 rounded-[10px] border px-4 ${
                          form.watch('rentalRule') === option.value
                            ? 'border-2 border-foreground'
                            : 'border-border'
                        }`}
                      >
                        <input
                          type="radio"
                          value={option.value}
                          checked={form.watch('rentalRule') === option.value}
                          onChange={() => {
                            form.setValue('rentalRule', option.value)
                            // Just the sensible default per rule, not a hard
                            // rule itself — either option can still pick the
                            // other afterward (see requiresEndDate).
                            form.setValue(
                              'publishUntilFurtherNotice',
                              option.value === 'NON_SCORED'
                            )
                            if (option.value === 'NON_SCORED') {
                              form.setValue('publishedTo', undefined)
                              form.clearErrors('publishedTo')
                            }
                            // This radio pair isn't a registered/Controller
                            // field (see the file's other fields), so
                            // form.formState.isDirty never picks it up.
                            setRentalRuleChanged(true)
                          }}
                          className="h-4 w-4 accent-foreground"
                        />
                        <span className="flex-1 text-sm">{option.label}</span>
                      </label>
                    ))}
                  </fieldset>
                  <div className="flex flex-col gap-3 rounded-[10px] bg-muted/50 p-4">
                    <Field
                      label="Senaste uthyrningsmetod"
                      value={lastRentalMethodLabel(apartment)}
                    />
                    <Field
                      label="Publiceringar sedan senaste uthyrning"
                      value={apartment.closedListingsSinceLastLease}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 items-start gap-6 sm:grid-cols-2">
                  {/* Empty means "publish right away"; only a future date
                      schedules the listing. */}
                  <DateField
                    control={form.control}
                    name="publishedFrom"
                    label="Publicera från"
                    displayText={
                      publishedFromValue ? undefined : 'Idag (omgående)'
                    }
                    // A listing can't start in the past.
                    minDate={startOfToday()}
                    // An end date before the new start would be rejected by
                    // the backend, so drop it instead of leaving it invalid.
                    onPick={(date) => {
                      if (date) form.clearErrors('publishedFrom')
                      const end = form.getValues('publishedTo')
                      if (
                        date &&
                        end &&
                        toDateOnlyString(end) < toDateOnlyString(date)
                      )
                        form.setValue('publishedTo', undefined, {
                          shouldDirty: true,
                        })
                    }}
                    clearLabel="Publicera omgående"
                  />
                  <div className="flex flex-col gap-5">
                    <DateField
                      control={form.control}
                      name="publishedTo"
                      label="Publicera till"
                      placeholder="Välj slutdatum"
                      displayText={
                        publishUntilFurtherNotice ? 'Tillsvidare' : undefined
                      }
                      disabled={publishUntilFurtherNotice}
                      // Never before the start of the publication.
                      minDate={publishedFromValue ?? startOfToday()}
                      onPick={() => form.clearErrors('publishedTo')}
                    />
                    <FormField
                      control={form.control}
                      name="publishUntilFurtherNotice"
                      render={({ field }) => (
                        <FormItem className="flex items-center gap-2 space-y-0">
                          <FormControl>
                            <Checkbox
                              checked={field.value}
                              onCheckedChange={(checked) => {
                                field.onChange(checked)
                                if (checked) {
                                  form.setValue('publishedTo', undefined, {
                                    shouldDirty: true,
                                  })
                                  form.clearErrors('publishedTo')
                                }
                              }}
                            />
                          </FormControl>
                          <FormLabel className="!mt-0 font-normal">
                            Publicera tillsvidare (inget slutdatum)
                          </FormLabel>
                        </FormItem>
                      )}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 items-start gap-6 sm:grid-cols-2">
                  {/* Computed (block end date + end date of the last
                      active lease, see determineVacantFrom) — not
                      editable. A vacancy date earlier than this is
                      enforced by a block instead, which the letting
                      process already honors (AVTAL-215), so there is no
                      separate override here. Same bordered/calendar look
                      as the editable date fields around it, just disabled. */}
                  <div className="flex flex-col space-y-2">
                    <p className="text-sm font-medium leading-none">
                      Tillgänglig från
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      disabled
                      className={DATE_FIELD_CLASS}
                    >
                      <CalendarIcon className="h-4 w-4 text-muted-foreground" />
                      {formatDate(apartment.vacantFrom)}
                    </Button>
                  </div>
                  {/* No computed fallback — an unconfirmed earlier move-out
                      date. */}
                  <DateField
                    control={form.control}
                    name="tentativeAvailableFrom"
                    label="Eventuellt tillgänglig från"
                    placeholder="Välj datum"
                  />
                </div>
              </TabsContent>

              <TabsContent value="beskrivning">
                <p className="py-8 text-center text-muted-foreground">
                  Innehåll kommer
                </p>
              </TabsContent>
              <TabsContent value="media">
                <p className="py-8 text-center text-muted-foreground">
                  Innehåll kommer
                </p>
              </TabsContent>
              <TabsContent value="planritning">
                <p className="py-8 text-center text-muted-foreground">
                  Innehåll kommer
                </p>
              </TabsContent>
            </Tabs>

            {/* Outside the tab panels so both actions stay visible and act
                regardless of which tab is active, matching the design. No
                "Granskad" step any more — Spara utkast and Publicera replace
                it (UTH-356). */}
            <div className="flex flex-wrap items-center justify-between shrink-0 gap-3 border-t pt-4">
              {/* Not built yet — needs refinement on what it links to. */}
              <Button
                type="button"
                variant="outline"
                disabled
                className={FOOTER_BUTTON_CLASS}
              >
                Förhandsgranska annons
              </Button>
              <div className="flex gap-3">
                {/* Core keeps a scheduled listing listed after its apartment
                    stops being vacant (UTH-406); it can only be cancelled. */}
                {!apartment.vacant && (
                  <span className="self-center text-sm text-muted-foreground">
                    Lägenheten är inte längre ledig
                  </span>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={updateListing.isPending || !apartment.vacant}
                  className={FOOTER_BUTTON_CLASS}
                  onClick={form.handleSubmit(onSaveDraft)}
                >
                  {savingDraft
                    ? 'Sparar...'
                    : scheduled
                      ? 'Spara'
                      : 'Spara utkast'}
                </Button>
                <Button
                  type="button"
                  disabled={updateListing.isPending || !apartment.vacant}
                  className={`${FOOTER_BUTTON_CLASS} px-8`}
                  onClick={form.handleSubmit((values) => {
                    if (!validatePublicationPeriod(values)) return
                    setPendingPublish(values)
                  })}
                >
                  {publishing ? 'Publicerar...' : publishLabel}
                </Button>
              </div>
            </div>
          </form>
        </Form>
      </DialogContent>

      <AlertDialog
        open={pendingPublish !== null}
        onOpenChange={(open) => {
          if (!open) setPendingPublish(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingPublish?.publishedFrom
                ? 'Schemalägg annons?'
                : 'Publicera annons?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingPublish?.publishedFrom
                ? `Annonsen blir synlig för sökande från och med ${toDateOnlyString(pendingPublish.publishedFrom)}.`
                : 'Annonsen blir synlig för sökande omgående.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Avbryt</AlertDialogCancel>
            <AlertDialogAction onClick={confirmPublish}>
              {pendingPublish?.publishedFrom
                ? 'Ja, schemalägg'
                : 'Ja, publicera'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmDiscardOpen}
        onOpenChange={setConfirmDiscardOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stäng utan att spara?</AlertDialogTitle>
            <AlertDialogDescription>
              Dina ändringar sparas inte om du stänger nu.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Avbryt</AlertDialogCancel>
            <AlertDialogAction onClick={onClose}>
              Stäng utan att spara
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}
