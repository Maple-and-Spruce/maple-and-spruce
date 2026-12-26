#!/usr/bin/env bash
#
# `vercel deploy` for the merge workflow, retried ONLY when the network dropped.
#
# Usage: VERCEL_TOKEN=... tools/vercel-deploy.sh [vercel deploy args...]
#
# The deploy sometimes uploads to 100% and then dies on the finalize call with
# `Error: fetch failed` (#50). Nothing is wrong with the build, and sending it
# again is safe: it is the same prebuilt output.
#
# Everything else fails on the first attempt with the CLI's own exit code. A
# retry needs both: at least one `Error:` line that names a network failure, and
# no `Error:` line that says anything else. So a rejected token, a bad config or
# a failed build is never retried, even if the log also mentions the network.
#
# A separate script rather than an inline `run:` block for the reason given in
# deploy-functions-batched.sh: Actions runs those with `bash -e`, which kills a
# retry loop at the first failure.

set -uo pipefail

if [ -z "${VERCEL_TOKEN:-}" ]; then
  echo "::error::vercel-deploy.sh: VERCEL_TOKEN is not set"
  exit 2
fi

MAX_ATTEMPTS="${VERCEL_DEPLOY_MAX_ATTEMPTS:-3}"
BACKOFF="${VERCEL_DEPLOY_RETRY_BACKOFF:-20}"
# Overridable so the spec can substitute a stub.
VERCEL_CMD="${VERCEL_DEPLOY_CMD:-vercel}"

NETWORK_ERROR='fetch failed|network (error|timeout)|socket hang up|(connect|headers|body) timeout|ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EPIPE|ENETUNREACH|EHOSTUNREACH|ENOTFOUND|EAI_AGAIN|UND_ERR_'

log="$(mktemp)"
trap 'rm -f "$log"' EXIT

is_network_failure() {
  local errors
  # Drop colour codes so `Error:` is at the start of its line.
  errors="$(sed $'s/\x1b\\[[0-9;]*m//g' "$log" | grep -E '^[[:space:]]*Error:')" || return 1
  ! grep -qivE "$NETWORK_ERROR" <<<"$errors"
}

for ((attempt = 1; ; attempt++)); do
  "$VERCEL_CMD" deploy "$@" --token="$VERCEL_TOKEN" 2>&1 | tee "$log"
  status=${PIPESTATUS[0]}

  [ "$status" -eq 0 ] && exit 0

  if ! is_network_failure; then
    echo "::error::vercel deploy failed (exit $status). Not a network error, so not retried."
    exit "$status"
  fi
  if [ "$attempt" -ge "$MAX_ATTEMPTS" ]; then
    echo "::error::vercel deploy hit a network error on all $MAX_ATTEMPTS attempts"
    exit "$status"
  fi

  wait_for=$((BACKOFF * attempt))
  echo "::warning::vercel deploy hit a network error (attempt $attempt/$MAX_ATTEMPTS); retrying in ${wait_for}s"
  sleep "$wait_for"
done
