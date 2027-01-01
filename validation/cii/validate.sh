#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
workspace=$(mktemp -d "${TMPDIR:-/tmp}/factufacile-cii.XXXXXX")
trap 'rm -rf "$workspace"' EXIT

cp "$root/validation/cii/buildconfig-cii.xml" "$workspace/"
cp -R "$root/validation/cii/schema" "$root/validation/cii/schematron" "$workspace/"
(
  cd "$root/validation/cii"
  sha256sum -c SHA256SUMS
)
node --import tsx "$root/validation/cii/generate.ts" "$workspace/fixtures"

image='phelger/vefa-validator:2.4.5@sha256:a64225e54a3958eb084127dc76c9fd021cdb0ef26f05b29d3530bc4c2200074f'
if [[ -n "${VEFA_VALIDATOR_BIN:-}" ]]; then
  validator=("$VEFA_VALIDATOR_BIN")
  target="$workspace"
else
  if ! command -v docker >/dev/null 2>&1; then
    echo 'Docker est requis, ou renseigner VEFA_VALIDATOR_BIN avec un CLI VEFA compatible.' >&2
    exit 1
  fi
  validator=(docker run --rm -i --network none -v "$workspace:/src" "$image")
  target=/src
fi

"${validator[@]}" build -x -t -p cii "$target"
