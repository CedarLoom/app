#!/bin/sh
# Packs core, use-cases, cli and app as they would be published, installs the four tarballs and the locked zod in an
# empty folder and checks them there: all three bins run without the workspace, the packed manifests name no workspace
# or catalog version, the license files are in place and a strict TypeScript file typechecks against the declarations.
# Usage: packed.sh [folder], which keeps the tarballs in that folder.
set -eu
keep=
if [ "$#" -gt 0 ]; then
  mkdir -p "$1"
  keep=$(cd "$1" && pwd)
fi
cd "$(dirname "$0")/.."

repo=$(pwd)
# The repository as Node.js spells it, with forward slashes, for the generated tsconfig.json on every system.
repo_for_node=$(node -p 'process.cwd().split(require("node:path").sep).join("/")')
expected=$(node -p "require('./packages/cli/package.json').version")
# A template, since macOS mktemp -d alone ignores TMPDIR.
work=$(mktemp -d "${TMPDIR:-/tmp}/cedarloom-packed.XXXXXX")
trap 'rm -rf "$work"' EXIT

# The app's tarball holds the built UI, and its prepack refuses to pack without one.
pnpm --filter @cedarloom/ui run build
for package in core use-cases cli app; do
  # The package's prepack script builds it, so a tarball never holds a stale dist.
  pnpm --filter "@cedarloom/$package" pack --pack-destination "$work"
done
# zod comes from the installed workspace, the version the lockfile pins, so npm needs no registry lookup for it. The
# override serves it only to packages that declare zod, so a missing declaration still fails.
zod=$(pnpm --filter @cedarloom/core exec node -p "require('node:path').dirname(require.resolve('zod/package.json'))")
(cd "$zod" && pnpm pack --silent --out "$work/zod.tgz")

cd "$work"
echo '{ "private": true, "overrides": { "zod": "file:./zod.tgz" } }' >package.json
npm install --ignore-scripts --no-audit --no-fund ./cedarloom-*.tgz
for bin in cedarloom cloom cedarloom-app; do
  found=$(npx --no-install "$bin" --version)
  if [ "$found" != "$expected" ]; then
    echo "packed: $bin --version printed $found, expected $expected" >&2
    exit 1
  fi
done

for package in core use-cases cli app; do
  installed="node_modules/@cedarloom/$package"
  if grep -E 'workspace:|catalog:' "$installed/package.json" >&2; then
    echo "packed: the package.json of @cedarloom/$package holds a workspace or catalog version" >&2
    exit 1
  fi
  if [ ! -f "$installed/LICENSE" ]; then
    echo "packed: @cedarloom/$package has no LICENSE" >&2
    exit 1
  fi
done
for file in dist/ui/index.html dist/OFL.txt; do
  if [ ! -f "node_modules/@cedarloom/app/$file" ]; then
    echo "packed: @cedarloom/app has no $file" >&2
    exit 1
  fi
done

# The repository's strict compiler options, with the Node.js types of the workspace.
cat >tsconfig.json <<EOF
{
  "extends": "$repo_for_node/tsconfig.base.json",
  "compilerOptions": { "types": ["node"], "typeRoots": ["$repo_for_node/node_modules/@types"] },
  "files": ["consumer.mts"]
}
EOF
cat >consumer.mts <<'EOF'
export * as app from '@cedarloom/app';
export * as cli from '@cedarloom/cli';
export * as core from '@cedarloom/core';
export * as useCases from '@cedarloom/use-cases';
EOF
"$repo/node_modules/.bin/tsc" --project tsconfig.json
# Kept only once every check passed, so the folder never holds tarballs that failed one.
if [ -n "$keep" ]; then
  cp "$work"/cedarloom-*.tgz "$keep"
fi
echo "packed: cedarloom, cloom and cedarloom-app run from the packed tarballs, and their declarations typecheck"
