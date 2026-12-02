#!/usr/bin/env bash

# Publishes the Swift SDK directory to its mirror repository, which is what Swift
# Package Manager and CocoaPods fetch from. Each release is one commit on the
# mirror's main whose tree is exactly that directory, tagged with the bare version
# (SPM only resolves plain semver tags).
#
# Re-running for a version the mirror already has succeeds if the tagged tree
# matches and fails if it doesn't, so a release that got partway can be retried
# but a published tag is never moved. A dry run for such a version only warns,
# and still checks that main can be pushed.

set -euo pipefail

: "${WORKSPACE_PATH:?}" "${VERSION:?}" "${MIRROR_REPOSITORY:?}" "${GH_TOKEN:?}"
dry_run=${DRY_RUN:-false}

# actions/checkout leaves an Authorization header for github.com holding this
# repository's GITHUB_TOKEN, which cannot write to the mirror. Clear it and let gh
# supply GH_TOKEN instead.
mirror_git() {
  git -c http.https://github.com/.extraheader= \
      -c credential.helper= \
      -c 'credential.helper=!gh auth git-credential' \
      "$@"
}

url="https://github.com/${MIRROR_REPOSITORY}.git"
source_sha=$(git rev-parse HEAD)
tree=$(git rev-parse "HEAD:${WORKSPACE_PATH}")

push_tag=true
existing_tag=$(mirror_git ls-remote --tags "$url" "refs/tags/${VERSION}" | head -1 | cut -f1)
if [ -n "$existing_tag" ]; then
  mirror_git fetch --quiet --no-tags --depth=1 "$url" "refs/tags/${VERSION}"
  if [ "$(git rev-parse 'FETCH_HEAD^{tree}')" = "$tree" ]; then
    echo "::notice title=Already mirrored::${MIRROR_REPOSITORY} already has ${VERSION} with these contents."
    exit 0
  fi
  if [ "$dry_run" != "true" ]; then
    echo "::error title=Mirror tag mismatch::${MIRROR_REPOSITORY} already has ${VERSION}, with contents that differ from ${WORKSPACE_PATH} at ${source_sha}."
    exit 1
  fi
  echo "::warning title=Mirror tag mismatch::${MIRROR_REPOSITORY} already has ${VERSION}, with contents that differ from ${WORKSPACE_PATH} at ${source_sha}. A release of this version would fail; checking main only."
  push_tag=false
fi

mirror_git fetch --quiet --no-tags --depth=1 "$url" main
parent=$(git rev-parse FETCH_HEAD)

# Pushing changes under .github/workflows needs a token with the workflow scope,
# and workflows on the mirror would run against code that is developed elsewhere.
for rev in "$parent" "$tree"; do
  if [ -n "$(git ls-tree -d "$rev" .github/workflows)" ]; then
    echo "::error title=Workflows on the mirror::${rev} contains .github/workflows; the mirror must not carry workflows."
    exit 1
  fi
done

if [ "$(git rev-parse "${parent}^{tree}")" = "$tree" ]; then
  commit=$parent
else
  read -r login id < <(gh api user --jq '"\(.login) \(.id)"')
  export GIT_AUTHOR_NAME="$login" GIT_COMMITTER_NAME="$login"
  export GIT_AUTHOR_EMAIL="${id}+${login}@users.noreply.github.com" GIT_COMMITTER_EMAIL="${id}+${login}@users.noreply.github.com"
  commit=$(git commit-tree "$tree" -p "$parent" \
    -m "chore: release ${VERSION}" \
    -m "Published from ${GITHUB_REPOSITORY}@${source_sha} (${WORKSPACE_PATH}).")
fi

push_args=(--atomic "$url" "${commit}:refs/heads/main")
if [ "$push_tag" = "true" ]; then
  push_args+=("${commit}:refs/tags/${VERSION}")
fi
if [ "$dry_run" = "true" ]; then
  mirror_git push --dry-run "${push_args[@]}"
  if [ "$push_tag" = "true" ]; then
    echo "Dry run: would publish ${commit} to ${MIRROR_REPOSITORY} as main and ${VERSION}."
  else
    echo "Dry run: would publish ${commit} to ${MIRROR_REPOSITORY} as main."
  fi
else
  mirror_git push "${push_args[@]}"
  echo "Published ${commit} to ${MIRROR_REPOSITORY} as main and ${VERSION}."
fi
