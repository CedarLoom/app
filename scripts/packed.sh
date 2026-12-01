#!/bin/sh
# Packs core, use-cases, cli and app as they would be published, installs the four tarballs in an empty folder and runs
# the three bins from there, so the packed files run without the workspace. With a folder as argument, the tarballs
# stay in it.
set -eu
cd "$(dirname "$0")/.."

expected=$(node -p "require('./packages/cli/package.json').version")
# A template, since macOS mktemp -d alone ignores TMPDIR.
work=$(mktemp -d "${TMPDIR:-/tmp}/cedarloom-packed.XXXXXX")
trap 'rm -rf "$work"' EXIT
tarballs=${1:-$work}
mkdir -p "$tarballs"
tarballs=$(cd "$tarballs" && pwd)

# The app's tarball holds the built UI; its prepack script fails without it.
pnpm --filter @cedarloom/ui run build
for package in core use-cases cli app; do
  # The package's prepack script builds it, so a tarball never holds a stale dist.
  pnpm --filter "@cedarloom/$package" pack --pack-destination "$tarballs"
done

# zod comes from the installed workspace, the version the lockfile pins, so npm needs no registry lookup for it. The
# override serves it only to packages that declare zod, so a missing declaration still fails.
zod=$(pnpm --filter @cedarloom/core exec node -p "require('node:path').dirname(require.resolve('zod/package.json'))")
(cd "$zod" && pnpm pack --silent --out "$work/zod.tgz")

cd "$work"
echo '{ "private": true, "overrides": { "zod": "file:./zod.tgz" } }' >package.json
# By name and version, so tarballs of an earlier version in a kept folder stay out.
npm install --ignore-scripts --no-audit --no-fund \
  "$tarballs/cedarloom-core-$expected.tgz" "$tarballs/cedarloom-use-cases-$expected.tgz" \
  "$tarballs/cedarloom-cli-$expected.tgz" "$tarballs/cedarloom-app-$expected.tgz"
for bin in cedarloom cloom cedarloom-app; do
  found=$(npx --no-install "$bin" --version)
  if [ "$found" != "$expected" ]; then
    echo "packed: $bin --version printed $found, expected $expected" >&2
    exit 1
  fi
done
for file in app/dist/ui/index.html app/dist/OFL.txt core/LICENSE use-cases/LICENSE cli/LICENSE app/LICENSE; do
  if [ ! -f "node_modules/@cedarloom/$file" ]; then
    echo "packed: @cedarloom/$file is missing" >&2
    exit 1
  fi
done
if grep -l -e '"workspace:' -e '"catalog:' node_modules/@cedarloom/*/package.json; then
  echo "packed: a packed package.json holds a workspace: or catalog: range" >&2
  exit 1
fi
echo "packed: cedarloom, cloom and cedarloom-app run from the packed tarballs"
