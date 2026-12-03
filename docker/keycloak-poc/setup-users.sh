#!/usr/bin/env bash
# Sets the POC test users' passwords. Pass the password in POC_PASSWORD;
# it is never written to a file in the repo.
set -euo pipefail
: "${POC_PASSWORD:?set POC_PASSWORD}"

REALM=dev130-poc
COMPOSE="docker compose -f $(dirname "$0")/docker-compose.yaml"
kc() { $COMPOSE exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@"; }

kc config credentials --server http://localhost:8180 --realm master \
  --user admin --password admin >/dev/null
for user in poc-admin poc-reader; do
  kc set-password -r $REALM --username "$user" --new-password "$POC_PASSWORD"
done
echo "passwords set"
