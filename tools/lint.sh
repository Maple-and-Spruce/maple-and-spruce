#!/usr/bin/env bash
#
# Lint the repo with Oxlint. Arguments go to Oxlint:
#
#   pnpm lint                  # everything
#   pnpm lint --quiet          # errors only
#   pnpm lint libs/react/ui    # some files
#
# Builds Nx's project graph first. Without a cached graph the
# @nx/enforce-module-boundaries rule skips every file and still passes, which is
# how it went unenforced in CI until Dec 2026.
set -euo pipefail
cd "$(dirname "$0")/.."

GRAPH=.nx/workspace-data/project-graph.json
if ! output=$(pnpm exec nx show projects 2>&1) || [ ! -s "$GRAPH" ]; then
  echo "$output" >&2
  echo "Could not build the Nx project graph, so import boundaries would go unchecked." >&2
  exit 1
fi

# Oxlint's default path is the current folder.
pnpm exec oxlint "$@"
