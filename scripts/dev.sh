#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -f .env ]]; then cp .env.example .env; fi
docker compose up --build -d --wait
docker compose exec -T api python manage.py seed_demo
port=$(sed -n 's/^WEB_PORT=//p' .env | tail -n 1)
printf 'CaseFlow is ready at http://localhost:%s\n' "${port:-8080}"
printf 'Demo accounts: admin@caseflow.local, responder@caseflow.local, reporter@caseflow.local\n'
printf 'The local demo password is CASEFLOW_DEMO_PASSWORD in .env.\n'
