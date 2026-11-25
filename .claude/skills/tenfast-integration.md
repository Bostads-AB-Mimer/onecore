---
name: tenfast-integration
description: >
  Use when working with the Tenfast REST API integration in services/leasing
  (adapters/tenfast/*) — fetching or mapping leases (avtal) or rental objects
  (hyresobjekt), debugging slow endpoints or pagination, adding a new
  avtal/search or hyresobjekt query, or reasoning about lease stage/
  cancellation semantics. Also use when a Zod parse throws or silently drops
  data from a Tenfast response.
---

# Tenfast Integration Gotchas

Tenfast is the parking/lease management REST API integrated via
`services/leasing/src/services/lease-service/adapters/tenfast/`. It has
several non-obvious behaviors that have caused real bugs — check this before
writing a new query or debugging a weird result.

## Pagination is capped and sequential

Every paginated endpoint hard-caps at **100 records per page**, regardless of
a `limit` param you pass (tested up to 1000 — ignored). Pagination is
cursor-based via a `paginate` query param and a `next` cursor in the
response, so pages of the _same_ query must be fetched sequentially — there's
no way to parallelize within one query.

- If a query can return thousands of records (e.g. all vacant/soon-vacant
  parking spaces), expect multiple seconds just from round-trip count. No
  workaround found on our side; this has been raised with Tenfast's developer
  to ask for a higher page-size cap.
- **Independent queries** (different filters/endpoints) _can_ run
  concurrently via `Promise.all` — that's real savings. Don't try to broaden
  one query's filter to avoid a second query "to save a round trip"; a
  broader filter (e.g. adding `occupied` to a states filter) can mean
  scanning the entire portfolio instead of a targeted subset, which is much
  slower than two narrow concurrent queries.
- The shared `fetchAllPages` helper in `tenfast-adapter.ts` handles the loop.
  Check its current signature before adding a new call site — the first-page
  cursor contract (empty string vs. `null`, whether the `paginate` param is
  omitted or empty on page 1) is the kind of detail that gets refined over
  time; don't assume it from this doc.

## Schema leniency is asymmetric — this has caused live 500s

In `TenfastLeaseSchema`:

- `hyresobjekt` uses `z.array(z.unknown()).transform(...)` with a
  `.safeParse` + flatMap-filter fallback — a single unparseable item is
  **silently dropped**, the rest of the array still parses.
- `hyresgaster` is `z.array(TenfastTenantSchema)` with **no such fallback** —
  one bad item (e.g. an unpopulated ObjectId string instead of a full
  object) fails the **whole array's parse**, which throws inside
  `fetchAllPages` and can 500 the entire endpoint.

**Always pass `populate=hyresobjekt,hyresgaster` together** on any
`avtal/search` or `avtal` query, even if you only care about one of them —
omitting `hyresgaster` from `populate` means it comes back as raw ObjectId
strings, which fails `TenfastTenantSchema` for every record.

If a Zod parse throws inside `fetchAllPages` and you need to see the exact
issue, a quick throwaway script (axios + the schema's own `.safeParse`,
logging `error.issues`) against a live/test Tenfast instance is the fastest
way to isolate which field failed — delete it once diagnosed, don't commit it.

## Enums

Neither `stage` nor `states` is typed as an actual enum anywhere in this
codebase (`stage` is `z.string()` in the Zod schema) — these are Tenfast's
own API values, passed through as free-form strings. Split below into
values this codebase actually has code/tests for vs. values that are only
documented/assumed and haven't been seen exercised here — treat the second
group as "probably real, unconfirmed," not settled fact.

**Lease (avtal) `stage`** — confirmed in code (used in
`helpers/tenfast.ts:calculateLeaseStatus` and
`adapters/tenfast/filters.ts:stageToStatus`): `active`, `upcoming`,
`terminationScheduled`, `archived`, `terminated`, `preTermination`,
`terminationSigningInProgress`, `signingInProgress`, `draft`. Unconfirmed (no switch case, mapping, or test
references them — if Tenfast sends these, current code silently falls
through to `default`/"Unknown Tenfast stage"): `voided`, `rejected`.

**Rental object (hyresobjekt) `states`** — confirmed directly by Tenfast's
own developer (2026-09), so treat this as authoritative rather than
inferred from our code. There are 9 states total; 7 of them (all except
`rental-restriction` and `public`) are derived from the object's linked
leases and are therefore also present in a separate `.avtalStates` field.
Definitions as given:

| State                | Meaning                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `vacant`             | No non-terminated lease is linked, **or** a lease exists but its move-in date is in the future |
| `reserved`           | At least one unsigned lease is linked                                                          |
| `occupied`           | At least one signed lease with a move-in date today or in the past                             |
| `soon-vacant`        | An active lease exists that will end within a month                                            |
| `soon-occupied`      | An active lease exists whose move-in is within a month                                         |
| `rental-restriction` | The rental object has a block (spärr)                                                          |
| `public`             | (definition not given)                                                                         |

Only 7 states were enumerated above even though the developer said there
are 9 total — 2 remain unaccounted for. Don't assume the list is complete;
ask if it matters for what you're building.

**Don't rely on `reserved` to find unsigned leases** (AVTAL-274). By design
it marks an object with a `draft` or `signingInProgress` lease. Tested
against test on 2026-11-02, drafts didn't set it, some leases out for
signing lacked it, and a `voided` lease left it behind. Tenfast confirmed
both as bugs the same day and opened tickets: the state isn't always
recomputed when a lease changes, and voided leases count as reserved. The
`!reserved` exclusion syntax returned 400 because it wasn't deployed yet.
Go by lease stage instead, which doesn't depend on those fixes: `avtal/search` takes a comma-separated list
(`filter[stage]=upcoming,draft,signingInProgress`, `CLAIMING_STAGES` in
`tenfast-rental-object-helpers.ts`). `getAvailabilityForVacantRentalObjects`
uses that search to keep objects with a next tenant's lease, signed or not,
out of the publish list. One exception (AVTAL-517): an `upcoming` lease that
has been given notice and has an end date does not claim the object. Its end
date is added to the object's leases instead, so `vacantFrom` is the day after
the latest end. Don't rely only on `includeAvtal` for this, because
it returns an object's 10 latest leases. The search is parsed with a lenient
schema (stage, end date, cancellation and `hyresobjekt[].externalId`), because
drafts can lack fields `TenfastLeaseSchema` requires. An end date or
cancellation that can't be read is dropped, so that lease still claims the
object. The object's own leases are also checked with
`isClaimingLease`, which counts an unknown or missing stage as claiming.

The same rule guards writes and single objects. `getLeaseStagesForRentalObject`
searches every lease on one object (`filter[hyresobjekt][externalId]`, no stage
filter, parsed leniently), and `getVacantFrom` turns them into the first free
day: undefined if any lease claims the object or runs until further notice.
`createLease` checks it before writing anything and returns
`rental-object-not-available` (leasing 409, core
`ReplyToOfferErrorCodes.RentalObjectNotAvailable`) when the lease would start
before that day. The check is not atomic with the create, because Tenfast has
no conditional create. `getAvailabilityForRentalObject` (by-code) uses the
searched leases instead of batch-get's, so a draft or a lease beyond the 10
latest is seen there too.

Important interaction (confirmed, not hypothetical): **`soon-vacant`
already includes a rental object whose current lease is
`terminationScheduled`, as long as that lease ends within about a month.**
Only `terminationScheduled` leases ending further out are excluded from
`states=vacant,soon-vacant` — those still show as `occupied` until they
fall inside that ~1-month window. So a query for
`filter[stage]=terminationScheduled` via `avtal/search` will overlap with
`soon-vacant` results for near-term terminations — **this overlap is real
and expected, not just a defensive worst-case.** `getAvailabilityForVacantRentalObjects`
handles it by deduping on rental object code, keeping the `soon-vacant`-sourced
record when both queries return the same object (it carries more complete
rental-object data than the record synthesized from the `avtal/search`
response).

## The single-object GET never returns leases (by design)

`GET /v1/hyresvard/extras/hyresobjekt/:code` returns `hyresobjektBaseSchema`
per Tenfast's OpenAPI docs (`/docs/` on the API host). That schema has **no
`avtal` field**, only `avtalStates`/`states`. The endpoint takes no
`includeAvtal`; its `populate` parameter is undocumented, and `populate=avtal`
returns no leases either (tried against test, 2026-10-14). Anything computed
from leases, such as `vacantFrom` in `mapTenfastRentalObjectToAvailabilityInfo`,
silently falls back to "vacant today" on that response. That was AVTAL-340:
the parking by-code route showed every space as vacant today.

`includeAvtal` exists only on `POST …/extras/hyresobjekt/batch-get` and
`GET /hyresvard/hyresobjekt`. Use batch-get even for a single code
(`getRentalObjectWithLeases`). It leaves unknown codes out of the response
instead of answering 404. Documented values: `signed` (signed and not
cancelled), `open` (all not cancelled), `all`. Leases are **sorted by
reference descending and limited to 10** per object. `getRentalObject`
(single GET) is still fine for callers that don't need leases, such as rent
articles and rent rows.

## The rent total on a rental object is the rent of today

`hyra`, `hyraExcludingVat` and `hyraVat` on a hyresobjekt are computed by
Tenfast for today: the sum of the rows in `hyror` that are in force today
(`from`/`to`, both days included) and have `includeInContract: true`. Checked
on production on 2026-11-10 (bostad, parkering, lokal): the rent `withRentAt`
sums for the next day matched Tenfast's total on 3,069 of the 3,070 objects
with rows, and the last one had a row changing at midnight. No endpoint takes
a date, so Tenfast can't give the rent for another day.

- **`includeInContract: false`** marks a row outside the total, such as the
  optional home insurance. `consolidationLabel` ("Summarad" in the Tenfast UI)
  only merges rows into one line on the invoice and says nothing about the
  total. It must be in `TenfastInvoiceRowSchema`: `z.object` strips unknown
  keys, and new leases lost the label when it was missing.
- **Future rows are in `hyror` already.** A rent raised at the turn of the
  year is a row ending 12-31 and a new row from 01-01.

A rental object vacant from a later day must show the rent of that day
(AVTAL-489). `mapTenfastRentalObjectToAvailabilityInfo` passes Tenfast's total
on as it is and marks each row with `includedInRent`. `withRentAt`
(`rental-object-availability-helpers.ts`) then recomputes the total from the
rows for a later day, in the routes. `rent.asOf` says which day the total is
the rent of. A row without the flag counts as included: only an explicit
`false` leaves a row out.

`withRentAt` keeps Tenfast's total (and `asOf` today) when the rows for the
day look incomplete, so a sum would be too low:

- **No included row is in force that day.**
- **A charge in force today has ended by then, and no row of the same article
  takes over.** That is what missing next-year rows look like when other rows
  remain. Taking over means starting after today: rows often share an article
  (a rent and its index supplement on 135 of 256 lokaler), and a sibling
  already in force is not a successor. A negative row that ends is trusted:
  on production (2026-11-10) the rows ending without a successor were rent
  discounts ("Hyresrabatt 2026-2028", 63 of 4,000 bostad), which are meant to
  end.

Run for move-in day 2027-01-16 on 7,727 production objects with rows
(2026-11-10): 33 rents changed, 2 fell back, none came out as 0, under half or
over double today's.

The day comes from:

- **Parking spaces:** the day is the final `vacantFrom`, after
  `determineVacantFrom` has weighed in the Xpand block.
- **Other rental objects:** leasing has no `vacantFrom` for them, so the
  caller gives the day (`rentAt` on the by-code availability route,
  `rentAtByRentalObjectCode` on the batch route).

`includeInContract` is read only. `createLease` and `importLease` strip it
before sending the rental object's rows to Tenfast. `consolidationLabel` is
sent along with each row.

Both `createLease` and `importLease` set `aviseringsTyp: 'stralfors'`
(`NEW_LEASE_NOTIFICATION_TYPE`). Leaving it out, as `importLease` used to, gives
"Aviseras ej" in Tenfast.

## Co-invoicing (samavisering) is Tenfast's, and hangs on the invoice settings

Tenfast groups a new lease with the tenant's other leases when it is created,
not when it is signed. We send nothing about it: no field to pick the group, and
not `disableAutoSamAvisering`, which turns it off for a lease. Tenfast's API docs
(test, 2026-11-17) have no field to pick the group. `parentAvtal` links an
addendum to its main lease and has nothing to do with co-invoicing.

Leases are grouped only when their tenants are equal or one set is a subset of
the other, and `aviseringsFrekvens`, `forskottAvisering`, `betalasForskott`,
`betalningsOffset` and internal/external all match. So the values that
`createLease` and `importLease` send (`1m`, `2v`, `1d`, `true`) must match the
existing leases in Tenfast. In November 2026 Tenfast set `forskottAvisering` to
`12d` on all leases, so leases created after their import could not be
co-invoiced properly until it was set back to `2v` on 2026-11-17.

Rules and examples: `core/src/processes/invoicedistribution/DOCS_Co_Invoicing.md`.

## Home insurance rows: pick the current one, and verify every write

Home insurance is a rent row in the lease's `hyror` with the article
from `resolveHomeInsuranceArticleId` (`services/home-insurance-article.ts`):
`config.tenfast.leaseRentRows.homeInsurance.articleId` when set, otherwise
the article with code `HEMFÖR`; null when there is none, and then no row is
home insurance. A lease can hold
several such rows (an ended one and a new one, or a row that ends before it
starts, left behind by cancels before AVTAL-526). Leases imported from Xpand
can also hold a second row of the article with a negative amount, which Xpand
used to pay money back: such a row is never the insurance, and cancel never
ends or removes it. Never take
`hyror.find()`: use `selectCurrentHomeInsuranceRow`
(`services/home-insurance.ts`), which picks the row in force today, else the
next to start, else the last ended; when that row has a `to` and an
open-ended row starts after it (a price change), it picks that row instead.
GET and the LF export use it. Add answers 422 when any row of the article is
open-ended or still to start (`hasOpenOrUpcomingHomeInsuranceRow`). Cancel
(`planHomeInsuranceCancel`) ends the row in force on `endDate` and removes
rows that would start after it, always keeping one row. The staff PATCH acts
on the row named by `rowId`.

Rows are changed with `PATCH …/extras/avtal/{id}/rows` (`rowsToDelete` ids,
`rowsToAdd` rows), via `updateLeaseInvoiceRows`: 404 maps to `not-found`,
400 to `bad-request`, anything else to `upstream-failed`.

**Verified against Tenfast test (AVTAL-526 spike, 2026-11-13):**

- Ending a row means deleting it and adding a copy with the new `to`. The
  copy gets a new `_id`, the old one is gone, and the lease's `hyra` is
  unchanged.
- A `rowsToDelete` id that is no longer on the lease makes Tenfast refuse
  the **whole** write with 400 `{"error":"All rowsToDelete must exist in the
avtal"}`. Nothing is added, so a second write on the same row can never
  leave a duplicate.
- A row added without `includeInContract` gets `false`. Tenfast accepts the
  field in `rowsToAdd`, so a replacement copies the original value
  (`withEndDate`); otherwise a row that counts in the rent total would drop
  out of it.

So the routes write through `writeHomeInsuranceRows` (leasing routes): on a
400 it reads the lease again rather than matching Tenfast's message. A row in
`rowsToDelete` that is gone gives 409 `home-insurance-row-changed` (staff
PATCH, Mina sidor cancel and add alike), with nothing written; otherwise the
400 is a real failure (503 `upstream-failed`, one `logger.error`). The
adapter logs a 400 as a warning only, so a race is not logged as an error.

After a successful write the routes still read the lease again
(`checkHomeInsuranceWrite`): it puts the lease in the list cache, gives the
new `rowId`, and catches rows someone else added at the same time. The staff
PATCH answers 409 on a mismatch (503 when the read fails), never 200; Mina
sidor cancel and add log it with `addedRowIds` and still answer 200/201. The
one race Tenfast cannot refuse is two adds on a lease with no home insurance
row (nothing in `rowsToDelete`); the log names the rows to remove.

### The staff list holds the leases in memory

`GET /leases/home-insurances` (leasing) lists home insurance rows for staff.
Tenfast's articles endpoint (`getLeasesWithHomeInsurance`) can neither
search, sort nor page, so `services/home-insurance-cache.ts` holds every
lease it returns in memory, and leasing filters, sorts and pages:

- The first read loads (one load shared by everyone asking) and waits up to
  10 s, then answers 503 `cache-warming` with `Retry-After: 30`. A failed
  load answers 503 `upstream-failed` and is not retried for 30 s.
- After five minutes a read is answered from memory while a load refreshes
  it in the background. A failed refresh keeps the old data.
- Writes go through: the staff PATCH, add and cancel put the lease they read
  after the write (for the check above) in place. A lease written during a
  load is put in place again on top of it. When the lease can't be read
  after a write, the next read reloads.
- Each pod has its own copy: a write shows at once on the pod that made it,
  and on the others at their next load, at most five minutes later.
- The LF export (`GET /leases/lf-export`) never uses the cache.
- Core's Excel export reads `GET /leases/home-insurances/all`: every matching
  item from one read of the cache, unpaged. Paging through
  `/leases/home-insurances` could mix pods or loads.

`rows=lf` uses the LF file's selection (`mapLeasesToLfListItems`), `rows=all`
lists every home insurance row (`mapHomeInsuranceRows`). Items carry the
tenant's `contactCode` only; names and personal identity numbers come from
contacts, in core.

## `cancellation.requested` vs `cancellation.cancelled` — easy to get backwards

On a lease's `cancellation` object:

- `requested: true` — a termination notice **has been given**. It stays unset
  while a SimpleSign notice awaits signing (`terminationSigningInProgress`), so
  use the stage to find those leases.
- `cancelled: true` — the termination notice was **itself later withdrawn**
  (i.e. the lease is _not_ ending after all). This does NOT mean "the lease
  is cancelled/ended" — that reading is backwards and was an actual bug.

To reliably check "this lease is genuinely still terminating," check
**both**: `cancellation.requested && !cancellation.cancelled`. `requested`
alone doesn't necessarily flip back to `false` when a notice is withdrawn, so
checking only `requested` can produce false positives.

## vacantFrom from leases: mostly the end date, not the notice flags

`getLeasedUntil` (`tenfast-rental-object-helpers.ts`) looks at leases in
force: `active`, `terminationScheduled`, `preTermination`,
`terminationSigningInProgress` and `upcoming`. A lease with a missing or unknown stage counts as in force without an end (not
vacant), so an unreadable lease never makes an object vacant.

- **No such lease:** vacant today.
- **Any of them without `endDate`:** not vacant (`vacantFrom` undefined). That
  covers a tenancy until further notice, a signed successor to a terminated
  lease and a notice that awaits signing.
- **Otherwise:** vacant the day after the latest end, but never before today.
  A lease past its end date can stay in force until Tenfast moves it to
  `terminated` (AVTAL-408).

An `upcoming` lease claims the object on top of this (`isClaimingLease`),
unless notice has been given on it (`cancellation.requested`, not withdrawn)
and it has an end date (AVTAL-517). Then the object is vacant the day after
the latest end among the leases in force, so the time between two leases is
never offered. Only notice counts: an upcoming fixed-term lease without
notice, a draft and a lease out for signing still claim the object.

`determineVacantFrom` keeps undefined as undefined, whatever the Xpand block
says. Rule decided in AVTAL-343, with the exception for upcoming leases in
AVTAL-517.

On Tenfast test (2,229 objects, 2026-10-14), `endDate` was set exactly when
notice had been given, both on terminating and on upcoming leases. No lease
had a withdrawn notice. A withdrawn notice (`requested && cancelled`) still
counts as no end, in case Tenfast leaves the date behind.

Seen on staging 2026-11-05: `send-simplesign-termination` moves the lease to
`terminationSigningInProgress` at once, with `endDate` null until the tenant
has signed. The end date is in `simplesignTermination.preliminaryEndDate`, which
`getLeaseEndDate` (`helpers/tenfast.ts`) returns for display. `getLeasedUntil`
ignores it on purpose.

The `states` filter on `/v1/hyresvard/extras/avtal/articles/:id` (home
insurance export) only accepts `active`, `upcoming`, `preTermination` and
`terminationScheduled`. Any other value, `terminationSigningInProgress`
included, gives 400 `Invalid state`. An unknown article id also gives 400
(`Kunde inte hitta artikeln`), not 404. Checked on Tenfast test 2026-11-09.

## Query syntax

`/v1/hyresvard/avtal/search` supports nested bracket-notation filters, e.g.:

```
filter[stage]=terminationScheduled&filter[hyresobjekt][typ]=parkering
```

The `populate` param controls whether nested refs (`hyresobjekt`,
`hyresgaster`) come back as raw ObjectId strings or fully-populated objects
— see the schema-leniency section above for why this matters.

`/v1/hyresvard/hyror/search` takes the same filters on invoices. Economy's
`getOpenInvoices` uses `filter[state]=ny,ej-avprickad,forsenad,delvis-betald,pamind,gracePeriod`
for the list of open invoices (see `core/src/processes/reports/DOCS_Open_Invoices.md`).
Its response shape is not yet verified against Tenfast test, so its schema
(`TenfastSearchInvoiceSchema`) is lenient: refs may come back as ids or
objects. Economy's `fetchAllTenfastPages` stops at 100 pages, so if this
endpoint also caps pages at 100 records, more than 10,000 open invoices
fails as `pagination-error` rather than returning a partial list.

**Debugging with curl:** `curl` interprets literal `[...]` in a URL as its
own range/glob syntax and fails with `bad range in URL` — this is a
client-side curl quirk, unrelated to whether Tenfast's server or axios
(Node) accepts raw brackets (they do). Use `curl -g` or
`--data-urlencode` when testing these URLs by hand.

## Tag cache

There's a module-level tag cache in `tenfast-adapter.ts` (5 min TTL). Tests
that verify tag propagation must bust the cache by spying on `Date.now` —
follow the existing `describe('tag propagation')` pattern in
`tenfast-adapter.test.ts` rather than reinventing it.

## Article cache and VAT rent rows

There's also a module-level article-catalog cache in `tenfast-adapter.ts`
(`getArticles`, 5 min TTL, same pattern as the tag cache above, but with one
deliberate difference — see "Fails closed" below). It's used by
`createLease` when `includeVAT` is true: a rent row's `article` is just an
ObjectId, and the human-readable code (e.g. `HYRAG`) plus the article's own
fixed VAT rate live on the article itself, fetched via
`GET /hyresvard/articles`. VAT-inclusive articles are a separate article
from their VAT-free counterpart, always named with a trailing `M` (e.g.
`HYRAG` -> `HYRAGM`). `applyVatToRentRows` swaps a row's `article`/`vat` to
its `M` counterpart when one exists in the catalog; rows whose article has
no VAT counterpart are left untouched (and logged via `logger.warn`, since
that's otherwise silent and indistinguishable from "this article genuinely
has no VAT variant").

**Fails closed, unlike the tag cache:** `getTags` swallows a fetch/parse
failure and falls back to an empty `Map` — acceptable there since tags only
affect optional display info. `getArticles` instead **re-throws** on
failure (status != 200, schema parse failure, or network error) rather
than falling back to `[]`. If it fell back silently, `createLease` would
build a lease with `vatEnabled: true` but no row actually switched to its
VAT article — wrong and undetectable by the caller. `createLease` catches
this specific failure and returns `{ ok: false, err:
'could-not-fetch-articles' }`, failing the whole lease creation rather than
creating one with incorrect VAT. When `includeVAT` is false, rows are
passed through exactly as configured on the rental object — deliberately
not force-zeroed. Confirmed with product (AVTAL-326, 2026-10): existing
VAT on a rental object's own rows must not be stripped just because a
particular lease doesn't itself require VAT.

Tests that exercise the article cache must bust it between cases — unlike
the tag cache above, these tests use `jest.useFakeTimers()` +
`jest.setSystemTime()` (a different time per test, `jest.useRealTimers()`
in `afterEach`) rather than spying on `Date.now` directly; see the
`describe('VAT rent row article swap', ...)` block in `createLease` in
`tenfast-adapter.test.ts`.
