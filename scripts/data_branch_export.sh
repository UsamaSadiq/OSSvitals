#!/usr/bin/env bash
#
# Extract every tenant's views/ and maintenance/ folders from the `data` branch.
#
#   scripts/data_branch_export.sh <out-dir>
#
# The web build bundles these folders and sync-data.yml mirrors them to R2, so
# both read the same set of files. Only public tenants listed in tenants.json are
# exported: a private, draft or unlisted folder that reached the branch by mistake
# stays out, since both destinations are public.
set -euo pipefail

out_dir="$1"
index="$(git rev-parse --show-toplevel)/dashboard/config/tenants.json"
public_orgs=" $(jq -r 'to_entries[] | select((.value.visibility // "public") == "public") | .key' "$index" | tr '\n' ' ') "
git fetch --depth 1 origin data
mkdir -p "$out_dir"
paths=()
for org in $(git ls-tree -d --name-only FETCH_HEAD); do
  if [[ "$public_orgs" != *" $org "* ]]; then
    echo "Skipping $org: not a public tenant in tenants.json" >&2
    continue
  fi
  for folder in views maintenance; do
    if git cat-file -e "FETCH_HEAD:$org/$folder" 2>/dev/null; then paths+=("$org/$folder"); fi
  done
done
if (( ${#paths[@]} == 0 )); then
  echo "No public tenant has views or maintenance on the data branch; refusing to export, since git archive with no paths exports everything" >&2
  exit 1
fi
git archive FETCH_HEAD "${paths[@]}" | tar -x -C "$out_dir"
