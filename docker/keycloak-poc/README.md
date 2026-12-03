# Keycloak for the service-token proof of concept

A throwaway Keycloak (same version as the dev cluster, 26.3.3) with one realm,
`dev130-poc`, for trying service tokens: core exchanges a staff member's token
for one meant only for the services, and the services check it.

Not part of the regular local stack. Nothing here touches the shared Keycloak.

## Realm

| Object                                 | Mirrors                                       | Notes                                                                                                 |
| -------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| client `dev130-poc-login`              | `onecore`                                     | Staff log in through it; core exchanges their tokens as it ("Standard token exchange" on)             |
| client `dev130-poc-core`               | a separate client-credentials client for core | Its own token is meant for the services by default                                                    |
| client `dev130-poc-services`           | —                                             | Exists only to be the services' `aud`                                                                 |
| client scope `dev130-poc-services-aud` | —                                             | Audience mapper. Optional on the login client (requested in the exchange), default on the core client |
| realm roles `api-access`, `keys-admin` | the same names in `onecore`                   |                                                                                                       |
| users `poc-admin`, `poc-reader`        | —                                             | Passwords are set by `setup-users.sh`, never committed                                                |

## Run locally

```sh
docker compose -f docker/keycloak-poc/docker-compose.yaml up -d   # imports import/ on first start
POC_PASSWORD=... docker/keycloak-poc/setup-users.sh
```

Keycloak is on `http://localhost:8180`, admin `admin`/`admin`. Its data is
kept in a volume, so it survives `down`; `down -v` starts from `import/` again. The client
secrets in `import/` are local placeholders (`local-login-secret`,
`local-core-secret`).

Then run core and keys with:

```sh
# core
AUTH__KEYCLOAK__URL=http://localhost:8180
AUTH__KEYCLOAK__REALM=dev130-poc
AUTH__KEYCLOAK__CLIENT_ID=dev130-poc-login
AUTH__KEYCLOAK__CLIENT_SECRET=local-login-secret
AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_ID=dev130-poc-core
AUTH__KEYCLOAK__SERVICE_TOKENS__CLIENT_SECRET=local-core-secret
AUTH__KEYCLOAK__SERVICE_TOKENS__AUDIENCE=dev130-poc-services
AUTH__KEYCLOAK__SERVICE_TOKENS__SCOPE=dev130-poc-services-aud
AUTH__KEYCLOAK__SERVICE_TOKENS__EXCHANGE_ENABLED=true

# keys
SERVICE_AUTH__MODE=enforce
SERVICE_AUTH__ISSUER=http://localhost:8180/realms/dev130-poc
SERVICE_AUTH__JWKS_URL=http://localhost:8180/realms/dev130-poc/protocol/openid-connect/certs
SERVICE_AUTH__AUDIENCE=dev130-poc-services
SERVICE_AUTH__USER_CLIENTS=dev130-poc-login
SERVICE_AUTH__SERVICE_CLIENTS=dev130-poc-core
```

`setup-realm.sh` builds the realm from scratch with `kcadm` against an empty
Keycloak; the file in `import/` is its export. To change the realm, edit
`setup-realm.sh`, delete the imported realm (admin console, or
`kcadm.sh delete realms/dev130-poc` in the container), run `setup-realm.sh`,
then `export-realm.sh`, which writes `import/` again without user
credentials.
The `epic-dev-130` file below is edited by hand and is not regenerated.

## epic-dev-130

`epic-dev-130/dev130-poc-realm.json` is the same realm for the dev Keycloak:
redirect URIs and web origins for the `epic-dev-130` hosts only, and no client
secrets, so Keycloak generates them on import. Import it as a new realm; never
into an existing one.
