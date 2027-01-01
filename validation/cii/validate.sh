#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
workspace=$(mktemp -d "${TMPDIR:-/tmp}/factufacile-cii.XXXXXX")
image='phelger/vefa-validator:2.4.5@sha256:a64225e54a3958eb084127dc76c9fd021cdb0ef26f05b29d3530bc4c2200074f'
docker_cleanup=false
cleanup() {
  local status=$?
  local cleanup_status=0
  trap - EXIT
  if [[ "$docker_cleanup" == true ]]; then
    docker run --rm --network none -v "$workspace:/src" --entrypoint /bin/rm "$image" -rf /src/target-cii >/dev/null 2>&1 || true
  fi
  rm -rf "$workspace" 2>/dev/null || cleanup_status=$?
  if [[ "$status" -eq 0 ]]; then
    status=$cleanup_status
  fi
  exit "$status"
}
trap cleanup EXIT

cp "$root/validation/cii/buildconfig-cii.xml" "$workspace/"
cp -R "$root/validation/cii/schema" "$root/validation/cii/schematron" "$workspace/"
(
  cd "$root/validation/cii"
  sha256sum -c SHA256SUMS
)
node --import tsx "$root/validation/cii/generate.ts" "$workspace/fixtures"

if [[ -n "${VEFA_VALIDATOR_BIN:-}" ]]; then
  validator=("$VEFA_VALIDATOR_BIN")
  target="$workspace"
else
  if ! command -v docker >/dev/null 2>&1; then
    echo 'Docker est requis, ou renseigner VEFA_VALIDATOR_BIN avec un CLI VEFA compatible.' >&2
    exit 1
  fi
  docker_cleanup=true
  classpath='.:conf:extension/*:lib/logback-classic-1.6.7.jar:lib/logback-core-1.6.7.jar:lib/*'
  validator=(docker run --rm -i --network none --workdir /vefa-validator -v "$workspace:/src" --entrypoint /opt/java/openjdk/bin/java "$image" -classpath "$classpath" no.difi.vefa.validator.dist.Cli)
  target=/src
fi

"${validator[@]}" build -x -t -p cii "$target"
