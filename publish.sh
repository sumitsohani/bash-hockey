#!/bin/bash
# Puts the game online for free with GitHub Pages: a PUBLIC repository plus a page anyone can open.
# Needs the GitHub CLI (brew install gh); signs you in the first time. Run it again to publish changes.
#   ./publish.sh [repository name, default bash-hockey]
set -euo pipefail
cd "$(dirname "$0")"
repo=${1:-bash-hockey}
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin" # where Homebrew puts gh; not every Terminal looks there
if ! command -v gh >/dev/null; then echo "The GitHub CLI isn't installed. Run: brew install gh"; exit 1; fi
if ! gh auth token -h github.com >/dev/null 2>&1; then
  echo "First, sign in to GitHub. It shows a code and opens your browser."
  gh auth login -h github.com -p https -w
fi
me=$(gh api user --jq .login)
if [ ! -e .git ]; then
  git init -q -b main
  # Start from the history kept on the bash-hockey branch of the folder above, if it's there.
  if git fetch -q .. refs/heads/bash-hockey 2>/dev/null; then git reset -q FETCH_HEAD; fi
fi
if [ "$(git rev-parse --show-toplevel)" != "$(pwd -P)" ]; then echo "This folder has no repository of its own; stopping."; exit 1; fi

# GitHub's no-reply address, so your real email isn't in the public history.
git config user.name "$me"
git config user.email "$(gh api user --jq '"\(.id)+\(.login)@users.noreply.github.com"')"
# Push with the GitHub CLI's sign-in. This folder only; the empty value skips any older saved password.
git config --replace-all credential.https://github.com.helper ''
git config --add credential.https://github.com.helper "!$(command -v gh) auth git-credential"

git add -A
if ! git rev-parse -q --verify HEAD >/dev/null; then
  git commit -q -m "BASH hockey: two-player online rod hockey" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
elif ! git diff --cached --quiet; then
  git commit -q -m "Update the game"
fi

if ! git remote get-url origin >/dev/null 2>&1; then
  if gh repo view "$me/$repo" >/dev/null 2>&1; then
    echo "You already have a repository called $repo. Pick another name: ./publish.sh some-other-name"; exit 1
  fi
  gh repo create "$repo" --public --description "Two-player online remake of a 1995 rod hockey table"
  git remote add origin "https://github.com/$me/$repo.git"
fi
git push -q origin HEAD:main

full=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
gh api "repos/$full/pages" >/dev/null 2>&1 ||
  echo '{"source":{"branch":"main","path":"/"}}' | gh api -X POST "repos/$full/pages" --input - >/dev/null
url=$(gh api "repos/$full/pages" --jq .html_url)

echo "Waiting for GitHub to put the page up (usually a minute or two)..."
for _ in $(seq 60); do
  if curl -fsS -o /dev/null "$url" 2>/dev/null; then echo "Live: $url"; exit 0; fi
  sleep 5
done
echo "Not up yet. Try $url in a few minutes."
