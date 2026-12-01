# Release plan

How the `cedarloom` and `cloom` commands and `cedarloom-app` reach npm, so that other projects can pin a CLI version. A maintainer merges a release pull request by hand; that merge alone tags, creates the GitHub Release and publishes to npm with provenance. Tracked in CedarLoom/app#106.

## Rules

- release-please keeps one release pull request open from the Conventional Commits on `main`. A maintainer merges it by hand: no scheduled run, no auto-merge.
- Nothing publishes without that merge: the publish jobs run only when release-please reports a release created for the merged release pull request.
- npm trusted publishing (OIDC from GitHub Actions) with provenance; no npm token is stored anywhere ([npm: trusted publishers](https://docs.npmjs.com/trusted-publishers)).
- The job that holds the OIDC token runs no repository code: it publishes tarballs another job built and checked.
- The first version is 0.1.0.

The setup follows CedarLoom/cedarloom's [release.yml](https://github.com/CedarLoom/cedarloom/blob/main/.github/workflows/release.yml) and [release-please-config.json](https://github.com/CedarLoom/cedarloom/blob/main/release-please-config.json): a release GitHub App token when the variable `RELEASE_APP_CLIENT_ID` is set, else `GITHUB_TOKEN`; `permissions: {}` at the top and per job; concurrency per job, so a later push never cancels the release run; actions pinned by commit SHA; `bump-minor-pre-major`.

## 1. Packages and npm names

| Package              | npm name               | Published | Why                                                                                       |
| -------------------- | ---------------------- | --------- | ----------------------------------------------------------------------------------------- |
| `packages/cli`       | `@cedarloom/cli`       | yes       | the `cedarloom` and `cloom` commands                                                      |
| `packages/app`       | `@cedarloom/app`       | yes       | `cedarloom-app`, started with `npx @cedarloom/app`; holds the built UI in `dist/ui`       |
| `packages/core`      | `@cedarloom/core`      | yes       | a runtime dependency of `cli` and `app`                                                   |
| `packages/use-cases` | `@cedarloom/use-cases` | yes       | a runtime dependency of `cli` and `app`                                                   |
| `packages/ui`        | none                   | no        | bundled by Vite into `app`'s `dist/ui`; `app` takes it as built files, never as an import |
| root                 | none                   | no        | the workspace                                                                             |

- The names are the workspace names the packages carry today, in the `@cedarloom` scope. `npm view` answers 404 for all four, and for `cedarloom`, `cloom` and `cedarloom-app` (checked 2026-12-01). The registry knows the scope `cedarloom` with no packages (`https://registry.npmjs.org/-/org/cedarloom/package` answers `{}`, an unknown scope answers 404); which account holds it needs a logged-in check by the maintainer (confidence medium that it is the project's organization).
- Rejected: an unscoped `cedarloom` package for the CLI. It would allow `npx cedarloom`, but splits the names between scoped and unscoped and leaves `core` and `use-cases` scoped anyway. With the scoped name the command is `npx --package @cedarloom/cli cedarloom`; a project that pins the CLI installs `@cedarloom/cli` as a dependency and needs no `npx`.
- Rejected: bundling `core` and `use-cases` into `cli` and `app` to publish two packages. It needs a bundler the repository does not have; the packed check already installs the separate tarballs.

## 2. release-please mode, versions and tags

- One release for all packages: one release-please package at the root path `.`, `release-type: node`, with `extra-files` that set `$.version` in the `package.json` of `core`, `use-cases`, `cli` and `app`. All four always carry the same version.
- Why one version: `pnpm pack` turns `workspace:*` into the exact version of the dependency, so `cli` 0.1.0 requires `core` 0.1.0; `app` ships the UI of the same commit; a change in `ui` or `core` reaches users only through `app` or `cli`.
- Rejected: one component per package with the `linked-versions` plugin, as in CedarLoom/cedarloom. There the plugins install separately and each gets its own tag; here no package has a consumer of its own, and per-package changelogs and tags would only repeat the same version four times.
- The first version: `"initial-version": "0.1.0"` in the config and an empty manifest `{}`, so the first release pull request proposes 0.1.0 whatever commit types came before ([config schema](https://github.com/googleapis/release-please/blob/main/schemas/config.json)). Rejected: `release-as`, which the schema marks deprecated and needs a second pull request to remove.
- `bump-minor-pre-major: true`: before 1.0.0 a breaking change bumps the minor version.
- Tag `v<x.y.z>` (`include-component-in-tag: false`), and release-please creates the tag and the GitHub Release itself. Rejected: `skip-github-release` with an own tagging job, as in CedarLoom/cedarloom; it exists there for one tag per plugin and the `stable` branch, neither of which this repository has.
- The release pull request title is release-please's `chore(main): release <x.y.z>`, which passes the required `conventional` check; its squash commit is a `chore`.

## 3. The release workflow

One file, `.github/workflows/release.yml`, on `push` to `main` only (no `schedule`, no `workflow_dispatch`).

| Job              | Runs when                              | Permissions                                            | Does                                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | -------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `release-please` | every push to `main`                   | `contents`, `pull-requests`, `issues`: write           | `googleapis/release-please-action` v5 with the App token or `GITHUB_TOKEN`: opens or updates the release pull request; on the merge of one, creates the tag and the GitHub Release and outputs `release_created`, `tag_name` and `version`                                                                                                              |
| `build`          | `release_created == 'true'`            | `contents: read`                                       | checks out the release commit, installs as `checks.yml` does (`--frozen-lockfile --ignore-scripts`), runs `pnpm run build` and `scripts/packed.sh` with an output folder, which packs the four packages, installs them in an empty folder, checks that `cedarloom`, `cloom` and `cedarloom-app` print the version, and keeps the tarballs; uploads them |
| `publish`        | after `build`                          | `id-token: write`, `contents: read`; environment `npm` | no checkout: downloads the tarballs, sets up Node 26 with `registry-url: https://registry.npmjs.org`, fails when `npm --version` is below 11.5.1, then `npm publish <tarball> --provenance --access public` for `core`, `use-cases`, `app`, `cli` in that order, skipping a version `npm view` already finds                                            |
| `smoke`          | after `publish`; Linux, macOS, Windows | none                                                   | in an empty temporary folder, waits until `npm view` finds the version, then runs `npx --yes --package @cedarloom/cli@<v> cedarloom --version`, the same for `cloom`, and `npx --yes @cedarloom/app@<v> --version`, each expected to print `<v>`                                                                                                        |

- `npm publish` of tarballs from `pnpm pack`, not `pnpm publish`: `pnpm pack` already replaces `workspace:` and `catalog:` and applies `publishConfig.exports`, and the npm CLI performs the OIDC exchange and attaches provenance ([npm: trusted publishers](https://docs.npmjs.com/trusted-publishers), npm CLI 11.5.1 or later). `pnpm publish` would run the packages' `prepack` builds in the job that holds the OIDC token. `--provenance` is explicit although trusted publishing adds provenance by itself.
- Order: dependencies first, so no published version points at a dependency that is not yet on the registry.
- Rerun: every step skips what an earlier run did, so "Re-run failed jobs" continues where a run stopped. A published version cannot be replaced: a bad release is deprecated with `npm deprecate` and fixed by the next release, never unpublished.
- The npm trusted publisher of each package names the repository `CedarLoom/app`, the workflow file `release.yml` and the environment `npm`; a token from any other workflow, branch or environment cannot publish. npm requires `repository.url` in each published `package.json` to match `https://github.com/CedarLoom/app`.
- Rejected: npm staged publishing with a second approval on npmjs.com. The hand merge of the release pull request is already the approval; a second step adds work per release and nothing the environment protection does not cover.

## 4. Checks

- The release pull request passes the required checks `checks`, `conventional` and `dependency-review` like any pull request. `checks` runs `scripts/packed.sh`, so the tarballs install and run at the version the release pull request sets before it can merge.
- With the release App token the release pull request starts its checks by itself; with `GITHUB_TOKEN` they do not start on their own, and a maintainer starts them (CedarLoom/cedarloom's `release.yml` has the same fallback).
- After the publish, `smoke` checks the published packages from the registry on Linux, macOS and Windows with Node 26.

## 5. One-time steps for the maintainer

1. npm: confirm the `@cedarloom` organization holds the scope and that the publishing account has two-factor authentication.
2. npm: for each of `@cedarloom/core`, `@cedarloom/use-cases`, `@cedarloom/cli` and `@cedarloom/app`, add a trusted publisher: GitHub Actions, organization `CedarLoom`, repository `app`, workflow `release.yml`, environment `npm`. A new trusted publisher expires unless a publish uses it within 2 days, so add them shortly before merging the first release pull request. If npm offers the setting only for a package that exists, see the first open question.
3. npm, after the first publish: set each package to require two-factor authentication and disallow tokens, so only the trusted publisher can publish.
4. GitHub: install the CedarLoom release App on `CedarLoom/app` (contents, pull requests and issues: read and write), set the repository variable `RELEASE_APP_CLIENT_ID` and the secret `RELEASE_APP_PRIVATE_KEY`.
5. GitHub: create the environment `npm` with deployment branches limited to `main`.
6. Merge the release pull request for 0.1.0 by hand once its checks pass.

## 6. Pull requests

| #   | Pull request                                                  | Changes workflow files   | Done when                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `docs: release plan` (this one)                               | no                       | the plan is on `main`                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2   | `build: publishable packages`                                 | no                       | `core`, `use-cases`, `cli` and `app` drop `private` and gain `repository` (with `directory`) and `publishConfig.access: public`; `app` builds its TypeScript to `dist` like `cli` (Node does not strip types under `node_modules`) and exports `dist` when packed; `scripts/packed.sh` packs all four, runs `cedarloom-app --version` too and keeps the tarballs in a folder when given one; `pnpm run check` passes; no packed `package.json` holds `workspace:` or `catalog:` |
| 3   | `ci: release workflow with release-please and npm provenance` | yes: maintainer approval | `release.yml`, `release-please-config.json` and `.release-please-manifest.json` as above; `docs/releasing.md` replaces this plan and AGENTS.md links it; `pnpm run check` passes (actionlint, zizmor); after the merge the first release pull request proposes 0.1.0 in the five `package.json` files and its required checks pass                                                                                                                                              |
| 4   | the release pull request for 0.1.0 (release-please)           | no                       | merged by hand after the one-time steps; the four packages are on npm at 0.1.0 with provenance (`npm view @cedarloom/cli@0.1.0 dist.attestations`); `smoke` passes on the three systems; the GitHub Release `v0.1.0` exists                                                                                                                                                                                                                                                     |
| 5   | `docs: install from npm`                                      | no                       | README and the site show `npx @cedarloom/app` and `npm install @cedarloom/cli` instead of running from a clone                                                                                                                                                                                                                                                                                                                                                                  |

## Open questions

- Whether npm lets a trusted publisher be added before a package's first version exists is not verified. If it does not, the recommendation is a placeholder `0.0.0` of each package, published once by hand without a stored token, then the trusted publisher, so that 0.1.0 already carries provenance.
- Whether the `npm` environment also requires a reviewer. The recommendation is no: the hand merge is the approval, and the branch limit keeps other branches from the OIDC token.
