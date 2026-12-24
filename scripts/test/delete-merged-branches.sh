#!/bin/sh
# Checks scripts/delete-merged-branches.sh on a throwaway repo in /tmp.
#   sh scripts/test/delete-merged-branches.sh
set -eu
script=$(cd "$(dirname "$0")/.." && pwd)/delete-merged-branches.sh
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
git init -q --bare -b main "$dir/origin.git"
git clone -q "$dir/origin.git" "$dir/work" 2>/dev/null
cd "$dir/work"
git config core.hooksPath /dev/null
commit() { git commit -q --allow-empty -m "$1"; }
git checkout -q -b main
commit one
git branch v1
git branch claude/merged
git branch other/merged
git checkout -q -b prototype && commit own
git checkout -q -b claude/working main && commit own
git checkout -q -b claude/raced main
git checkout -q main && commit two
released=$(git rev-parse HEAD)
commit three
git branch claude/not-live-yet
git push -q origin --all

# claude/raced gets a commit between the check and the deletion: the hook,
# run just before the push is sent, plays the other thread.
git clone -q "$dir/origin.git" "$dir/other"
(cd "$dir/other" && git checkout -q claude/raced && commit late)
mkdir "$dir/hooks"
cat > "$dir/hooks/pre-push" <<HOOK
#!/bin/sh
if grep -q refs/heads/claude/raced; then
  git -C "$dir/other" push -q origin claude/raced
fi
HOOK
chmod +x "$dir/hooks/pre-push"
git config core.hooksPath "$dir/hooks"

sh "$script" "$released" 2>&1
left=$(git ls-remote --heads origin | sed 's,.*refs/heads/,,' | sort | tr '\n' ' ')
want='claude/not-live-yet claude/raced claude/working main other/merged prototype v1 '
[ "$left" = "$want" ] || { echo "FAIL: left: $left"; exit 1; }
[ "$(git ls-remote origin refs/heads/claude/raced | cut -f1)" = "$(git -C "$dir/other" rev-parse HEAD)" ] ||
  { echo 'FAIL: late commit lost'; exit 1; }
sh "$script" "$released" >/dev/null 2>&1 # a second run finds nothing to do
echo OK
