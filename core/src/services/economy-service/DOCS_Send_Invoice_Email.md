# Download and email an invoice

Invoices in the tenant ledger (property-tree) can be downloaded and emailed to the customer.

- **Download rent notice**: `GET /invoices/{ocr}/pdf`. Shown when the invoice has `hasRentNoticePdf`, which economy sets on invoices found in the rent system with an OCR number. Miscellaneous invoices keep their own "Se PDF" link (`invoiceFileUrl`). Invoices from the old system have no PDF.
- **Email invoice**: `POST /invoices/{invoiceId}/send`. Works for rent notices with a PDF and for miscellaneous invoices with a ledger file.

`POST /invoices/notify-batch` runs the same rent notice branch (`sendRentNoticeEmail`) for many OCR numbers. It reports failures as strings in `failed[]`, the same strings as before (`toNotifyBatchError`); a tenant whose protected identity is still redacted is reported as `protected-identity`.

`POST /v1/invoices/{invoiceId}/send` is the same email for an integration: Tenfast calls it instead of sending invoice emails itself (AVTAL-225). See [Email from an integration](#email-from-an-integration).

Both branches take the recipient from the contacts service (`tenantAwareContactLookup`), never from leasing, and fail closed: a protected identity that is not revealed is not emailed. The email goes to the primary address, falling back to the first one. The greeting uses the first name (full name if missing) of a person, or the name of an organisation.

Outside production every email goes to `config.emailAddresses.tenantDefault`.

## Email flow

```mermaid
flowchart TD
    A[POST /invoices/:invoiceId/send] --> T{body invoiceType}
    T -->|Other| B
    T -->|Regular or not given| R1[In parallel: economy GET /invoices/by-ocr/:invoiceId<br/>and GET /invoices/:invoiceId/pdf]
    R1 -->|rent notice found, PDF missing| E404P[404 pdf-not-found]
    R1 -->|error| E500[500 unknown]
    R1 -->|rent notice found| R2[First lease id → leasing getLease → the tenant in body contactCode,<br/>or the first tenant → contacts service lookup of the tenant]
    R2 -->|no lease id / lease / tenant / contact| E422R[422 no-recipient]
    R2 -->|contactCode is not a tenant on the lease| E422R
    R2 -->|contact lookup failed| E500
    R2 -->|protected identity still redacted| E422R
    R2 -->|no email address| E422E[422 no-email]
    R2 --> S

    R1 -->|not a rent notice in the rent system| B[economy GET /invoices/:invoiceId]
    B -->|404| E404I[404 invoice-not-found]
    B -->|error| E500
    B -->|Regular: rent notice from the old system| E404P
    B -->|Other: miscellaneous invoice| M1[In parallel: contacts service lookup of invoice.reference<br/>and economy GET /invoices/:invoiceId/file]
    M1 -->|file: invoice or file missing| E404F[404 pdf-not-found / invoice-not-found]
    M1 -->|file: download failed| E500
    M1 -->|contact not found| E422R
    M1 -->|contact lookup failed| E500
    M1 -->|protected identity still redacted| E422R
    M1 -->|no email address| E422E
    M1 --> S

    S{expirationDate?} -->|missing| E422D[422 missing-due-date]
    S --> T[communication send-invoice-notification-email<br/>with faktura-invoiceId.pdf attached]
    T -->|failed| E500S[500 send-failed]
    T --> OK[200 sent: true]
```

The rent system is asked first (`sendInvoiceEmail`): a rent notice is there before it reaches the ledger, and that one lookup returns everything the email needs. The ledger is only asked about invoices the rent system does not have.

A rent notice on a lease with several tenants is in each tenant's ledger. The app sends the ledger's contact as `contactCode`, and core emails that tenant once it has checked the contact is a tenant on the lease (422 `no-recipient` otherwise). Without `contactCode`, as in `notify-batch`, the first tenant is emailed. A miscellaneous invoice always goes to the customer it is billed to.

A miscellaneous invoice is never in the rent system. The app knows the invoice's type and sends it as `invoiceType`; for `Other` core goes straight to the ledger. The value only saves the lookup: the type the ledger reports decides whether the invoice is emailed as a miscellaneous invoice.

404 and 422 are logged at `warn` by the route. 500s are logged by the adapter that failed.

## Email from an integration

`POST /v1/invoices/{invoiceId}/send` (`core/src/api/v1/invoices`) runs `sendRentNoticeEmail` for an integration. It sends rent notices only: the ledger fallback for miscellaneous invoices is not reachable from it, so any other invoice number answers 404. It takes only `contactCode` and needs the Keycloak role `invoices:send-email` or `api-access`. The role opens only this route; the internal `POST /invoices/{invoiceId}/send` keeps plain `api-access`.

`invoiceId` must be digits only (400 `invalid-request` otherwise). It is checked before any lookup, and the economy adapter URL-encodes it, so it cannot address another path on the economy service.

Every request carries an `Idempotency-Key`, so a retry does not email the tenant twice. The key is held in memory for 24 hours, like the lease termination confirmation's.

The key lives in one core process, so the guarantee only holds while retries reach that same running process. After a restart or a deploy, or on another core instance, the key is unknown: a retry with it is treated as a new request and sends the email again, also after a 502 `send-failed`. Core has no database of its own to keep the keys in.

```mermaid
flowchart TD
    A[POST /v1/invoices/:invoiceId/send] --> K{Idempotency-Key}
    K -- missing --> E400[400 missing-idempotency-key]
    K --> B{body valid and invoiceId digits only?}
    B -- no --> E400b[400 invalid-request]
    B --> C{claim key for invoiceId + contactCode}
    C -- already succeeded --> OK[200 sent, nothing sent again]
    C -- other invoice or contactCode --> E409a[409 idempotency-conflict]
    C -- still running --> E409b[409 request-in-progress]
    C -- earlier send-failed --> E409c[409 outcome-unknown, nothing sent]
    C -- claimed --> S[sendRentNoticeEmail]
    S -- sent --> M[mark key succeeded] --> OK2[200 sent]
    S -- failed before the send, or a lookup threw --> R[release key]
    R --> F{failure}
    F --> E404[404 invoice-not-found / pdf-not-found]
    F --> E422[422 no-recipient / no-email / missing-due-date]
    F --> E502[502 lookup-failed]
    S -- send failed --> U[keep key as outcome-unknown] --> E502b[502 send-failed]
```

What the integration does next:

- 400, 404 and 422 are not worth retrying unchanged. The key is released, so the same key works once the request or the data is fixed. 404 is logged with `logger.error`: the integration just issued the invoice, so it is expected to exist.
- 409 `request-in-progress`: an earlier request with the key is still running. Retry later.
- 502 `lookup-failed`: a lookup in the rent system, leasing or contacts failed or threw. Nothing was sent and the same key can be retried.
- 502 `send-failed` is an unknown outcome: the communication service may have sent the email before it failed or timed out. The key is kept as `outcome-unknown` for 24 hours, and a retry with it answers 409 `outcome-unknown` without sending. Sending again takes a new key, which makes a possible second email the caller's deliberate choice.

## Miscellaneous invoice PDF

Economy `GET /invoices/{invoiceNumber}/file` looks up the invoice in the ledger. It downloads `invoiceFile.url` server-side, without the ledger API token, because the link opens without a login. It answers 404 `{ reason: invoice-not-found | file-not-found }`.
