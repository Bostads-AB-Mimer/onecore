# ONECore - Contacts Microservice

Microservice providing the canonical source of contact and customer data in the ONECore platform.

# Overview

## Service

The service provides:

- **/contacts** - The contacts API. Search for or retrieve contact data by wildcard, canonical ID, phone number, etc
- **/health** - Health and diagnostics endpoints
- **/swagger** - Swagger UI

## Application Architecture

### Inversion of Control

This module employs a simplistic variant of Inversion-of-Control to wire itself up, meaning that all collaborators
and dependencies are created up front and each module/layer is provided their required collaborators up front.

This enables:

- Any slice of the application can be used and tested in isolation without mock-gymnastics.
- No runaway import-with-side-effects, except for the application entry point.
- Firing up full application instances with granular control of configuration doesn't have to rely on global state

### Route schemas as code

Unlike the rest of the platform, at the time of writing, this application does not rely on **swagger-jsdoc** and
instead uses **koa-okapi-router** that allows defining Koa routes as schema objects that provide type-safety to the
Koa Context and servce as the source for generating the openapi.json/swagger.json.

### Data Source

This module defines a **ContactRepository** interface, of which one implementation exists - **xpand**.

Related contacts (god man, förvaltare, annan fakturamottagare) are the exception: they are read from the
service's own `contact_relation` table, populated from Xpand by the import in the
[ONECore-scripts](https://github.com/Bostads-AB-Mimer/ONECore-scripts) repository (`contact-relations/`).
Only the names shown for a related contact still come from Xpand.

The data quality of the production source is, for lack of better words, all over the place.
The bulk of the application deals with making the unstructured information searchable and presentable.
For any meaningful testing, manual or automated, you will need a data set that is production-like.

### Protected identity (skyddad identitet)

An individual with `cmctc.lagsokt` set has a protected identity. Every contact carries
`protectedIdentity: boolean`, and a protected individual is redacted (name and national id become
`'redacted'`; addresses, phone numbers and email addresses are dropped) **unless** they are:

- **a tenant** — on a lease in Tenfast that is current, upcoming, terminated, or ended at most 60
  days ago, so final invoices can still be sent. Tenfast is the master for leases and this service
  may not call it, so **core** decides: it checks the lease in Tenfast (via leasing) and asks again
  with `/contacts/batch?verifiedTenants=true`, which returns the requested contacts unredacted
  (`revealProtectedTenants` in `core/src/processes/contacts`). Leases in Xpand (`hyavk`) do not
  count; or
- **an annan fakturamottagare** — the related side of an active `annan_fakturamottagare` row in
  `contact_relation`, decided here from this service's own database.

Our protected tenants are already anonymised in Xpand, and invoicing needs their name and address.
Every read through core passes through `revealProtectedTenants`; a direct read of this service
without `verifiedTenants` returns protected tenants redacted. If the lease lookup fails, the
contact stays redacted (fails closed).
Names of related contacts (`relatedContacts`) are always redacted for protected identities.
Leasing's legacy contact model still hides the identity and email address of every protected
identity; core's `/contacts/:contactCode` and `/tenants/by-contact-code/:contactCode` fill both
in from this service
(`withProtectedIdentityDetails` with `tenantAwareContactLookup`), so the kundkort follows the same
rule. They also set
`protectedIdentityDetails` (`shown`, `withheld`, or `unavailable` when this service could not be
reached — the details then stay hidden) so the UI does not mistake a failed lookup for the rule.

### Contact details per environment

`CONTACT_DETAILS__MODE` decides what email addresses and phone numbers this service and leasing
return. Both read it on every request.

| Value         | Email                                    | Phone                                                                                                       |
| ------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `real`        | from Xpand                               | from Xpand                                                                                                  |
| `placeholder` | `redacted+<contactCode>@example.invalid` | `070-174 06 NN`, a number PTS keeps for fiction, picked from the contact code; the phone comment is dropped |
| `redacted`    | `redacted`                               | `redacted`                                                                                                  |

Placeholders replace values that exist; a contact with no email or phone in Xpand gets none.
Unset or empty falls back to `real` when `NODE_ENV` is `production`, else `redacted`. An unknown
value gives `redacted`. Protected identities keep the handling above in every mode. Leasing's
legacy contact model gives a protected identity `redacted` email and phone in `placeholder` and
`redacted` mode, and no email in `real` mode.

### Build

This module builds as both **cjs** and **esm**, serving as a pilot within the platform for moving away
from the legacy of **cjs**. The green-ness of the **esm** grass may have been over-advertised.

## Test setup

There are two types of automated tests:

- **Plain unit tests** that focus mainly on data transformation and inference.
- **End-to-End tests** that apply their own data sets to the database, start an application on a random port and perform HTTP requests.

#### de:apply-seed

This script will clean out the local database and apply the full data set from `seed.sql`.

This is useful for quickly adding data while testing in development mode, but running the test suite will
clean out, repopulate and trim the database.

A number of end-to-end tests rely on a **known data set** so test failures are to be expected if you
modify the set in `seed.sql` for manual testing.

## License

© 2026 Bostads AB Mimer. [AGPL-3.0-only Licensed](./LICENSE)
