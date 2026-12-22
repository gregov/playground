#!/usr/bin/env bash
# Builds the playground's website into one folder, for GitHub Pages (see ../workflows/pages.yml).
#
# The site keeps the repo's own paths, so the front page's links work unchanged:
#   - the front page and the files it and the games share
#   - every game folder (a top-level folder with an index.html) as it is, without its TODO
#   - for a game built with Vite (one with a package.json): its tests, then a fresh build, and only its dist/
# What is not listed here (READMEs, TODOs, src/, docs/, assets/) stays out of the site.
#
# Usage, from the repo root:  .github/scripts/build-site.sh <out-dir>
# <out-dir> must not exist yet. It runs npm ci in each Vite game, so try it in a copy of the repo, not in a
# working tree whose node_modules you are using.
set -euo pipefail

out=${1:?usage: build-site.sh <out-dir>}
if [ -e "$out" ]; then
  echo "build-site.sh: $out already exists" >&2
  exit 1
fi
mkdir -p "$out"

# the front page, and what the games load from the root (a new shared file goes here too)
cp index.html fullscreen.js gamepad.js favicon.svg favicon.png apple-touch-icon.png "$out/"

for dir in */; do
  dir=${dir%/}
  [ -f "$dir/index.html" ] || continue
  if [ -f "$dir/package.json" ]; then
    echo "::group::$dir: install, test, build"
    (cd "$dir" && npm ci && npm run test --if-present && npm run build)
    echo "::endgroup::"
    mkdir -p "$out/$dir"
    cp -R "$dir/dist" "$out/$dir/dist"
  else
    cp -R "$dir" "$out/$dir"
    find "$out/$dir" \( -name 'TODO.*' -o -name '.DS_Store' \) -delete
  fi
done

echo "site built in $out:"
find "$out" -type f | wc -l
du -sh "$out"
