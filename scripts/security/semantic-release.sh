#!/usr/bin/env bash
set -euo pipefail

# Preserve both diagnostics and the real exit status. Never signal publication
# after a failed release, even if an earlier plugin printed a success message.
status=0
OUTPUT=$(npx --no-install semantic-release 2>&1) || status=$?
printf '%s\n' "$OUTPUT"
if [ "$status" -ne 0 ]; then
  exit "$status"
fi
VERSION=$(printf '%s\n' "$OUTPUT" | sed -nE 's/.*Published release ([0-9]+\.[0-9]+\.[0-9]+)( .*)?$/\1/p' | tail -n 1)
if [ -n "$VERSION" ]; then
  printf 'new_release_published=true\nnew_release_version=%s\n' "$VERSION" >> "$GITHUB_OUTPUT"
else
  printf 'new_release_published=false\n' >> "$GITHUB_OUTPUT"
fi
