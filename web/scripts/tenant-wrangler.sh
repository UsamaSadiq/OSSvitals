#!/usr/bin/env bash
#
# Write a wrangler config for one tenant's own Worker, from web/wrangler.json: same assets, its own name and host.
#
#   web/scripts/tenant-wrangler.sh <worker-name> <host> > wrangler.<org>.json
set -euo pipefail

jq --arg name "$1" --arg host "$2" '.name = $name | .routes = [{ pattern: $host, custom_domain: true }]' \
  "$(dirname "$0")/../wrangler.json"
