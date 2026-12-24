#!/bin/sh
# Deletes the work branches (claude/...) whose every commit is already in the
# released version. Run by the Pages workflow once the site is published.
#
#   sh scripts/delete-merged-branches.sh <released commit>
#
# Only claude/... is ever looked at: main, v1 and prototype cannot be deleted
# from here. Nothing can be lost: a branch with a commit of its own stays, and
# the lease makes GitHub refuse the deletion if the branch got a new commit
# since it was checked. A thread still working on a deleted branch only has to
# push: that creates it again.
set -eu

released=$(git rev-parse --verify "$1^{commit}")
git fetch --quiet --prune origin '+refs/heads/claude/*:refs/remotes/origin/claude/*'

git for-each-ref --format='%(objectname) %(refname:lstrip=3)' refs/remotes/origin/claude/ |
while read -r tip branch; do
  if ! git merge-base --is-ancestor "$tip" "$released"; then
    echo "kept: $branch (has commits that are not released)"
  elif git push --quiet --force-with-lease="refs/heads/$branch:$tip" origin ":refs/heads/$branch"; then
    echo "deleted: $branch (was $tip)"
  else
    echo "::warning::$branch not deleted (moved meanwhile, or refused by GitHub)"
  fi
done
