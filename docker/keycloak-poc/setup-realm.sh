#!/usr/bin/env bash
# Builds the dev130-poc realm in the local POC Keycloak with kcadm.
# Run once against an empty Keycloak, then export with export-realm.sh.
# The exported file in import/ is what later starts are seeded from.
set -euo pipefail

REALM=dev130-poc
SVC=keycloak
COMPOSE="docker compose -f $(dirname "$0")/docker-compose.yaml"
kc() { $COMPOSE exec -T "$SVC" /opt/keycloak/bin/kcadm.sh "$@"; }

kc config credentials --server http://localhost:8180 --realm master \
  --user admin --password admin >/dev/null

kc create realms -s realm=$REALM -s enabled=true \
  -s accessTokenLifespan=300 >/dev/null

# Keycloak 24+ drops attributes not declared in the user profile. Allow
# unmanaged ones so employeeId can be set like in the real realm.
kc get users/profile -r $REALM \
  | jq '.unmanagedAttributePolicy = "ENABLED"' \
  | kc update users/profile -r $REALM -f - >/dev/null

# Realm roles with the same names as the real onecore realm.
kc create roles -r $REALM -s name=api-access >/dev/null
kc create roles -r $REALM -s name=keys-admin >/dev/null

# The services' audience. No flows; it only exists to be an `aud` value.
kc create clients -r $REALM -f - >/dev/null <<'JSON'
{
  "clientId": "dev130-poc-services",
  "publicClient": false,
  "bearerOnly": false,
  "standardFlowEnabled": false,
  "directAccessGrantsEnabled": false,
  "serviceAccountsEnabled": false,
  "implicitFlowEnabled": false
}
JSON

# Optional on the login client, default on the core client: requesting it in
# a token exchange is what adds the services audience to the new token.
SCOPE_ID=$(kc create client-scopes -r $REALM -i -f - <<'JSON'
{
  "name": "dev130-poc-services-aud",
  "protocol": "openid-connect",
  "attributes": {
    "include.in.token.scope": "true",
    "display.on.consent.screen": "false"
  }
}
JSON
)
kc create "client-scopes/$SCOPE_ID/protocol-mappers/models" -r $REALM -f - >/dev/null <<'JSON'
{
  "name": "services-audience",
  "protocol": "openid-connect",
  "protocolMapper": "oidc-audience-mapper",
  "config": {
    "included.client.audience": "dev130-poc-services",
    "access.token.claim": "true",
    "id.token.claim": "false",
    "introspection.token.claim": "true"
  }
}
JSON

# Mirrors the real `onecore` client: staff log in through it, and core
# exchanges their tokens as it.
LOGIN_ID=$(kc create clients -r $REALM -i -f - <<'JSON'
{
  "clientId": "dev130-poc-login",
  "publicClient": false,
  "secret": "local-login-secret",
  "standardFlowEnabled": true,
  "directAccessGrantsEnabled": false,
  "serviceAccountsEnabled": false,
  "fullScopeAllowed": true,
  "redirectUris": [
    "http://localhost:5010/*",
    "http://localhost:3000/*",
    "http://localhost:5173/*",
    "http://localhost:8181/*"
  ],
  "webOrigins": ["+"],
  "attributes": {
    "standard.token.exchange.enabled": "true"
  }
}
JSON
)
kc create "clients/$LOGIN_ID/protocol-mappers/models" -r $REALM -f - >/dev/null <<'JSON'
{
  "name": "employeeId",
  "protocol": "openid-connect",
  "protocolMapper": "oidc-usermodel-attribute-mapper",
  "config": {
    "user.attribute": "employeeId",
    "claim.name": "employeeId",
    "jsonType.label": "String",
    "access.token.claim": "true",
    "id.token.claim": "true",
    "userinfo.token.claim": "true"
  }
}
JSON
kc update "clients/$LOGIN_ID/optional-client-scopes/$SCOPE_ID" -r $REALM >/dev/null

# Option B's separate client-credentials identity for core (onecore-core).
CORE_ID=$(kc create clients -r $REALM -i -f - <<'JSON'
{
  "clientId": "dev130-poc-core",
  "publicClient": false,
  "secret": "local-core-secret",
  "standardFlowEnabled": false,
  "directAccessGrantsEnabled": false,
  "serviceAccountsEnabled": true
}
JSON
)
kc update "clients/$CORE_ID/default-client-scopes/$SCOPE_ID" -r $REALM >/dev/null

# Test users. Passwords are set by setup-users.sh, not here.
mkuser() {
  local name=$1 employee=$2
  kc create users -r $REALM -f - >/dev/null <<JSON
{
  "username": "$name",
  "enabled": true,
  "email": "$name@example.invalid",
  "emailVerified": true,
  "firstName": "POC",
  "lastName": "$name",
  "attributes": { "employeeId": ["$employee"] }
}
JSON
}
mkuser poc-admin POC001
mkuser poc-reader POC002
kc add-roles -r $REALM --uusername poc-admin --rolename api-access --rolename keys-admin
kc add-roles -r $REALM --uusername poc-reader --rolename api-access

echo "realm $REALM created"
