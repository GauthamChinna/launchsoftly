#!/usr/bin/env bash
#
# Publishes the Swift SDK (sdks/swift) to a dedicated repository as a tagged
# release, which is how SwiftPM consumers install it.
#
# SwiftPM resolves a package from the ROOT of its git repo, but this SDK lives
# in a subdirectory of the monorepo. This script uses `git subtree split` to
# extract sdks/swift into standalone history and pushes it (plus a version tag)
# to the dedicated repo.
#
# Prerequisites:
#   - A dedicated public GitHub repo, e.g. github.com/<you>/launchsoftly-swift
#   - Env var SWIFT_REPO set to its push URL (git@github.com:<you>/launchsoftly-swift.git)
#
# Usage:
#   SWIFT_REPO=git@github.com:you/launchsoftly-swift.git scripts/release-swift.sh 0.1.0
set -euo pipefail

VERSION="${1:?usage: release-swift.sh <version>   e.g. 0.1.0}"
: "${SWIFT_REPO:?set SWIFT_REPO to the dedicated repo push URL}"

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "error: working tree is dirty; commit or stash first." >&2
  exit 1
fi

echo "==> Splitting sdks/swift into standalone history…"
SPLIT_SHA="$(git subtree split --prefix=sdks/swift HEAD)"

echo "==> Pushing to $SWIFT_REPO (branch main)…"
git push "$SWIFT_REPO" "${SPLIT_SHA}:refs/heads/main" --force

echo "==> Tagging v$VERSION on the dedicated repo…"
# Create a lightweight tag on the split commit and push it.
git push "$SWIFT_REPO" "${SPLIT_SHA}:refs/tags/${VERSION}"

echo "Done. Consumers can now depend on:"
echo "  .package(url: \"${SWIFT_REPO%.git}.git\", from: \"${VERSION}\")"
