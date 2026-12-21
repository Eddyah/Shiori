#!/bin/sh
# Fails if an image or a video other than the app icons is in the repo.
# The repo is public: the user's photos and screenshots (manga, books...)
# must never be in any commit, on any branch, not even for a moment.
# With --staged, checks what is about to be committed (pre-commit hook);
# otherwise checks every tracked file (CI).
set -eu
if [ "${1:-}" = "--staged" ]; then
  files=$(git diff --cached --name-only --diff-filter=ACMR)
else
  files=$(git ls-files)
fi
bad=$(printf '%s\n' "$files" \
  | grep -iE '\.(png|jpe?g|webp|heic|heif|avif|gif|bmp|tiff?|mjpeg|y4m|mp4|mov|m4v|webm)$' \
  | grep -vE '^public/icon-[0-9]+\.png$' || true)
if [ -n "$bad" ]; then
  echo "Images must never be committed (public repo, the user's photos):" >&2
  printf '  %s\n' $bad >&2
  exit 1
fi
