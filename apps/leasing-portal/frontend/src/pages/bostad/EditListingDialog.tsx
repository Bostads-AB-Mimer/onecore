import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import {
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
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@onecore/ui'
import { format } from 'date-fns'
import { sv } from 'date-fns/locale'
import { CalendarIcon } from 'lucide-react'

import { LISTING_STATUS_ACTIVE, useUpdateListing } from './useUpdateListing'
import type { VacantApartment } from './useVacantApartments'

type RentalRule = 'SCORED' | 'NON_SCORED'

interface ListingFormValues {
  rentalRule: RentalRule
  publishNow: boolean
  publishedFrom: Date | undefined
  publishedTo: Date | undefined
  publishUntilFurtherNotice: boolean
  tentativeAvailableFrom: Date | undefined
}

interface EditListingDialogProps {
  apartment: VacantApartment | null
  onClose: () => void
}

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

const recommendationReason = (apartment: VacantApartment): string =>
  apartment.closedListingsSinceLastLease === 0
    ? 'Inte publicerad sedan den senast hyrdes ut, därför föreslås Köpoäng.'
    : 'Redan publicerad utan att hyras ut sedan senaste kontraktet, därför föreslås Poängfri.'

const defaultValues = (apartment: VacantApartment): ListingFormValues => {
  const publishedFrom = apartment.listing?.publishedFrom
    ? new Date(apartment.listing.publishedFrom)
    : undefined
  const rentalRule =
    apartment.listing?.rentalRule ?? recommendedRentalRule(apartment)
  return {
    rentalRule,
    publishNow: !publishedFrom || !isFutureDate(publishedFrom),
    publishedFrom,
    publishedTo: apartment.listing?.publishedTo
      ? new Date(apartment.listing.publishedTo)
      : undefined,
    // Same rule as parking spaces (see useCreateMultipleListings.ts): only
    // NON_SCORED publishes until further notice, SCORED needs an explicit
    // end date. An already-stored publishedTo is an explicit choice and
    // wins regardless of rule.
    publishUntilFurtherNotice: apartment.listing?.publishedTo
      ? false
      : rentalRule === 'NON_SCORED',
    tentativeAvailableFrom: apartment.listing?.tentativeAvailableFrom
      ? new Date(apartment.listing.tentativeAvailableFrom)
      : undefined,
  }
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

  useEffect(() => {
    if (apartment) form.reset(defaultValues(apartment))
  }, [apartment, form])

  if (!apartment) return null

  const publishUntilFurtherNotice = form.watch('publishUntilFurtherNotice')
  const publishNow = form.watch('publishNow')
  const publishedFromValue = form.watch('publishedFrom')

  const handleOpenChange = (open: boolean) => {
    if (!open) onClose()
  }

  // Shared by both actions below: everything except whether this save also
  // publishes (status + publishedFrom are only sent by onPublish).
  const buildPayload = (values: ListingFormValues) => ({
    rentalRule: values.rentalRule,
    publishedTo: values.publishUntilFurtherNotice
      ? null
      : values.publishedTo
        ? toDateOnlyString(values.publishedTo)
        : null,
    tentativeAvailableFrom: values.tentativeAvailableFrom
      ? toDateOnlyString(values.tentativeAvailableFrom)
      : null,
  })

  const onSaveDraft = (values: ListingFormValues) => {
    // The menu item that opens this dialog creates a draft listing first if
    // the apartment doesn't have one yet (see VacantApartmentsTable's
    // handleEdit), so this should never actually be missing here — just a
    // type-narrowing guard.
    if (!apartment.listing) return
    updateListing.mutate(
      { listingId: apartment.listing.id, ...buildPayload(values) },
      { onSuccess: onClose }
    )
  }

  // There is no separate "scheduled" status: the listing becomes Active
  // right away, and whether it's actually live yet is read off publishedFrom
  // being today/past vs. a future date (UTH-356).
  const onPublish = (values: ListingFormValues) => {
    if (!apartment.listing) return
    updateListing.mutate(
      {
        listingId: apartment.listing.id,
        ...buildPayload(values),
        publishedFrom: toDateOnlyString(
          values.publishNow || !values.publishedFrom
            ? new Date()
            : values.publishedFrom
        ),
        status: LISTING_STATUS_ACTIVE,
      },
      { onSuccess: onClose }
    )
  }

  const publishLabel =
    publishNow || !publishedFromValue
      ? 'Publicera'
      : `Schemalägg ${toDateOnlyString(publishedFromValue)}`

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Redigera Annons</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Redigera detaljer för {formatAddress(apartment.address)}
          </p>
        </DialogHeader>

        <Form {...form}>
          {/* Two separate actions (Spara utkast / Publicera), not one
              submit — native form submit stays a no-op. */}
          <form onSubmit={(e) => e.preventDefault()} className="space-y-6">
            <Tabs defaultValue="grundlaggande">
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger value="grundlaggande">Grundläggande</TabsTrigger>
                <TabsTrigger value="beskrivning">
                  Detaljerad beskrivning
                </TabsTrigger>
                <TabsTrigger value="media">Media</TabsTrigger>
                <TabsTrigger value="planritning">Planritning</TabsTrigger>
              </TabsList>

              <TabsContent
                value="grundlaggande"
                className="min-h-[520px] space-y-6"
              >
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
                    <legend className="mb-1 text-base font-semibold">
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
                        className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 ${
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
                            // Only Poängfri publishes until further notice —
                            // Köpoäng needs an explicit end date.
                            form.setValue(
                              'publishUntilFurtherNotice',
                              option.value === 'NON_SCORED'
                            )
                            if (option.value === 'NON_SCORED')
                              form.setValue('publishedTo', undefined)
                          }}
                          className="h-5 w-5"
                        />
                        <span className="flex-1">{option.label}</span>
                      </label>
                    ))}
                  </fieldset>
                  <div className="flex flex-col gap-3 rounded-xl bg-muted/50 p-4">
                    <Field
                      label="Senaste uthyrningsmetod"
                      value={lastRentalMethodLabel(apartment)}
                    />
                    <Field
                      label="Publiceringar sedan senaste uthyrning"
                      value={apartment.closedListingsSinceLastLease}
                    />
                    <p className="text-sm text-muted-foreground">
                      {recommendationReason(apartment)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <p className="text-base font-semibold">Publicera från</p>
                    {publishNow ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled
                        className="w-full justify-start text-left font-normal"
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        Omgående (när du publicerar)
                      </Button>
                    ) : (
                      <FormField
                        control={form.control}
                        name="publishedFrom"
                        render={({ field }) => (
                          <FormItem className="flex flex-col">
                            <Popover>
                              <PopoverTrigger asChild>
                                <FormControl>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    className="w-full justify-start text-left font-normal"
                                  >
                                    <CalendarIcon className="mr-2 h-4 w-4" />
                                    {field.value
                                      ? format(field.value, 'd MMMM yyyy', {
                                          locale: sv,
                                        })
                                      : 'Välj publiceringsdatum'}
                                  </Button>
                                </FormControl>
                              </PopoverTrigger>
                              <PopoverContent
                                className="w-auto p-0"
                                align="start"
                              >
                                <Calendar
                                  mode="single"
                                  selected={field.value}
                                  onSelect={field.onChange}
                                />
                              </PopoverContent>
                            </Popover>
                          </FormItem>
                        )}
                      />
                    )}
                    <FormField
                      control={form.control}
                      name="publishNow"
                      render={({ field }) => (
                        <FormItem className="flex items-center gap-2 space-y-0">
                          <FormControl>
                            <Checkbox
                              checked={!field.value}
                              onCheckedChange={(checked) => {
                                field.onChange(!checked)
                                if (!checked)
                                  form.setValue('publishedFrom', undefined)
                              }}
                            />
                          </FormControl>
                          <FormLabel className="!mt-0">
                            Välj ett senare datum
                          </FormLabel>
                        </FormItem>
                      )}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <FormField
                      control={form.control}
                      name="publishedTo"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          {/* Matching the plain-<p> headers used elsewhere in
                              this section (e.g. "Publicera från") — FormLabel's
                              own default (text-sm font-medium) is smaller and
                              misaligns the two columns' input boxes. */}
                          <FormLabel className="text-base font-semibold">
                            Publicera till
                          </FormLabel>
                          <Popover>
                            <PopoverTrigger asChild>
                              <FormControl>
                                <Button
                                  type="button"
                                  variant="outline"
                                  disabled={publishUntilFurtherNotice}
                                  className="w-full justify-start text-left font-normal"
                                >
                                  <CalendarIcon className="mr-2 h-4 w-4" />
                                  {publishUntilFurtherNotice
                                    ? 'Tillsvidare'
                                    : field.value
                                      ? format(field.value, 'd MMMM yyyy', {
                                          locale: sv,
                                        })
                                      : 'Välj slutdatum'}
                                </Button>
                              </FormControl>
                            </PopoverTrigger>
                            <PopoverContent
                              className="w-auto p-0"
                              align="start"
                            >
                              <Calendar
                                mode="single"
                                selected={field.value}
                                onSelect={field.onChange}
                              />
                            </PopoverContent>
                          </Popover>
                        </FormItem>
                      )}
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
                                if (checked)
                                  form.setValue('publishedTo', undefined)
                              }}
                            />
                          </FormControl>
                          <FormLabel className="!mt-0">
                            Publicera tillsvidare (inget slutdatum)
                          </FormLabel>
                        </FormItem>
                      )}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <p className="text-base font-semibold">Tillgänglig från</p>
                    {/* Computed (block end date + end date of the last
                        active lease, see determineVacantFrom) — not
                        editable. A vacancy date earlier than this is
                        enforced by a block instead, which the letting
                        process already honors (AVTAL-215), so there is no
                        separate override here. Same bordered/calendar look
                        as the editable date fields around it, just disabled. */}
                    <Button
                      type="button"
                      variant="outline"
                      disabled
                      className="w-full justify-start text-left font-normal"
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {formatDate(apartment.vacantFrom)}
                    </Button>
                  </div>
                  {/* No computed fallback — an unconfirmed earlier move-out
                      date. */}
                  <FormField
                    control={form.control}
                    name="tentativeAvailableFrom"
                    render={({ field }) => (
                      <FormItem className="flex flex-col">
                        <FormLabel className="text-base font-semibold">
                          Eventuellt tillgänglig från
                        </FormLabel>
                        <Popover>
                          <PopoverTrigger asChild>
                            <FormControl>
                              <Button
                                type="button"
                                variant="outline"
                                className="w-full justify-start text-left font-normal"
                              >
                                <CalendarIcon className="mr-2 h-4 w-4" />
                                {field.value
                                  ? format(field.value, 'd MMMM yyyy', {
                                      locale: sv,
                                    })
                                  : 'Välj datum'}
                              </Button>
                            </FormControl>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                              mode="single"
                              selected={field.value}
                              onSelect={field.onChange}
                            />
                          </PopoverContent>
                        </Popover>
                      </FormItem>
                    )}
                  />
                </div>
              </TabsContent>

              <TabsContent value="beskrivning" className="min-h-[520px]">
                <p className="py-8 text-center text-muted-foreground">
                  Innehåll kommer
                </p>
              </TabsContent>
              <TabsContent value="media" className="min-h-[520px]">
                <p className="py-8 text-center text-muted-foreground">
                  Innehåll kommer
                </p>
              </TabsContent>
              <TabsContent value="planritning" className="min-h-[520px]">
                <p className="py-8 text-center text-muted-foreground">
                  Innehåll kommer
                </p>
              </TabsContent>
            </Tabs>

            {/* Outside the tab panels so both actions stay visible and act
                regardless of which tab is active, matching the design. No
                "Granskad" step any more — Spara utkast and Publicera replace
                it (UTH-356). */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              {/* Not built yet — needs refinement on what it links to. */}
              <Button type="button" variant="outline" disabled>
                Förhandsgranska annons
              </Button>
              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={updateListing.isPending}
                  onClick={form.handleSubmit(onSaveDraft)}
                >
                  Spara utkast
                </Button>
                <Button
                  type="button"
                  disabled={updateListing.isPending}
                  onClick={form.handleSubmit(onPublish)}
                >
                  {updateListing.isPending ? 'Sparar...' : publishLabel}
                </Button>
              </div>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
