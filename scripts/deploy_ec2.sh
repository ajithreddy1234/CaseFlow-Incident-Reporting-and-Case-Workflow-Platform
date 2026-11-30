#!/usr/bin/env bash
set -euo pipefail
umask 077

api_image=${1:?Pass the API image digest}
web_image=${2:?Pass the web image digest}
cd /opt/caseflow
# This file is provisioned by the server operator and must be writable only by root.
source ./aws.env
exec 9>deploy.lock
flock -n 9 || { echo "A CaseFlow deployment is already running." >&2; exit 1; }

validate_image() {
  local repository=$1 image=$2 digest
  local prefix="$ECR_REGISTRY/$repository@sha256:"
  digest=${image#"$prefix"}
  [[ $image == "$prefix"* && $digest =~ ^[a-f0-9]{64}$ ]]
}
validate_image "$ECR_API_REPOSITORY" "$api_image"
validate_image "$ECR_WEB_REPOSITORY" "$web_image"

candidate=$(mktemp .candidate.XXXXXX)
docker_config=$(mktemp -d .docker-auth.XXXXXX)
backup_tmp=
trap 'rm -f -- "$candidate" "${backup_tmp:-}"; rm -rf -- "$docker_config"' EXIT
export DOCKER_CONFIG="$PWD/${docker_config#./}"
# Keep the image selection independent of the caller's environment.
unset API_IMAGE WEB_IMAGE
printf 'API_IMAGE=%s\nWEB_IMAGE=%s\n' "$api_image" "$web_image" > "$candidate"

compose_files=(-f compose.ec2.yaml)
app_services=(api web)
if [[ -f compose.private.yaml ]]; then
  compose_files+=(-f compose.private.yaml)
  app_services+=(tls)
fi

compose() {
  local release_file=$1
  shift
  docker compose --env-file server.env --env-file "$release_file" "${compose_files[@]}" "$@"
}

aws ecr get-login-password --region "$AWS_REGION" |
  docker login --username AWS --password-stdin "$ECR_REGISTRY" >/dev/null
compose "$candidate" pull "${app_services[@]}"
# Existing DB/cache containers are reused. Update their images during planned maintenance.
compose "$candidate" up -d --no-recreate --wait --wait-timeout 75 db cache
compose "$candidate" run --rm --no-deps api python manage.py check --deploy --fail-level WARNING

mkdir -p backups
backup_tmp=$(mktemp backups/.candidate.XXXXXX)
compose "$candidate" exec -T db pg_dump -U caseflow -d caseflow -Fc > "$backup_tmp"
mv -- "$backup_tmp" "backups/before-$(date -u +%Y%m%dT%H%M%SZ)-${candidate##*.}.dump"
backup_tmp=

compose "$candidate" run --rm --no-deps api python manage.py migrate --noinput
verify_release() {
  compose "$candidate" exec -T web wget -q -O /dev/null http://127.0.0.1:8080/api/health/ || return
  if [[ -f compose.private.yaml ]]; then
    curl --fail --silent --show-error --cacert tls/server.crt https://localhost:18443/api/health/
  fi
}
# Recreate web with API so nginx resolves the current API container address.
if compose "$candidate" up -d --no-deps --force-recreate --wait --wait-timeout 100 "${app_services[@]}" &&
   verify_release; then
  if [[ -f release.env ]]; then
    cp release.env previous-release.env
  fi
  mv -- "$candidate" release.env
  echo "CaseFlow is healthy on the new release."
else
  if [[ -f release.env ]]; then
    echo "New release failed; restoring previous application images." >&2
    compose release.env up -d --no-deps --force-recreate --wait --wait-timeout 100 "${app_services[@]}" ||
      echo "Previous image recovery failed; inspect the server logs." >&2
  else
    echo "First release failed; stopping only the CaseFlow application containers." >&2
    compose "$candidate" stop "${app_services[@]}"
  fi
  exit 1
fi
