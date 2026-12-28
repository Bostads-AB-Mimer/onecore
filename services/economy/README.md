# Introduction

Microservice for economy in ONECore.

## Installation

We use pnpm as our package manager: https://pnpm.io/installation

1. Fill out values in src/common/config.ts
2. Use required version of node `nvm use`
3. Install packages: `pnpm install`

## Development

Start the development server: `pnpm run dev`

## Env

According to .env.template.

---

## Rental Invoice Accounting

Accounting for rental invoices is exported to Xledger by two scripts. Each one handles invoices from its own rental system:

- `src/scripts/import-rental-invoices.ts` handles invoices created in Xpand. It runs as the `import-rental-invoices` cronjob. It imports invoices that are not yet exported into a batch in `invoice_data`, writes contact, aggregate and ledger CSV files and uploads them to Xledger. Then it records the invoices in `invoice_import_status`. Arguments: `[companyIds] [earliestStartDate] [dryRun]`, by default `001,006` and `2025-10-01`. With `dryRun`, the files are written to `RENTAL_INVOICES__EXPORT_DIRECTORY` but nothing is uploaded or marked as imported. Code: `src/services/xpand-rental-invoice-service`.
- Invoices created in Tenfast are exported by the `export-rental-invoice-accounting` cronjob. It runs `core/src/scripts/export-rental-invoice-accounting.ts`, which calls this service. Invoices are marked as exported in Tenfast. Code: `exportRentalInvoicesAccounting` in `src/services/invoice-service`. For local runs, use `src/scripts/export-rental-invoices-accounting.ts`.

Every external recipient (contact code not starting with `I`) of an exported Tenfast invoice must exist as a customer in Xledger:

- `GET /accounting/invoice-recipients/:companyId/missing-customers` lists the external recipients of every invoice not yet exported that Xledger has no customer for. Core calls it before the export and creates the missing customers.
- `POST /accounting/import-invoices/:companyId` looks up the external recipients of each batch in Xledger before adding accounting. Invoices whose recipient is missing are held back: they are not uploaded or marked as exported, each gets a `missing-customer` error, and the response lists their recipients once in `missingCustomerCodes`. They are exported by a later call once the customer exists. Until then they stay among the first invoices each call reads, like invoices with errors, so a recipient that cannot be created (for example one missing in Contacts) needs a manual fix. If the lookup fails, the call fails with `export-failed` and nothing is uploaded. The debug route by OCR has no such check.

Before creating a missing Xledger customer from Core, check that it exists: `/customers/:code/sync` with `create=true` also updates existing customers.

The two scripts do not share any state about which invoices are exported.

---

## Debt Collection

### Process

Each day, one or more CSV files are created on the Xledger SFTP server.
These files can currently contain 3 things:

- Expired rent invoices
- Expired miscellaneous invoices
- Balance corrections

A cronjob runs the `src/scripts/import-debt-collection.ts` script every day.
The script downloads any new files from the Xledger SFTP server, processes them, and uploads the results to the Sergel Inkasso (Mimers current debt collection partner) SFTP server in the format that they require.

### Data sources

While Mimer moves from Xpand to Tenfast, contacts, invoices and rental properties can be in either system.
Each one is looked up in Tenfast first; only what Tenfast doesn't have (404) is looked up in Xpand.
A failed Tenfast lookup fails the whole file instead of falling back to Xpand.

Leases are only looked up in Tenfast. An Xpand invoice doesn't need one: it takes its lease ids from its invoice rows and its last debit date from Xpand.
A Tenfast invoice whose lease is missing in Tenfast is still sent, without a last debit date.
A Tenfast rent invoice none of whose lease ids is for its main rental property (the lease's rental object in Tenfast) fails the whole file, rather than going to Sergel without a lease id.

The object description in a rent invoice's comment (e.g. "3 rum och kök", "Parkeringsplats utan el") is the type caption in Xpand, for every rental property, also those from Tenfast: Tenfast only has the general type ("bostad", "parkering"). It is taken from company 001 (Bostads AB Mimer) only, as the same rental property can have another type in 006 or 999. A rental property without a type caption in Xpand, or with different captions among its rows that are not delete-marked, fails the whole file.

After `Enhet:` and the postal code the comment has the object's 4-digit number, the last part of its rental id (`0102` for `924-002-01-0102`).

The comment of posts 130 and 140 starts with the lease id, always 18 characters, as agreed with Sergel: they read the period, address, object type and area at fixed positions after it (the period at position 78). The few longer lease ids (e.g. `/141`, `/03T`, `/04T4`) are cut to 18 there. Sergel takes the whole lease id from post 129, which has each invoice's own lease id (without dashes) and last debit date. Post 110 is about the debtor and keeps the first invoice's.

### Local testing

There are 3 endpoints in the debt collection service that can be used to test the processing of each type of file.
The endpoints accept a CSV file of varying format (specified below) and return what would be sent to Sergel Inkasso if that CSV file was processed by the `import-debt-collection` script.

- `/debt-collection/rent-cases`
  Handles rent invoices.
  Input format:

  ```
  Kundnr;Fakturanr;Fakturadatum;Förfallodatum;Fakturabelopp;Kvarstående belopp;Kommentar
  P123456;552611002422232;2026-09-16;2026-09-30;2993.0000;2993.0000;
  P112233;552611002422224;2026-09-16;2026-09-30;2426.0000;2426.0000;
  P445566;552611002422216;2026-09-01;2026-09-09;3665.0000;3665.0000;
  ```

- `/debt-collection/random-invoices`
  Handles miscellaneous invoices.
  Input format:

  ```
  Kundnr;Fakturanr;Fakturadatum;F�rfallodatum;Fakturabelopp;Kvarst�ende belopp;Kommentar
  P123456;552611002422232;2026-09-11;2026-09-30;2030.0000;2030.0000;510-006-02-0201/04: Flexning
  P112233;552611002422224;2026-09-11;2026-09-30;2842.0000;2842.0000;807-005-03-0301/07: Handhavande vitvaror
  P445566;552611002422216;2026-03-10;2026-04-09;254.0000;54.0000;807-033-03-0201/02: Förbrukning el, vatten, värme
  ```

  Xledger can add an `OCR` column after `Fakturanr` (EKO-105). The column is found by its header, so files with and without it are both read.
  With the column, every row must have an OCR of 1–25 digits, otherwise the file fails. The OCR is written to post 130 in its own 25-character field, after the comment padded to 200 characters.
  Without it, post 130 looks as before. Rent invoices don't get an OCR, since their invoice number is the OCR: an `OCR` column in the rent file is dropped without being checked.
  Besides an `OCR` column, the ströfaktura file must have exactly the 7 columns above, so that an unknown column fails the file instead of shifting the others. The rent file is not checked this way.
  When a file fails, the run mail gives the reason for CSV errors, e.g. `Missing OCR on line 3`. Other errors say to check the log.

  ```
  Kundnr;Fakturanr;OCR;Fakturadatum;Förfallodatum;Fakturabelopp;Kvarstående belopp;Kommentar
  P123456;12345;1234567890123;2026-09-11;2026-09-30;2030.0000;2030.0000;510-006-02-0201/04: Flexning
  ```

- `/debt-collection/balance-corrections`
  Handles balance corrections.
  Input format:
  ```
  Kundnr;Typ;Fakturanr;Datum;Belopp;Kvarstående_belopp
  P123456;Kredit;13318;2026-05-22 00:00:00;2030.0000;0.0000
  P112233;Betalning;552611002422232;2026-05-22 00:00:00;100.0000;2883.0000
  P445566;Betalning;552611002422224;2026-05-22 00:00:00;2400.0000;26.0000
  ```

Example curl command:

```bash
curl -X POST 'http://localhost:5080/debt-collection/rent-cases' \
  --header 'Accept: */*' \
  --form-string 'csv=Kundnr;Fakturanr;Fakturadatum;Förfallodatum;Fakturabelopp;Kvarstående belopp;Kommentar
  P123456;552611002422232;2026-09-16;2026-09-30;2993.0000;2993.0000;
  P112233;552611002422224;2026-09-16;2026-09-30;2426.0000;2426.0000;
  P445566;552611002422216;2026-09-01;2026-09-09;3665.0000;3665.0000;'
```
