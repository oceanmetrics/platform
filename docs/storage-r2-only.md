# Storage: R2 becomes the only store (cutover runbook)

The public bucket lives twice: S3 `oceanmetrics.io-public` and R2 `oceanmetrics-io-public-enam`, served by the
`om-gazetteer` Worker at `https://storage.oceanmetrics.io/`. `scripts/om-publish.sh` writes R2 then S3, and an hourly
job on the Mac mini copies S3 to R2 for the writers that still write S3 alone. Ben decided that R2 becomes the only
store. This page is the ordered list of steps, each with what it changes, who can run it and how to undo it.
It was written on 2026-12-03 from the state read that day (section 1).

**Run on 2026-12-28, on Ben's word:**

- Step 0: 1,262,223 objects on S3, all on R2, 0 different (8 without a checksum compared byte for byte); no writer to S3
  alone; the mirror's last 48 runs had copied nothing.
- Step a: the Worker, with the keyless share links of `atlas-restricted/` (oceanmetrics/places#61).
- Step b: the mini's checkout is at `main`.
- Step c: the mirror is unloaded and disabled, its plist renamed `.off`. **It must not be loaded again** (section 10).
- Step d: the script's default store is `r2` (platform#43). The runner `.env` files and `~/.zshenv` were not touched: the
  default covers them.
- Step e: one real publish, `issues/_cutover/r2-only.txt`, is on R2 and not on S3.
- Step f, the bucket itself: not done by the steps above; see the log of the day.

The code it needed was on these branches, all merged since:

| repo | branch | what |
| --- | --- | --- |
| `oceanmetrics/places` | `worker-recursive` | the Worker's recursive JSON listing, `?format=json&recursive=1` (`worker/README.md`, "Listings") |
| `oceanmetrics/platform` | `r2-only` | om-publish `get`, `ls`, the single-object copy of one file, `OM_S3_RETIRED`, this page |
| `oceanmetrics/platform` | `r2-default` | one commit on top of `r2-only`: the default store becomes `r2` |

Who: **Ben** means the step needs his accounts or his word (Cloudflare login, AWS console, a merge to `main`, a
change to a launchd job or a runner). **mini** means anyone with a shell on the mini once Ben has said go. Steps
marked *read-only* change nothing and can be run at any time.

## 1. The state on 2026-12-03 (read, not changed)

- **How om-publish reaches R2.** Through the wrapper `~/.config/oceanmetrics/rclone-r2.sh` (`OM_RCLONE`), in no repo. It
  sources `~/.config/oceanmetrics/r2.env` (three variables: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
  `R2_SECRET_ACCESS_KEY`) and exports two rclone remotes as environment variables, then runs `rclone`: `r2:`
  (`RCLONE_CONFIG_R2_TYPE=s3`, `_PROVIDER=Cloudflare`, the key pair, `_ENDPOINT`, `_ACL`, `_NO_CHECK_BUCKET`) and `s3:`
  (`RCLONE_CONFIG_S3_TYPE=s3`, `_PROVIDER=AWS`, `_ENV_AUTH=true`, `_REGION`: the machine's AWS profile). That is why
  `rclone listremotes` shows no R2 remote and `aws configure list-profiles` only `default`: the remotes exist only
  inside the wrapper's process. S3 writes use the `aws` CLI with the `default` profile.
- **The mirror.** LaunchAgent `io.oceanmetrics.r2sync` of the user `bbest`
  (`~/Library/LaunchAgents/io.oceanmetrics.r2sync.plist`): `StartInterval` 3600, `RunAtLoad` false, runs
  `/bin/bash ~/.config/oceanmetrics/r2sync.sh`, logs to `~/Library/Logs/oceanmetrics/r2sync/<time>.log`. The script
  skips a run while another `rclone copy s3:oceanmetrics.io-public/` is alive, then for each of `gazetteer`,
  `indicators`, `obis-h3`, `atlas`, `marine-atlas`, `atlas-restricted`, `issues`, `basemap` runs
  `rclone copy s3:<bucket>/<p> r2:<bucket>/<p> --checksum --metadata --filter '- _history/**'`, and last the root
  objects (`--max-depth 1`). It never deletes. **It copies S3 over R2 wherever the two differ**, which is the reason
  for the order below.
- **The runners.** Two self-hosted runners on the mini, LaunchAgents `actions.runner.oceanmetrics.macmini`
  (`~/actions-runner/erddap-places`, label `macmini`) and `actions.runner.oceanmetrics.macmini-quick`
  (`~/actions-runner/quick`, label `macmini-quick`). Their environment comes from three places, and **`OM_STORE` is
  set in none of them**, so every build publishes with the script's default, `both`:
  - the service plists (`~/Library/LaunchAgents/actions.runner.oceanmetrics.macmini*.plist`): only
    `ACTIONS_RUNNER_SVC=1`;
  - the runner's own env file, `~/actions-runner/erddap-places/.env` and `~/actions-runner/quick/.env`: one line each,
    `LANG` (and `.path`, the `PATH`);
  - the workflow files' job `env:` blocks: `AWS_DEFAULT_REGION` and `OM_PUBLISH` (erddap-places `obis-h3.yml`,
    indicators `catalog.yml` and `requests.yml`).
- **Which om-publish a build runs.** The three workflows above check out `oceanmetrics/platform` at `main`, sparse,
  `scripts/om-publish.sh` only, into the job's workspace (`OM_PUBLISH`). They never read the mini's checkout
  `~/Github/oceanmetrics/platform`; that one serves the builds started by hand in a shell or tmux. So a merge to
  platform `main` reaches the workflows at their next run, and the mini's checkout at the next `git pull`.
- **Shells on the mini.** `~/.zshenv` and `~/.zprofile` exist and set no `OM_*` variable; there is no `~/.zshrc`.
- **Writers and readers that still go to S3 themselves** (GitHub `main`, counted by `grep` on 2026-12-03, not read
  line by line). They are the reason the mirror still matters, and step 0 is about them:

  | file | what it does with S3 |
  | --- | --- |
  | erddap-places `.github/workflows/stats.yml` | `aws s3 sync` to `gazetteer/<collection>/` and `gazetteer/stats/` (S3 only), and a sync down of `gazetteer/stats/items/` |
  | erddap-places `catalog/publish_places.sh`, `catalog/integrate_erin_layers.sh`, `precompute/src/publish.ts` | `aws s3 cp` / `sync` of the gazetteer roots and files (S3 only) |
  | places `.github/workflows/sync.yml` (line 157), `scripts/publish_collections.sh` (lines 239 to 240) | reads: `aws s3 sync` of `gazetteer/` down, `aws s3 cp` of the live `versions.json` and `catalog.json` |
  | indicators `.github/workflows/catalog.yml`, `requests.yml` | reads: `--prev https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public/indicators/coverage.parquet` |
  | indicators `om_indicators/requests.py`, `adapters/obis.py` and others | reads by the path-style S3 URL |

## 2. The order, and why

```text
0  preflight (read-only)            nothing may still depend on S3 or on the mirror
a  deploy the Worker                additive; any time after its branch is merged
b  the new om-publish on the mini   default still both: nothing changes for a caller
c  stop and unload the mirror       from here S3 no longer reaches R2
d  OM_STORE=r2                      from here R2 is the only store written
e  verify                           one dry run, one small real publish
f  retire S3                        OM_S3_RETIRED=1, then Ben's bucket policy
```

**c before d, never the other way.** The mirror copies S3 over R2 wherever they differ. One R2-only publish with the
mirror still loaded, and the next hourly run puts S3's older object back over the new one. Between c and d the
publishers still write both stores, so nothing is lost in the gap. For the same reason **step c cannot be undone
after step d** by loading the mirror again (section 10).

## 3. Step 0: preflight (read-only; anyone)

```sh
# on the mini. 1) no publish and no mirror run in flight
pgrep -fl 'om-publish.sh|rclone (sync|copy|copyto) ' || echo idle
tail -1 "$(ls -t ~/Library/Logs/oceanmetrics/r2sync/2*.log | head -1)"        # "== done <time>"

# 2) the stores agree, prefix by prefix (S3 must hold nothing R2 lacks; _history/ is R2 only)
R=~/.config/oceanmetrics/rclone-r2.sh
for p in gazetteer indicators obis-h3 atlas marine-atlas atlas-restricted issues basemap; do
  $R check "s3:oceanmetrics.io-public/$p" "r2:oceanmetrics-io-public-enam/$p" --one-way --checksum \
    --filter '- _history/**' --fast-list 2>&1 | tail -2
done

# 3) nothing but om-publish writes the bucket: every line this prints is a writer or reader to move first
#    (origin/main of each repo, after a fetch; no checkout is touched)
cd ~/Github/oceanmetrics
for r in erddap-places places indicators atlas obis-hex; do
  git -C $r fetch -q origin && git -C $r grep -nE 'aws s3|s3api|s3://oceanmetrics|s3\.us-east-1\.amazonaws\.com/oceanmetrics' \
    origin/main -- '*.yml' '*.sh' '*.py' '*.ts' '*.R' ':!*.test.*' ':!old/' | sed "s|^origin/main:|$r/|"
done
```

**Stop here while check 3 prints a writer.** A writer that sends to S3 alone (the erddap-places rows of section 1)
reaches the storage host only through the mirror: once the mirror stops, its files are published to a bucket nobody
reads. Each moves to om-publish first (the replacements are in `scripts/om-publish/README.md`, "Migration"). A reader
of S3 keeps working until the bucket is deleted, but reads a copy that no longer changes after step d: move it to
`om-publish.sh get <key> <file>` (the authoritative read, with the publisher's credentials) or to
`https://storage.oceanmetrics.io/`. There is no `get` of a whole prefix: places `sync.yml`'s sync down of
`gazetteer/` becomes `ls --recursive` plus `get`, or a read of the storage host. The Marine Sensitivity writers
reported themselves on om-publish on 2026-11-13; their stale-partition check waits for step a.

| changes | who | undo |
| --- | --- | --- |
| nothing (reads and listings of both stores, a `git fetch` in five checkouts; check 2 lists every object of both stores and takes minutes) | anyone | none needed |

## 4. Step a: deploy the Worker (Ben)

After `worker-recursive` is merged to places `main`:

```sh
cd ~/Github/oceanmetrics/places && git pull --ff-only && cd worker
npm ci && npm test && npm run typecheck          # 272 tests on the branch
npx wrangler deploy                               # Ben's Cloudflare login; note the "Current Version ID" it prints
```

Check, from anywhere:

```sh
H=https://storage.oceanmetrics.io
curl -s "$H/gazetteer/index/?format=json&recursive=1" | jq '{recursive, n: (.objects | length), truncated, next}'
curl -s "$H/obis-h3/v20261101/?format=json&recursive=1&limit=3" | jq -r '.next'      # a path to append to $H
curl -s -o /dev/null -w '%{http_code}\n' "$H/?format=json&recursive=1"                # 400 recursive_root
curl -s -o /dev/null -w '%{http_code}\n' "$H/atlas-restricted/?format=json&recursive=1"   # 403 key_required
curl -s -o /dev/null -w '%{http_code}\n' "$H/backups/?format=json&recursive=1"        # 404
curl -s "$H/gazetteer/index/?recursive=1" | head -3                                   # the HTML page, as before
```

| changes | who | undo |
| --- | --- | --- |
| the live Worker's code. Additive: only a JSON listing request that carries `recursive=1` is answered differently | Ben (Cloudflare account) | `npx wrangler rollback` (to the version before; `npx wrangler deployments list` names them), or deploy the commit before the merge |

This step is independent of the others and can go first, days ahead.

## 5. Step b: the new om-publish on the mini (Ben merges; then mini)

After `r2-only` is merged to platform `main` (not `r2-default` yet):

```sh
cd ~/Github/oceanmetrics/platform && git pull --ff-only origin main
scripts/om-publish.sh get obis-h3/latest.json | wc -c          # a read from R2: the object's size
scripts/om-publish.sh ls obis-h3                               # keys, sizes, times
```

The workflows need nothing: they check out platform `main` themselves at their next run (section 1).

| changes | who | undo |
| --- | --- | --- |
| the script every publisher runs. The default store stays `both`. A one-file publish becomes `rclone copyto` + `aws s3 cp` instead of a sync of a one-file folder (same key, bytes and headers); `get`, `ls` and `OM_S3_RETIRED` are new | Ben (the merge); mini (the pull) | revert the merge commit on `main` and pull again; a build in flight keeps the script it checked out |

## 6. Step c: stop and unload the mirror (Ben, or mini on his word)

```sh
# on the mini, when step 0's checks 1 and 2 are clean
pgrep -fl 'rclone (sync|copy) s3:oceanmetrics.io-public/' || echo idle     # wait for idle: bootout ends a running job
launchctl bootout gui/$(id -u)/io.oceanmetrics.r2sync                      # unload: no further hourly run
launchctl disable gui/$(id -u)/io.oceanmetrics.r2sync                      # stays off after a reboot or login
mv ~/Library/LaunchAgents/io.oceanmetrics.r2sync.plist ~/Library/LaunchAgents/io.oceanmetrics.r2sync.plist.off
launchctl list | grep r2sync || echo "not loaded"
```

`bootout` alone is not enough: the plist stays in `~/Library/LaunchAgents`, so the job loads again at the next login.
`disable` and the rename each prevent that; do both. `~/.config/oceanmetrics/r2sync.sh` and its logs stay where they
are (they are the record, and the script is the base of a later nightly `rclone check`).

| changes | who | undo |
| --- | --- | --- |
| launchd on the mini: the hourly S3 to R2 copy stops. From here a file written to S3 alone never reaches the storage host | Ben, or mini on his word | **only before step d**: `mv` the plist back, `launchctl enable gui/$(id -u)/io.oceanmetrics.r2sync`, `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/io.oceanmetrics.r2sync.plist`. After step d see section 10 |

## 7. Step d: `OM_STORE=r2` for the runners and the shells (Ben, or mini on his word)

Three places on the mini, then the lasting form.

```sh
# 1) the two runners: their env file, one line added to each
printf 'OM_STORE=r2\n' >> ~/actions-runner/quick/.env
printf 'OM_STORE=r2\n' >> ~/actions-runner/erddap-places/.env
# a runner reads .env when it starts: restart each one while it runs no job
(cd ~/actions-runner/quick          && ./svc.sh stop && ./svc.sh start)
(cd ~/actions-runner/erddap-places  && ./svc.sh stop && ./svc.sh start)

# 2) the shells (zsh reads ~/.zshenv for every shell: a login, `ssh macmini <command>`, a tmux window)
printf 'export OM_STORE=r2\n' >> ~/.zshenv
```

3) **The lasting form: merge `r2-default`** (Ben). It changes the script's default to `r2`, so a caller that sets
nothing publishes to R2 alone: the workflows at their next run, the mini's checkout after `git pull`, and the laptop.
With it merged, the lines of 1) and 2) are a second lock, not the mechanism; without it they are the only one, and a
publisher they do not reach (the laptop, a launchd job, a process started before the change) still writes both
stores.

Not verified: that this runner version hands `.env` to a job's steps. It could not be tried without changing the
runner. Step e's first check shows it; if `OM_STORE` does not arrive, set it in the job `env:` blocks of the three
workflow files of section 1 instead (`OM_STORE: r2`, beside `OM_PUBLISH`), or rely on `r2-default`.

| changes | who | undo |
| --- | --- | --- |
| which stores every publish on the mini writes: R2 alone. S3 stops changing | Ben, or mini on his word (runner files, a runner restart); Ben (the merge of `r2-default`) | delete the added lines, restart the runners, open a new shell; revert the `r2-default` commit. S3 then lacks what was published meanwhile: section 10 |

## 8. Step e: verify (mini; the real publish on Ben's word)

```sh
cd ~/Github/oceanmetrics/platform
echo "$OM_STORE"                                                     # r2, in a new shell
f=$(mktemp) && date -u +"r2-only cutover check %FT%TZ" > "$f"

# one dry run: every line names r2, none s3
scripts/om-publish.sh "$f" issues/_cutover --as r2-only.txt
#   om-publish: 1 files from ... -> issues/_cutover/ on r2 (dry run; --really to upload)
#   r2  text/plain; charset=utf-8  1 file -> r2:oceanmetrics-io-public-enam/issues/_cutover/r2-only.txt  (dry run)

# one small real publish (a one-line text file; om-publish never deletes, so it stays)
scripts/om-publish.sh --really "$f" issues/_cutover --as r2-only.txt
scripts/om-publish.sh get issues/_cutover/r2-only.txt | diff - "$f" && echo "R2 holds it"
scripts/om-publish.sh ls issues/_cutover
curl -s https://storage.oceanmetrics.io/issues/_cutover/r2-only.txt     # the same line, through the Worker
aws s3 ls s3://oceanmetrics.io-public/issues/_cutover/ || echo "not on S3"   # while the bucket still exists
```

The runners: read the log of the next scheduled build (indicators `catalog`, on `macmini-quick`). The line
`om-publish: N files from ... on r2` must end in `on r2`, not `on r2 s3`, and no `s3  ...` line may follow.

| changes | who | undo |
| --- | --- | --- |
| one new object on R2, `issues/_cutover/r2-only.txt` | mini (the dry run); Ben's word for `--really` | none needed; a prune is a reviewed `rclone deletefile`, never om-publish |

## 9. Step f: retire S3 (Ben)

When step e holds and a day of scheduled builds has run:

```sh
printf 'OM_S3_RETIRED=1\n' >> ~/actions-runner/quick/.env
printf 'OM_S3_RETIRED=1\n' >> ~/actions-runner/erddap-places/.env        # then restart both runners, as in step d
printf 'export OM_S3_RETIRED=1\n' >> ~/.zshenv
```

With it, `OM_STORE=s3`, `OM_STORE=both` and `--only-s3` stop with exit 2 and
`the S3 bucket oceanmetrics.io-public is retired (OM_S3_RETIRED=1) ...: set OM_STORE=r2 or pass --only-r2`, before any
call. Then, in the AWS console: a bucket policy that denies `s3:PutObject` (so a forgotten writer fails loudly), a week
of S3 request metrics to find a forgotten reader, and only then the deletion of the bucket, the `msens-publish` IAM
user and the access keys (switchover plan, section 4.4).

| changes | who | undo |
| --- | --- | --- |
| om-publish refuses S3 on the mini; later, the bucket itself | Ben | delete the three lines and restart the runners; remove the bucket policy. A deleted bucket is not undone |

## 10. Rolling back after step d

Before step d every step is undone by its own table row. After it, R2 holds objects that S3 does not, so "back to
both stores" has an order of its own:

1. Delete the `OM_STORE=r2` (and `OM_S3_RETIRED=1`) lines, restart the runners, revert `r2-default`: publishers write
   both stores again. **Do not load the mirror.**
2. Bring S3 up to R2, reviewed, prefix by prefix, dry run first. This is a write to S3 and is Ben's call:

   ```sh
   R=~/.config/oceanmetrics/rclone-r2.sh
   $R copy r2:oceanmetrics-io-public-enam/<prefix> s3:oceanmetrics.io-public/<prefix> \
     --checksum --metadata --filter '- _history/**' --dry-run
   ```

3. Only when `rclone check ... --one-way --checksum` of step 0 is clean for every prefix may the mirror be loaded
   again (step c's undo). Loaded earlier, it writes S3's older objects over R2's newer ones.

The Worker (step a) and the new om-publish (step b) do not need to be rolled back for any of this: both are additive.

## 11. What was checked while writing this, and what was not

- Checked on the mini on 2026-12-03, from a scratch clone of `r2-only` (not the mini's checkout), with AWS hidden from
  the process (`AWS_SHARED_CREDENTIALS_FILE=/dev/null`, `AWS_CONFIG_FILE=/dev/null`, `OM_AWS=/usr/bin/false`) and
  `OM_STORE=r2`: `get obis-h3/latest.json - | wc -c` gave 197; a missing key gave exit 4 and no byte; `ls obis-h3`
  and `ls --recursive gazetteer/index` listed; `ls --recursive obis-h3/v20261101` gave 236,073 lines in 2 min 34 s; a
  dry-run one-file publish into `marine-atlas/` took 0.3 s and listed nothing. No object was written.
- Not run: every step of this page. Not verified: that the runner hands `.env` to a job (step d); the callers of
  section 1's table beyond the `grep` counts; the Worker change on the real R2 bucket (its tests run on the local R2 of
  `@cloudflare/vitest-plugin`: 2,500 objects over three pages).
