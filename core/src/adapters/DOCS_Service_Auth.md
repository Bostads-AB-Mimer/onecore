# Service tokens between core and the services

When configured, core attaches a Keycloak token to the calls it makes to the
onecore services, and every service can check that token before it handles the
call.

**The check is off by default.** Each service turns it on with
`SERVICE_AUTH__MODE`, set per environment in the ops repos. With the mode unset,
a service behaves exactly as it did before this was added.

- Core side: [`service-auth.ts`](./service-auth.ts) (attaches the token) and
  [`../services/auth-service/service-token.ts`](../services/auth-service/service-token.ts)
  (gets it from Keycloak).
- Service side: `serviceAuth`, `serviceAuthFromConfig` and `requireCallerRole`
  in [`libs/utilities/src/service-auth`](../../../libs/utilities/src/service-auth/index.ts).

## Why

[ARCHITECTURE.md](../../../ARCHITECTURE.md) says core is the only caller of the
services. This check adds caller verification on top of the network setup:
with it on, a service also verifies who is calling. The call must carry a token
that Keycloak signed, that is meant for the services, and that comes from a
client the service knows.

The token can also carry the staff member behind the call, with their roles.
A service can then check roles itself instead of trusting core's decision
(keys does this with `requireCallerRole`).

## One call

```mermaid
sequenceDiagram
    participant A as Caller (portal, job, partner)
    participant C as Core
    participant K as Keycloak
    participant S as Service

    A->>C: request
    C->>C: axios: is the URL a service base URL, outside the open paths?
    C->>K: get a token (cached until 30 s before it expires)
    K-->>C: staff member's exchanged token, or core's own
    C->>S: call with Authorization: Bearer <token>
    S->>S: logger, then token check, then body parser, then routes
    S->>K: signing keys (fetched once, kept fresh in the background)
    alt token valid (or mode off/log)
        S-->>C: the route's normal answer
        C-->>A: the route's normal answer
    else mode enforce and token refused
        S-->>C: 401 with x-onecore-service-auth: rejected
        C->>C: log, drop the cached token (unless under 10 s old)
        C-->>A: 502 Bad Gateway (never 401)
    end
```

## The two kinds of token

| Who is behind the call                                                                                       | Token core sends                                                                                      | `azp` the service sees | Listed in                       |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------- |
| A staff member logged in through core's login client                                                         | Their token, exchanged (Keycloak standard token exchange) for one whose only audience is the services | core's login client    | `SERVICE_AUTH__USER_CLIENTS`    |
| Anyone else: jobs and scripts, legacy service-account tokens (the .NET API, Odoo), partners using Basic auth | Core's own client-credentials token, with no staff member in it                                       | core's service client  | `SERVICE_AUTH__SERVICE_CLIENTS` |

A failed exchange never falls back to core's own token: that would turn a staff
call into a service call, which a route may treat more permissively. The exchange
only happens while `AUTH__KEYCLOAK__SERVICE_TOKENS__AUDIENCE` is set.

When Keycloak gives no token, core sends the call without one rather than
failing in core. A service in `log` mode lets it through; one in `enforce`
refuses it, and core turns that into a 502. Token requests time out after 3 s,
and after Keycloak doesn't answer at all core stops asking for 10 s, so calls
don't each wait for the timeout.

## Core: attaching the token

Every adapter gets its HTTP client from [`service-auth.ts`](./service-auth.ts).
Core calls services in three ways, and each has its own entry point:

| Client style                          | Use                                                       | Example                         |
| ------------------------------------- | --------------------------------------------------------- | ------------------------------- |
| openapi-fetch                         | `serviceClient<paths>('<service>', { baseUrl })`          | keys, work-order, property-base |
| The shared axios instance             | `import { serviceAxios as axios } from '../service-auth'` | leasing, economy                |
| An axios instance the adapter creates | `withServiceAuth(loggedAxios.create({ … }))`              | contacts                        |

**A new adapter must use one of these.** A plain `createClient` or
`axios.create` sends no token, and the service refuses every call once it runs
in `enforce`.

What the module does on each call:

- **Only service URLs get a token.** It matches the URL against the ten
  configured service base URLs (same origin, on a path boundary). Core uses the
  same axios instance for Keycloak, Microsoft Graph and the APIM documents API,
  which must never see the token.
- **No token on the open paths** (axios clients). `/health`, `/swagger`,
  `/swagger.json` and `/openapi.json` need none (see `isServiceAuthExemptPath`).
  Skipping them keeps core's health checks from waiting on Keycloak. The
  openapi-fetch clients never call these paths.
- **On axios clients, an `Authorization` header the call already sets is
  kept.** An openapi-fetch client from `serviceClient` is bound to one service,
  so it attaches the token to every call and overwrites such a header.
- **A refusal becomes a 502.** A 401 that carries
  `x-onecore-service-auth: rejected` means the service refused core's token: a
  fault between core and the service, not the caller's. Core logs it, drops the
  cached token so the next call fetches a new one (unless the token is under
  10 s old: a fresh one would be refused the same way), and answers 502, because a
  frontend reads 401 as "logged out". On axios clients the 502 then settles like
  any other 502: it rejects unless the request's own `validateStatus` accepts 502. A 401 without that header is the route's own answer and is left alone.

In core, `axios` and `loggedAxios` are the same object, so the interceptor sits
on the process-wide axios. Code that still imports plain `axios` also gets a
token when it calls a service URL. That is why the URL match is strict.

Jobs and scripts call the same adapters, so they send core's own token without
extra code.

**A new service** must also be added to `ServiceName` and `SERVICE_BASE_URLS`
in `service-auth.ts`. Otherwise core's axios calls to it carry no token.

## Services: checking the token

Each service mounts the check in its `app.ts` from its own config:

```ts
app.use(loggerMiddlewares.pre)
app.use(loggerMiddlewares.post)
// public routes (swagger) here, if the service mounts them as a router
app.use(serviceAuthFromConfig(config.serviceAuth))
app.use(bodyParser())
app.use(api.routes())
```

The order matters:

- **After the logger middlewares**, so the check's log lines carry the request's
  correlation id.
- **After routes that must stay public** (keys and property mount their swagger
  router before it).
- **Before the body parser**, so a call without a valid token is refused before
  its body is read. Some services accept bodies of up to 50 MB, and multipart
  uploads are written to disk.

The check verifies the signature against Keycloak's signing keys, the issuer,
the audience, and that `azp` is in one of the two client lists. A staff token
must also have the services as its only audience. A login token that asked for
the services scope itself also carries `account`, and must not be usable here
without going through core's exchange.

| Mode            | What happens                                                                                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `off` (default) | Nothing. Every call goes through.                                                                                                                                                |
| `log`           | Checks every call outside the open paths and logs `service-auth: request would be rejected` with a reason, but lets every call through.                                          |
| `enforce`       | Answers 401 with `x-onecore-service-auth: rejected` and a `reason`: `missing-token`, `expired`, `invalid-claims`, `invalid-token`, `unknown-client` or `audience-not-exclusive`. |

When the signing keys can't be fetched (Keycloak down), `enforce` answers 503
`auth-keys-unavailable` and `log` lets the call through. This 503 carries no
rejection header, so core passes it on as the service's 503, not as a 502. Keys already fetched
keep working while Keycloak is down; a token naming an unknown key id triggers a
refetch, which covers key rotation.

**A service refuses to start** in `log` or `enforce` when the issuer, audience
or key set URL is empty (the token library would silently skip that check), or
when neither client list names a client (every token would be refused).

A route can require a staff role with `requireCallerRole(role)`. A call with
only core's own token is refused unless the route passes `{ allowService: true }`.
Only keys uses this so far. Outcomes:

- `enforce`: 403 `insufficient-role` when the role is missing.
- `log`: logs `service-auth: role check would fail` and lets the call through.
- `off`: lets every call through.
- 500 `service-auth-not-wired` when the route is mounted before `serviceAuth`
  (in every mode, `off` included) or, in `enforce`, sits on an open path. A
  wiring mistake fails closed.

## Configuration

Core (all off while `AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_ID` is empty):

| Variable                                                        | What                                                                                                                |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_ID` / `__CLIENT_SECRET` | Core's own client-credentials client, kept apart from the login client                                              |
| `AUTH__KEYCLOAK__SERVICE_TOKENS__AUDIENCE`                      | The services' shared audience client. Set: staff tokens are exchanged. Empty: core's own token for every call       |
| `AUTH__KEYCLOAK__SERVICE_TOKENS__SCOPE`                         | Required for the exchange: the client scope (of Keycloak type Optional) on the login client that adds that audience |

Each service (property reads them in `src/config/service-auth.ts`, the others
through their `serviceAuth` config block):

| Variable                        | What                                                                         |
| ------------------------------- | ---------------------------------------------------------------------------- |
| `SERVICE_AUTH__MODE`            | `off`, `log` or `enforce`. Empty means `off`; anything else fails at startup |
| `SERVICE_AUTH__ISSUER`          | Expected `iss`, the realm URL                                                |
| `SERVICE_AUTH__JWKS_URL`        | The realm's signing-key URL                                                  |
| `SERVICE_AUTH__AUDIENCE`        | Expected `aud`, the services' shared audience client                         |
| `SERVICE_AUTH__USER_CLIENTS`    | Comma-separated `azp` of exchanged staff tokens                              |
| `SERVICE_AUTH__SERVICE_CLIENTS` | Comma-separated `azp` of core's own tokens                                   |

### CronJobs

A CronJob that runs one of core's scripts (`core/src/scripts`) calls the
services through the same adapters, so it sends a token too. A job never has a
staff login, so it always sends core's own token. For that the job needs four
variables, with the same values as core's Deployment:

| Variable                                        | Why                                |
| ----------------------------------------------- | ---------------------------------- |
| `AUTH__KEYCLOAK__URL`                           | Keycloak's base URL                |
| `AUTH__KEYCLOAK__REALM`                         | The realm that issues core's token |
| `AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_ID`     | Core's own client                  |
| `AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_SECRET` | Its secret                         |

It also needs the URL of every service it calls, under the names in
`core/src/common/config.ts` (for example `CONTACTS_SERVICE__URL`, and
`TENANTS_LEASES_SERVICE__URL` for leasing). A missing URL makes core fall
back to its local default, and the call fails with `ECONNREFUSED`.
`AUDIENCE` and `SCOPE` are not needed: they are only used to exchange a staff
token.

A job that loads core's whole config with `envFrom` gets all of these. A job
that names each variable has to name these too. Without the client ID, core
sends the job's calls without a token and logs nothing about it, and a service
in `enforce` refuses them. Core only logs
`service-token: sending the call without a token` when the client ID is set
but the token request fails (a wrong URL, realm or secret, or Keycloak down).

Give the variables to every core CronJob before any service it calls is set to
`enforce`, also those that are suspended. Mark the references `optional: true`,
so a job still starts in an environment where service tokens are not set up.

Jobs that run a service's own script (for example economy's or leasing's) call
only external systems and their own database, so they need nothing.

## Keycloak setup

Done by hand in the Keycloak admin console, once per environment, in realm
`onecore`. Every step only adds something: logins keep working, and nothing
uses the new objects until core and the services are configured. The settings
below are what the dev realm (Keycloak 26.3) holds after the setup, read from
realm exports; the console's labels can differ slightly between versions.

**Before you start:** standard token exchange needs **Keycloak 26.2 or later**.
Check the version in the admin console (Server info) or the image tag in the
ops repo. On an older Keycloak, step 4 isn't there: upgrade first. Running core
without `AUDIENCE`/`SCOPE` instead makes every call, staff calls included, use
core's own token. The services then can't see which staff member is behind a
call, and routes that require a staff role (`requireCallerRole` without
`allowService`, such as deleting keys in keys) refuse every call once the
services are in `enforce`.

What you end up with:

| Object                 | Kind         | Purpose                                                                        |
| ---------------------- | ------------ | ------------------------------------------------------------------------------ |
| `onecore-services`     | Client       | The services' shared audience. Nothing logs in with it                         |
| `onecore-services-aud` | Client scope | Adds `onecore-services` to a token's `aud`                                     |
| `onecore-core`         | Client       | Core's own client-credentials token, for calls without a staff login           |
| `onecore`              | Client       | Existing staff login client: gets token exchange and the scope as **Optional** |

Create them in this order: the mapper in step 2 picks `onecore-services` from a
list, and steps 3 and 4 pick the scope from a list.

### 1. Client `onecore-services`

_Clients → Create client._

- **General settings:** Client type `OpenID Connect`, Client ID
  `onecore-services`, Description "Audience for tokens core sends to the
  services. No login."
- **Capability config:** Client authentication **On**. Authorization off. Turn
  **off** every flow: Standard flow, Direct access grants, Implicit flow,
  Service accounts roles, Standard Token Exchange, OAuth 2.0 Device
  Authorization Grant, OIDC CIBA Grant.
- **Login settings:** leave every field empty. The console may fill Valid
  redirect URIs and Web origins with `/*`: clear them, no flow uses them.
- Save. Don't add roles or a service account.

### 2. Client scope `onecore-services-aud`

_Client scopes → Create client scope._

- Name `onecore-services-aud`, Description "Puts onecore-services in the
  token's audience", Type **`None`**, Protocol `OpenID Connect`, Display on
  consent screen off, Include in token scope on. Save.
- _Mappers → Configure a new mapper → Audience:_
  - Name `services-audience`
  - Included Client Audience `onecore-services`, Included Custom Audience empty
  - Add to ID token **off**, Add to access token **on**, Add to lightweight
    access token off, Add to token introspection **on**
  - Save.

Type must be `None`. `Default` or `Optional` would add the scope to every
client created in the realm afterwards, and as Default its audience would be in
their tokens.

### 3. Client `onecore-core`

_Clients → Create client._

- **General settings:** Client ID `onecore-core`, Description "Core's own
  token for calls to the services".
- **Capability config:** Client authentication **On**, Service accounts roles
  **On**, every other flow **off** (Standard flow, Direct access grants,
  Implicit flow, Standard Token Exchange, Device, CIBA).
- **Login settings:** leave empty and clear any `/*`, as in step 1. Save.
- _Client scopes tab → Add client scope →_ `onecore-services-aud` → Add as
  **Default**. Default, because core asks for this token without naming a
  scope.
- _Service accounts roles tab:_ leave as created. The service account
  (`service-account-onecore-core`) gets the realm's default roles
  (`default-roles-onecore`). It needs no other roles: the services don't check
  a service caller's roles, only whether a route accepts service callers at
  all (`allowService`).
- _Credentials tab:_ copy the Client Secret into core's
  `AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_SECRET`. In the ops repos it goes in
  core's sealed secret for that environment, never in plain text.

### 4. Client `onecore` (staff login)

_Clients → `onecore`._

- _Settings → Capability config:_ turn on **Standard Token Exchange**. Save.
  Leave the other settings as they are.
- _Client scopes tab → Add client scope →_ `onecore-services-aud` → Add as
  **Optional**.

It must be **Optional**. Core asks for it by name when it exchanges a staff
token, and only the exchanged token gets `onecore-services` as its only
audience. As Default it would be in every staff login token, and those would
pass the services' audience check without going through core.

The services also require a staff token's audience to be `onecore-services`
and nothing else (`audience-not-exclusive` otherwise). That is what makes a
login token that asks for the scope itself useless at the services: in dev it
also carries `account` and other client audiences, which come from the realm's
default roles. In a new realm, check that a login token gets at least one
audience besides `onecore-services`.

If staff log in to core through another client too, that client needs step 4 as
well, and its client ID added to the services' `SERVICE_AUTH__USER_CLIENTS`.
In both ops repos, core, keys-portal and property-tree use `onecore`.

### Values for this realm

| Where    | Variable                                        | Value                                                                  |
| -------- | ----------------------------------------------- | ---------------------------------------------------------------------- |
| core     | `AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_ID`     | `onecore-core`                                                         |
| core     | `AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_SECRET` | From step 3, in the sealed secret                                      |
| core     | `AUTH__KEYCLOAK__SERVICE_TOKENS__AUDIENCE`      | `onecore-services`                                                     |
| core     | `AUTH__KEYCLOAK__SERVICE_TOKENS__SCOPE`         | `onecore-services-aud`                                                 |
| services | `SERVICE_AUTH__ISSUER`                          | `https://<keycloak host>/realms/onecore`                               |
| services | `SERVICE_AUTH__JWKS_URL`                        | `https://<keycloak host>/realms/onecore/protocol/openid-connect/certs` |
| services | `SERVICE_AUTH__AUDIENCE`                        | `onecore-services`                                                     |
| services | `SERVICE_AUTH__USER_CLIENTS`                    | `onecore`                                                              |
| services | `SERVICE_AUTH__SERVICE_CLIENTS`                 | `onecore-core`                                                         |

`ISSUER` must match the `iss` in the tokens exactly: Keycloak's public host,
the one staff log in through (for example `https://auth.<cluster domain>`),
not an in-cluster service name. `clusters/dev/environments/epic-dev-130/apps.yaml`
in the dev ops repo has a working example.

### Check it

Core's own token, from a shell (the secret is read without echoing it):

```sh
KC=https://<keycloak host>
read -rs SECRET   # paste onecore-core's client secret
curl -s "$KC/realms/onecore/protocol/openid-connect/token" \
  -d grant_type=client_credentials -d client_id=onecore-core \
  --data-urlencode "client_secret=$SECRET" \
  | jq -r .access_token \
  | jq -R 'split(".")[1] | gsub("-";"+") | gsub("_";"/") | @base64d | fromjson | {aud, azp}'
unset SECRET
```

`aud` must include `onecore-services` and `azp` must be `onecore-core`. Other
audiences next to it (`account`, client roles from the realm's default roles)
are fine for core's own token.

The exchange can only be checked with a staff login. Once core is configured,
log in to a staff portal and open a page that calls a service. Core logs
`service-token: fetched token` with `kind: exchange`, and the service logs
`service-auth: caller` with `serviceCaller.kind: user`. Keycloak's refusals
show up in core's `service-token: token request to Keycloak failed`. Two seen
while testing:

| Keycloak says                              | Likely missing                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `Standard token exchange is not enabled …` | Step 4: Standard Token Exchange on `onecore`                                                |
| `Requested audience not available`         | The scope isn't available to the exchange: step 4's Optional scope, or core's `SCOPE` unset |

## Turning it on

Per environment:

1. Set up Keycloak ([Keycloak setup](#keycloak-setup)) and configure core's
   service tokens.
2. Give every core CronJob the variables above.
3. Set the services to `log`. Every call still goes through.
4. Watch the services' logs for `service-auth: request would be rejected`. Judge
   from these lines, not from the UI: in `enforce`, core turns a refusal into a
   502, which a frontend may show as a generic error or as missing data, so the
   UI rarely tells you which service refused.
5. When no call would be rejected, set `enforce`.

Environments, in this order. Move on only when the previous one passes:

1. **An epic environment** in the dev cluster, with every service in `enforce`.
2. **Stage**, the test cluster.
3. **Production.**

In each, once the services are in `enforce`, check:

- **Without a token**, each service answers 401 from inside the cluster, and
  `/health` stays open.
- **Every core GET route** answers once with no `request rejected` line in any
  service's log and no 502 from core.
- **Staff click through** the staff portals. The services log
  `service-auth: caller` with `serviceCaller.kind: user`.
- **One core CronJob runs**, and the services it calls log
  `serviceCaller.kind: service` and `serviceCaller.client: onecore-core`.
  Without running a job that writes, use `script:service-token-smoke`
  ([`../scripts/service-token-smoke.ts`](../scripts/service-token-smoke.ts)),
  as a suspended CronJob that loads core's config and secrets, started once by
  hand. It calls `/service-token-smoke`, which no service has, on every
  service: once without a token, which must be refused (401 with the rejection
  header; a service in `log` or `off` answers 404 and fails the check), and
  once with core's token through each of core's two transports, which must
  answer 404. A service checks the token before routing, so that 404 means it
  accepted the token. It exits 1 on anything else. Check the services' logs as
  well: each logs `service-auth: caller` with
  `serviceCaller.client: onecore-core` for that path.

## Troubleshooting

| Log line                                                              | Where               | Meaning                                                                                    |
| --------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------ |
| `service-auth: request rejected` / `would be rejected`                | service             | The token was missing or refused; `reason` says why                                        |
| `service-auth: signing keys unavailable`                              | service             | The service can't reach Keycloak's key set URL                                             |
| `service-token: service rejected the service token`                   | core                | A service refused core's token; core answered 502                                          |
| `service-token: service rejected a call sent without a service token` | core                | Core had no token to send: service tokens aren't configured in core, or Keycloak gave none |
| `service-token: sending the call without a token`                     | core                | Keycloak gave no token (down, or refused core's client)                                    |
| `service-token: token request to Keycloak failed`                     | core                | The token request failed; `status` and `error` say why                                     |
| `service auth … is not set` / `has no user or service clients`        | service, at startup | The check is on but its config is incomplete                                               |

## Tests

- `libs/utilities/test/service-auth/`: the check, the modes, the startup guard.
- `core/src/adapters/tests/service-auth.test.ts`: URL matching, open paths,
  refusals becoming 502.
- `core/src/adapters/tests/service-auth-wiring.test.ts`: one row per service
  and client style, checking that each sends the token. keys has no row yet.
  Add one when you add an adapter or a client style.
- `core/src/scripts/tests/service-tokens.test.ts`: jobs send core's own token.
- `services/*/src/tests/service-auth.test.ts` (contacts: `test/`): each service
  in `enforce` refuses a call without a token, before parsing its body, and
  keeps its docs path open where it has one (economy has none).
