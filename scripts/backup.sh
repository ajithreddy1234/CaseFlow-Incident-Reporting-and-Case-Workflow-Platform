#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p work/backups
backup="work/backups/caseflow-$(date -u +%Y%m%dT%H%M%SZ).dump"
umask 077
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup"
printf 'Database backup saved to %s\n' "$backup"
