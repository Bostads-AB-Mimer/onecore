# Deterministic signals

`scripts/signals.mjs` sets the floor from the diff alone. Tests:
`node --test .claude/skills/pr-risk-assess/scripts/signals.test.mjs`.

## Changing a rule

The rules live in one place: the `FILE_RULES` table in `scripts/signals.mjs`
(per-file rules) plus `PR_RULES` (rules decided for the whole PR). The table
below documents the same rules. A test fails if the two disagree on a rule's
name or floor, so change both in the same commit, add a test for the new
behaviour, and re-measure the hit rate if you can.

## File categories

The diff is read with `--text`, so a `.gitattributes` can't hide a file's
lines by marking it binary. A file whose diff has a NUL byte (a real binary
file) still goes through the line rules but doesn't count towards the size.

Each changed file is one of `generated` (under `generated/`), `lockfile`,
`test` (`.test.`, `.spec.`, `test/`, `tests/`, `__tests__/`, `.jest/`),
`docs` (`*.md`, `docs/`) or `logic`. Rules see logic files unless they say
otherwise. Size counts logic lines only. A renamed file matches path rules
under its old and its new path.

"Backend" below means `core/`, `services/` and `apps/*/backend/`.

## Rules

The floor is the lowest tier a PR gets when the rule fires; the PR's floor is
the highest floor of all rules that fired. "Hit rate" is the share of the 200
PRs merged between #784 and #1014 (Sep–Dec 2026) that the rule fired on,
measured before `services/*/src/app.ts`, `service-auth/` and `.gitattributes`
were added to `auth`, `shared-utilities` and `governance`.

| Rule                         | Floor   | Fires on                                                                                                                                                                                                                     | Hit rate |
| ---------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `auth`                       | high    | `app.ts`, `middlewares/` (including `route-roles.ts`) or `services/auth-service/` under `core/src/` or `apps/*/backend/src/`; `services/*/src/app.ts` (where a service wires in its auth)                                    | 8.0%     |
| `role-gate`                  | high    | a changed `requireRole(`, `realm_access` or `roles.includes(` in backend code                                                                                                                                                | 2.5%     |
| `migrations`                 | high    | `services/*/migrations/`, `services/*/prisma/migrations/`                                                                                                                                                                    | 8.0%     |
| `messaging`                  | high    | `services/communication/`, `core/src/services/communication-service/`, `core/src/adapters/communication-adapter/`                                                                                                            | 6.0%     |
| `messaging-call`             | high    | a changed `send…Sms(` or `send…Email(` call (`sendWorkOrderSms(`, `sendBulkEmail(`, …) or `/send-email`, `/send-sms`                                                                                                         | 7.5%     |
| `node-env`                   | high    | a changed line mentioning `NODE_ENV`                                                                                                                                                                                         | 2.5%     |
| `contacts`                   | high    | `services/contacts/src/`, except `src/scripts/`                                                                                                                                                                              | 7.0%     |
| `protected-identity`         | high    | a changed logic line mentioning protected identity or "skyddad" (tests don't count)                                                                                                                                          | 9.5%     |
| `shared-utilities`           | high    | `libs/utilities/src/` `logging/`, `middlewares/`, `contact-details/`, `service-auth/`, `resource/` or `health-check/`                                                                                                        | 2.5%     |
| `xpand-write`                | high    | an added SQL or knex write in an Xpand adapter (see `xpand-adapter`); in the property service, raw SQL writes only                                                                                                           | 2.0%     |
| `tenfast-write`              | high    | an added `method: 'post'/'put'/'patch'/'delete'` or `.post(`, `.put(`, `.patch(`, `.delete(` in a `services/` or `core/` path containing "tenfast"                                                                           | 2.0%     |
| `xledger-write`              | high    | an added `mutation` or `create/update/delete/add…Customer/Invoice/Transaction/Payment(` in a `services/` or `core/` path containing "xledger"                                                                                | 1.5%     |
| `raw-sql-interpolation`      | high    | an added raw-SQL template (`.raw(`, `.whereRaw(`, …, `$queryRawUnsafe(`) that interpolates anything but a SCREAMING_CASE constant or a `placeholders` list                                                                   | 0.5%     |
| `governance`                 | high    | `.github/workflows/`, `.github/actions/`, `.github/CODEOWNERS`, every non-`.md` file under `.claude/` (settings, hooks, skill scripts), and `.gitattributes` in any folder (it changes how git diffs a file); all categories | 1.5%     |
| `infra`                      | high    | Dockerfiles, `k8s/`, `turbo.json`, `pnpm-workspace.yaml`, `docker-compose*`, `.nvmrc`                                                                                                                                        | 3.5%     |
| `shared-types-field-removed` | high    | a zod field (`z.…` or `…Schema`) or single-line `z.enum` value removed from a `libs/types/` file and not re-added in that file                                                                                               | 2.0%     |
| `release-aggregate`          | high    | `epic/*`, `release/*` or `develop` merged into main                                                                                                                                                                          | 0%       |
| `contacts-tooling`           | medium  | the rest of `services/contacts/` (scripts, knex config, test-db setup)                                                                                                                                                       | 2.5%     |
| `shared-utilities-other`     | medium  | the rest of `libs/utilities/` (excel, pagination, concurrency, rental-objects, `index.ts`, …)                                                                                                                                | 4.5%     |
| `xpand-adapter`              | medium  | any logic change in a `services/**/xpand*` or `*soap*` file, or in `services/property/src/adapters/` (its database is Xpand's)                                                                                               | 24.5%    |
| `raw-sql`                    | medium  | an added `.raw(`, `.whereRaw(`-style call or `$queryRaw`/`$executeRaw`                                                                                                                                                       | 15.5%    |
| `economy`                    | medium  | `services/economy/`                                                                                                                                                                                                          | 21.0%    |
| `shared-types`               | medium  | `libs/types/`                                                                                                                                                                                                                | 26.5%    |
| `core-adapters`              | medium  | `core/src/adapters/` (non-generated)                                                                                                                                                                                         | 28.0%    |
| `scheduled-scripts`          | medium  | `core/src/scripts/` (CronJob scripts)                                                                                                                                                                                        | 10.5%    |
| `core-processes`             | medium  | `core/src/processes/`                                                                                                                                                                                                        | 12.0%    |
| `tenfast`                    | medium  | a `services/` or `core/` path containing "tenfast"                                                                                                                                                                           | 30.0%    |
| `odoo-adapter`               | medium  | the work-order Odoo adapter                                                                                                                                                                                                  | 5.5%     |
| `dependencies`               | medium  | a dependency entry changed in a `package.json` (not `"version"`)                                                                                                                                                             | 5.5%     |
| `delete-route-or-job`        | medium  | an added DELETE route, `cron.schedule`, `new CronJob` or `setInterval` in backend code                                                                                                                                       | 3.5%     |
| `ci-config`                  | medium  | the rest of `.github/` (`build.matrix.json`, dependabot config); all categories                                                                                                                                              | 2.0%     |
| `agent-instructions`         | medium  | `AGENTS.md`, `CLAUDE.md` (any folder) and `.claude/**/*.md` (skill docs); all categories                                                                                                                                     | 16.5%    |
| `lockfile-only`              | medium  | `pnpm-lock.yaml` changed without a `dependencies` hit (transitive upgrades)                                                                                                                                                  | 0.5%     |
| `generated-without-source`   | medium  | generated types changed with no change in `services/`, `core/src/services/` or `libs/types/`                                                                                                                                 | 0.5%     |
| `backend-logic`              | medium  | logic under `core/src/` or `services/*/src/` when no other rule fired                                                                                                                                                        | 6.0%     |
| `size`                       | +1 tier | low → medium above 800 logic lines or 4 packages; medium → high above 2,000 logic lines or 6 packages (`libs/types` not counted)                                                                                             | 9.5%     |

The ticket id is read from the branch name, then the PR title: `MIM-`,
`UTH-`, `AVTAL-`, `DEV-` or `EKO-`.

## Back-test (deterministic floor only)

Over the 200 PRs #784–#1014: low 17%, medium 52%, high 31%. The rules
before this table (measured on #633–#875) gave 19% / 40% / 41%, and 22% /
36% / 42% on #784–#1014. Diffs are three-dot diffs against the PR's base,
as the workflow sees them.

## Limits

The rules read the diff line by line. They can't see:

- SQL built across several lines (a template literal that opens on one line
  and interpolates or writes on the next).
- SQL built by string concatenation: `raw-sql-interpolation` only looks for
  `${…}` in a template literal, so `.raw('… ' + value)` is only `raw-sql`.
- Xpand writes through SOAP calls rather than SQL, and Prisma writes to the
  few Xpand models the property service maps (`typeText`).
- Which URL an HTTP call goes to when it is on another line: Tenfast's
  read-only `POST …/batch-get` counts as a `tenfast-write`, and a
  `Map.delete(` in a Tenfast file does too.
- Values removed from a `z.enum([...])` that spans several lines, schema
  fields that aren't on their own `name: …` line, and renamed fields outside
  zod schemas.
- A behaviour change hidden in an innocent-looking file (a changed default,
  a filter, an error swallowed). That is what the LLM step is for.
