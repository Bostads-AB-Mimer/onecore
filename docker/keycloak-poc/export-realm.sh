#!/usr/bin/env bash
# Exports the dev130-poc realm from the POC Keycloak to import/, which later
# starts are seeded from. Run after setup-realm.sh.
# Credentials, key material and generated secrets are dropped (see below), so
# nothing secret ends up in the repo. Pass a path to write somewhere else.
#
# The dev H2 database can't be opened by a second process while the server
# runs, so Keycloak is stopped, the export runs in a one-off container on the
# same data volume, and Keycloak is started again.
set -euo pipefail

REALM=dev130-poc
DIR="$(cd "$(dirname "$0")" && pwd)"
OUT=${1:-$DIR/import/$REALM-realm.json}
COMPOSE="docker compose -f $DIR/docker-compose.yaml"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"; $COMPOSE start keycloak >/dev/null' EXIT
# The container's keycloak user must be able to write the export.
chmod 777 "$WORK"

$COMPOSE stop keycloak >/dev/null
$COMPOSE run --rm --no-deps -v "$WORK:/export" keycloak \
  export --realm "$REALM" --users same_file --file /export/realm.json \
  >"$WORK/export.log" 2>&1 || {
  tail -20 "$WORK/export.log" >&2
  exit 1
}
# Keep the repo free of anything secret: user credentials, the realm's key
# material (Keycloak generates new keys on import) and generated client
# secrets. Only the local placeholders setup-realm.sh sets are kept.
jq '
  del(.users[]?.credentials)
  | .components["org.keycloak.keys.KeyProvider"][]?.config
      |= del(.privateKey, .certificate, .secret, .kid)
  | .clients[] |= (
      if (.secret // "") | startswith("local-") then . else del(.secret) end
    )
' "$WORK/realm.json" >"$OUT"
echo "exported $REALM to $OUT; Keycloak is starting again"
