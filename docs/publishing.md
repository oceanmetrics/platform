# Publishing `@oceanmetrics/*` to npm

Publishing is `.github/workflows/publish.yml`: npm **trusted publishing** (OIDC, no token) with provenance, from the
`npm` environment, which only `main` can deploy to. A required reviewer on that environment was the human step (decision
D11) until **2026-12-22, when Ben removed it** ("cumbersome with these rounds of development"): a run with `dry-run`
unticked now publishes once its checks pass, and the human step is merging the version bump to `main` and dispatching the
run. The first provenance publish, `@oceanmetrics/status` 0.1.2, ran
on 2026-10-23 (run 39964112396, approved by Ben). `scripts/publish.sh` with a token is the old route: it is **retired once
Ben revokes the token** (section 4), and until then it is only a fallback. Why now: npm ends direct publishing with 2FA-bypass tokens around January 2027
([GitHub changelog, 2026-07-08](https://github.blog/changelog/2026-07-08-npm-install-time-security-and-gat-bypass2fa-deprecation/));
the granular token in use expires 2027-01-20.

## What the workflow does

`Actions` -> `publish` -> `Run workflow`, from `main` (the jobs refuse any other ref):

| input | values | default |
| --- | --- | --- |
| `package` | `changed`, `status`, `places`, `map`, `catalog`, `engine`, `nav`, `timebar`, `places-ui`, `metric-card` | `changed` |
| `dry-run` | true / false | **true** |

1. **`check` job** (no environment, so a dry run never waits for anyone): Node 22 and npm 11, `npm ci`, then the gates
   `npm run build`, `npm test`, `npm run typecheck`, `npm run size` (build first: catalog imports status from its
   `dist/`). Then `scripts/publish-check.mjs` and `npm publish --dry-run` for each package it lists. It fails when the
   requested package's `version` is already on npm, or is older than the highest version there, or when `changed` finds
   nothing to publish. The step summary lists what would publish.
2. **`publish` job**, only when `dry-run` is unticked: `environment: npm` (deployable from `main` only; no reviewer since 2026-12-22),
   `permissions: id-token: write, contents: read`, `npm ci`, `npm run build`, the check again (the registry may have moved),
   then `npm publish -w packages/<name> --provenance --access public` per package in dependency order (status, places,
   map, catalog, engine, nav, timebar, places-ui, metric-card). There is no token: no `registry-url`, no `NODE_AUTH_TOKEN`, so npm exchanges the job's OIDC
   token for a short-lived publish credential. The step summary gets, per package, the npm page and the Sigstore
   transparency-log entry, then the registry's `dist.attestations` URL.

`scripts/publish-check.mjs [changed|<name>] [--names]` is the same check from a shell. It reads `packages/*/package.json`
and `npm view @oceanmetrics/<name> versions --json`, prints one row per package (`publish`, `published` or `older`) and
changes nothing. `scripts/publish.sh` calls it too, so the token fallback publishes only what is not on npm yet.

## One-time setup (Ben)

Do these in order. Nothing here is done by the workflow or by Claude.

### 1. GitHub: the `npm` environment (create it before the first run)

`oceanmetrics/platform` -> Settings -> Environments -> New environment -> `npm`.

- **Required reviewers**: none since 2026-12-22 (it was `bbest`, with "Prevent self-review" unticked). To bring the
  approval back, tick it and add `bbest`: each publish then waits for an approval in the run.
- **Deployment branches and tags**: selected branches, `main` only. This is what keeps a branch from publishing now that
  no one approves.
- No secrets, no variables.

If the environment does not exist when the first run reaches `publish`, GitHub creates it **without** a reviewer and the
job goes straight through. The first run is a dry run by default (the `publish` job is skipped), but create the
environment first anyway.

### 2. npmjs.com: a trusted publisher on each package (nine times)

For each of `@oceanmetrics/status`, `places`, `map`, `catalog`, `engine`, `nav` (all exist on npm as `0.0.0-stage`
placeholders or later), `timebar`, `places-ui` and `metric-card` (new in December 2026: see "A new package" below first): package page -> Settings -> Publishing access -> Trusted Publisher -> GitHub Actions, and enter

| field | value |
| --- | --- |
| Organization or user | `oceanmetrics` |
| Repository | `platform` |
| Workflow filename | `publish.yml` |
| Environment name | `npm` |

Changing trusted publishing configuration needs your 2FA at that moment. The workflow filename is case sensitive and
must be the file name only (`publish.yml`, not the path). Leave "Require two-factor authentication and disallow tokens"
alone for now: it also blocks the fallback.

### 3. The first provenance publish: a test on `@oceanmetrics/status`

1. On a branch, bump `packages/status` to the next patch (`0.1.1` -> `0.1.2`) with its `CHANGELOG.md` entry, as for any
   release; merge to `main` once CI is green.
2. Run `publish` with `package: status`, `dry-run` true. Read the step summary: `status` is the only package listed.
3. Run it again with `dry-run` false (in 2026 the deployment then waited for Ben's approval), and wait for the job.
4. Check the result:
   ```sh
   npm view @oceanmetrics/status@0.1.2 dist.attestations
   ```
   shows a provenance attestation, and the npm page for that version says "Built and signed on GitHub Actions".
5. If npm answers 404 or "unable to authenticate", the trusted publisher entry does not match: re-check the four fields
   above (the repository and the workflow name are the usual slips) and re-run; nothing was published.
6. Repeat for the other packages as each needs a release (`package: changed` publishes every package whose version is
   not on npm; the trusted publisher entry must exist on each of them first, or that package fails and the run stops).

### 4. Then the token goes

After step 3 works for `status` and the other five have their entries:

1. npmjs.com -> Access Tokens: **revoke** the granular token (it expires 2027-01-20 anyway).
2. On the mini: delete the `_authToken` line from `~/.npmrc`, and delete `~/.config/oceanmetrics/npm.env`.
3. Per package, set "Require two-factor authentication and disallow tokens" (Settings -> Publishing access).
4. Done 2026-10-24: Ben revoked the token and deleted its env file; `scripts/publish.sh` is a pointer to this page and exits 2.

## A new package (`@oceanmetrics/timebar` 2026-12-20, `@oceanmetrics/places-ui` and `@oceanmetrics/metric-card` 2026-12-21)

npm keeps a trusted publisher on a package's own settings page, so the package must exist on npm before the workflow can
publish it, and the workflow cannot create it (it has no token). The first version of a new package goes out once by
hand, as the six did with their `0.0.0-stage` placeholders, then the workflow publishes every release after it.

1. On the mini, from a clean checkout of `main`, publish a placeholder with your own login and 2FA (`npm login` first if
   `npm whoami` does not say your user):
   ```sh
   cd packages/timebar                               # and again with packages/places-ui, packages/metric-card
   npm version 0.0.1-stage --no-git-tag-version      # the placeholder only: do not commit this change
   npm publish --access public --tag stage           # npm prints an "Authenticate your account at" link
   git checkout -- . && cd ../..                     # package.json and the root package-lock.json
   ```
   **`0.0.1-stage`, not `0.0.0-stage`:** since 2026-12-21 npm refuses `0.0.0-stage` on a new package (403 "You cannot
   publish using the version"); the six older packages keep theirs. `--tag stage` is kept, but npm tags the first
   version of a package `latest` too, until 0.1.0 takes it. `scripts/publish-check.mjs` compares versions, so any
   `0.0.x-stage` is below every release.
   **The 2FA link lasts about 18 s:** with a passkey or security key (no authenticator code), npm prints a link and polls
   it about 95 times, then fails with 404 on `/-/v1/done`. Cmd-click the link as soon as it prints (never ENTER on the
   mini: that opens a browser there) and approve at once; on a 404, run the step again. With an authenticator, pass
   `--otp <code>` instead.
2. The trusted publisher and the 2FA rule, from the same login (npm 11.10 or later; each prints a 2FA link):
   ```sh
   npm trust github @oceanmetrics/timebar --file publish.yml --repo oceanmetrics/platform --env npm --allow-publish --yes
   npm access set mfa=publish @oceanmetrics/timebar  # "Require two-factor authentication and disallow tokens"
   ```
   or on npmjs.com -> the package -> Settings -> Publishing access, with the four fields of step 2 above. A second
   `npm trust github` on a package that has one answers 409. Then `npm logout`, so no token stays in `~/.npmrc`.
   Done 2026-12-21 for `timebar`, `places-ui` and `metric-card` (`0.0.1-stage`).
3. Run `publish` with `package: timebar` (then `places-ui`, `metric-card`), `dry-run` true, then false, and approve: 0.1.0
   goes out with provenance. `places-ui` depends on `@oceanmetrics/places` `^0.8.0` (since 0.3.3) and `metric-card` (since
   0.1.2) on `@oceanmetrics/catalog` `^0.8.3`, `places` `^0.8.0` and `status` `^0.1.1` (`changed` publishes in dependency
   order, so a catalog release goes out before the metric-card that needs it). `places` takes `map` as an optional peer
   (since 0.8.0, for `/style` alone): a peer need not be published first.

## The fallback (retired once Ben revokes the token)

The token path stops working, and is retired, when Ben revokes the granular token (section 4). Until then,
`scripts/publish.sh` with the token (`~/.npmrc` on the mini) or with a one-time password:

```sh
npm ci && npm run build && npm test && npm run typecheck && npm run size
node scripts/publish-check.mjs          # what would publish
scripts/publish.sh [otp]                # only the packages whose version is not on npm yet
```

## If npm changes the flow

D11 chose `npm publish --provenance` with the environment reviewer as the approval (removed 2026-12-22: the approval is now the merge and the dispatch). If npm later requires staged
publishing (`npm stage publish`, approved by a human with `npm stage approve <id>`), only the `npm publish` line of the
`publish` job changes; the environment, the check and the OIDC permissions stay. The first live run was the
`status` 0.1.2 publish of 2026-10-23: `npm view @oceanmetrics/status@0.1.2 dist.attestations` shows a
`https://slsa.dev/provenance/v1` attestation.
