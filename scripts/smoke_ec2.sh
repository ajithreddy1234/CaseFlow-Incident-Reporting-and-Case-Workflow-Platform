#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

env_file=$(mktemp)
compose() {
  docker compose -p caseflow-ec2-smoke --env-file "$env_file" -f deploy/compose.ec2.yaml "$@"
}
cleanup() {
  if [[ -s $env_file ]]; then
    compose down --volumes >/dev/null
  fi
  rm -f -- "$env_file"
}
trap cleanup EXIT
export VITE_DEMO_MODE=false
cat > "$env_file" <<VARS
DJANGO_SECRET_KEY=$(openssl rand -hex 48)
POSTGRES_PASSWORD=$(openssl rand -hex 24)
CASEFLOW_HOST=127.0.0.1
CASEFLOW_ORIGIN=https://127.0.0.1:18080
CASEFLOW_PORT=18080
API_IMAGE=caseflow-api:local
WEB_IMAGE=caseflow-web:ec2-smoke
VARS

docker build -f backend/Dockerfile -t caseflow-api:local .
docker build --build-arg VITE_DEMO_MODE=false -f frontend/Dockerfile -t caseflow-web:ec2-smoke .
compose up -d --wait --wait-timeout 75 db cache
compose run --rm --no-deps api python manage.py check --deploy --fail-level WARNING
compose run --rm --no-deps api python manage.py migrate --noinput
compose up -d --no-deps --force-recreate --wait --wait-timeout 100 api web

url=http://127.0.0.1:18080
curl -fsS "$url/api/health/" | jq -e '.status == "ok"'
curl -fsS "$url/incidents" | grep -q '<div id="root">'
test "$(curl -sS -o /dev/null -w '%{http_code}' "$url/api/auth/csrf/")" = 301
curl -fsS -D - -o /dev/null -H 'X-Forwarded-Proto: https' "$url/api/auth/csrf/" |
  grep -Eiq '^set-cookie: .*csrftoken=.*; Secure'
