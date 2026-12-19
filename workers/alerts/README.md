# om-alerts Worker

The email alerts of the Ocean Metrics indicators: confirmed opt-in, then at most one mail a day (or a week) per address
when the indicators catalog's change files hold something the address watches. Week 5 plan step 2 (decisions D1 Resend
behind a one-function adapter, D2 a KV namespace of its own with the addresses encrypted, D6 here in platform, D8 kinds
`status` and `new` and cadence daily, D9 workers.dev until the zone is active).

**Status (2026-10-23): built, tested, and deployed in log mode with no secret** to
`https://om-alerts.ben-f07.workers.dev` (version `6c0beb4e`; `/v1/health` answers `provider: log, keyed: false`). The KV
namespace `ALERTS` (`480d45d67202420c9fe94d071dbe904f`) exists on the Ocean Metrics Cloudflare account. Until `ALERTS_KEY` is set every
POST route answers 503 `not_configured` and the cron waits (metric `cron/not_configured`). With `PROVIDER=log` no mail
leaves the Worker: the mails go to the console (addresses redacted) and Analytics Engine. Steps that need the account,
the provider or DNS are marked **BEN-DOES**.

What is watched is the report spec's own selection rules (`@oceanmetrics/catalog/report`: places `*`, `coll:<slug>`,
`set:<id>` or a place id; indicators `*`, `all`, `cat:<term>`, `series:<id>[:*]` or an id; each with excludes), so a
subscription picks up what is published later, and the cron selects exactly the cells the Report view expands for the
same keys (`selectRows`).

## Routes

Base: `https://om-alerts.ben-f07.workers.dev` (then `https://alerts.oceanmetrics.io`, D9). Every body is JSON, at most
16 kB. A browser call from an Origin other than `https://oceanmetrics.io`, `https://www.oceanmetrics.io`,
`http://localhost:*`, `http://127.0.0.1:*` (and `ALLOWED_ORIGINS`) is refused with 403 `origin_not_allowed` before
anything is read or written, preflight included, and gets no CORS headers. A call with no Origin (curl, a mail
client's one-click POST) passes.

| Route | Body | Answer |
|---|---|---|
| `POST /v1/subscribe` | `email`; what is watched as `rules` (`{places:{include,exclude}, indicators:{include,exclude}}`), or `params` (the report's URL keys `{pi, px, ii, ix}`), or `place` (one id), else the default (`coll:noaa_sanctuaries` × `*`; old names are read, see "Old names"); `kinds` (`status`, `new`, `period`; default `["status","new"]`); `cadence` (`daily` default, `weekly`); `title` (≤ 200, no `@`); `source` (`place`, `report`, `alerts`); `turnstile` (the widget's token) | **202** `{ok, status:"pending", expires_in:172800}`, the same for a new, known, suppressed or rate-capped address (no enumeration); the confirmation mail is sent. `x-om-turnstile: skipped` when `TURNSTILE_SECRET` is unset. 400 `bad_email`/`bad_rules`/`bad_kinds`/`bad_cadence`/`bad_title`/`bad_json`; 403 `turnstile_failed`; 429 `rate_limited` with `Retry-After`; 502 `send_failed` |
| `POST /v1/confirm` | `token` (the `t=` of `/alerts/confirm/#t=…`, 43 chars) | **200** `{ok, status:"confirmed", already, manage, subscription}`; the welcome mail with the manage link. A second confirm answers `already: true` and sends nothing; the same watch confirmed twice stays one subscription. 404 `invalid_or_expired` (unknown, or older than 48 h); 400 `bad_token` |
| `POST /v1/manage` | `token` (the manage token), `action`: `list` (default), `update` (`id` + any of `rules`/`params`/`place`, `kinds`, `cadence`, `title`), `delete` (`id`), `unsubscribe` (all) | **200** `{ok, status, subscriptions:[{id, title, rules, kinds, cadence, source, status, confirmed_at, created_at, last_sent}]}` (never the hmac or the address). 403 `bad_token`; 404 `not_found` (unsubscribed, or an old link after a re-subscription) |
| `POST /v1/unsubscribe?t=<manage token>` | `List-Unsubscribe=One-Click` (form encoded, RFC 8058), or JSON `{token}` from the manage page | **200** `{ok, status:"unsubscribed"}`, again on a second call. Ends every subscription of the address. 403 `bad_token`. Not rate limited (the token is the guard) |
| `GET /v1/unsubscribe?t=…` | | **303** to `https://oceanmetrics.io/alerts/manage/#t=…&u=all` (a GET never changes state) |
| `POST /v1/provider-events` | Resend's webhook, Svix-signed (`svix-id`, `svix-timestamp`, `svix-signature`) | **200**; `email.bounced` (not `Transient`) or `email.complained` ends the address's subscriptions and suppresses it. 401 `bad_signature` (or older than 5 min); 503 without `RESEND_WEBHOOK_SECRET` |
| `GET /v1/health` | | **200** `{ok, service, version, provider, turnstile:"on"|"skipped", keyed}` |
| `OPTIONS *` | | 204 with CORS for an allowed Origin |

Other methods are 405, other paths 404. Mail headers: every welcome and digest mail carries
`List-Unsubscribe: <https://…/v1/unsubscribe?t=<manage token>>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`,
a plain-text part, and a footer with why it was sent (the watch in words), Manage, Unsubscribe and the status note
("Relative to its own record, not better or worse").

### Old names (0.1.1): the one sanctuary collection

The sanctuaries are one gazetteer collection, `noaa_sanctuaries`, with ids `ONMS:<CODE>`; before it they were the
collection `places`, ids `NMS:<CODE>` (the same 18 places). The default rules come from
`@oceanmetrics/catalog/report` (`DEFAULT_RULES`, `coll:noaa_sanctuaries` since catalog 0.7.0), and the Worker reads the
old names and the new as one watch, everywhere a rule is read:

- **The cron** picks rows with `selectRows`, which compares slugs and ids in their canonical form on both sides: a
  subscription stored with `coll:places` or `NMS:CINMS` gets the changes whose rows carry `noaa_sanctuaries` and
  `ONMS:CINMS`, and a new one (`coll:noaa_sanctuaries`, `ONMS:CINMS`) gets the rows of a change file that still carries
  the old names. A window of change files that spans the change gives both.
- **Nothing stored is migrated.** A record written before the change keeps its rules; the cron only moves its
  `last_sent`. A subscribe or a manage update from now on writes the place rules in their canonical form, whichever of
  `rules`, `params` or `place` it came in (so an old link's `?place=NMS:CINMS` is stored as `ONMS:CINMS`).
- **The same watch stays one subscription**: a new watch is compared with the stored ones in canonical form
  (`sameRules`), so `coll:places` confirmed before and `coll:noaa_sanctuaries` asked now are twins.
- **The words and the manage page**: `watchWords` says "the national marine sanctuaries" for both spellings and an id
  in its canonical form; `/v1/manage` and `/v1/confirm` return a subscription's rules in canonical form (the record is
  not rewritten).
- Not handled here: the mail groups its lines by the rows' own `place_id`, so one digest whose window spans the change
  lists a sanctuary under both ids; and the catalog's first build with the new ids reads every sanctuary cell as `new`
  unless that build diffs against the earlier table in canonical form (`@oceanmetrics/catalog` CHANGELOG 0.7.0).

Tests: `test/scheduled.test.ts` "the one sanctuary collection" (an old and a new rule against old rows, new rows and a
window with both; fixtures of each shape in `test/fixtures/`), `test/routes.test.ts` (the twins), `test/units.test.ts`.

### Tokens

- **Confirm**: 32 random bytes, base64url. Only its SHA-256 is stored (`tok:`), 48 h. It rides in the URL fragment of a
  static page (`/alerts/confirm/#t=`), so it never reaches a server log; only the page's button POSTs it, so a mail link
  scanner confirms nothing.
- **Manage**: `m1.<hmac>.<epoch>.<HMAC-SHA256>`, stateless, signed with a key derived from `ALERTS_KEY`. It names the
  address by its hmac, never the address. When every subscription of an address ends, the epoch moves, so an old link
  cannot manage or end a later re-subscription. The one-click URL carries it in the query (RFC 8058 needs a plain URL),
  which Cloudflare's request logs may show to the account owner.

## The digest (the hourly cron, `0 * * * *`)

1. Read `CHANGES_BASE` `changes/latest.json`. If its `date` is the `cursor`'s and nothing waits (`cursor.pending` 0),
   stop: one fetch, one KV read. A confirm or a manage update clears the cursor so the next run reads again.
2. List the confirmed subscriptions and group them by address (hmac).
3. For each subscription, the change files of `latest.recent` dated after its `last_sent` (or, before its first mail,
   on or after the day it was confirmed). A weekly subscription is due on Mondays (UTC) only.
4. Pick the rows: `selectRows(rules, rows, {indicators, sets})` (the indicators' series, leads and tags and the place
   sets, read from `indicators.json` once per manifest version and kept in KV as `ctx:<version>`), then the
   subscription's kinds. The rows of all due subscriptions of an address are merged (deduplicated by `changeKey`).
5. No rows: the subscriptions' `last_sent` moves to the newest file, no mail. Rows: **one mail per address per day at
   most**: `sent:<hmac>:<day>` is written as `pending` before the send and `sent` after it; a later file of the same
   day waits for the next day. The digest groups the lines by place (name order, at most 10 a place, then a count and
   a link), each line the change file's `sentence` (`changeSentence`) with its card link (`placeViewHref`) and the
   place's Place page (`/places/p/<id>/`).
6. A provider 429, 5xx or network error leaves the marker `pending`: the next hour retries the same files with the
   same idempotency key (`digest:<hmac>:<day>`), so a send that did go through is not sent twice. A 4xx refusal stops
   for the day without moving the window.

## KV layout (`ALERTS`)

| key | value | TTL |
|---|---|---|
| `sub:<id>` | the subscription record, schema `alerts-subscription` 1.0 (`@oceanmetrics/catalog/schemas`): `id, hmac, kinds, cadence, rules, title, source, confirmed_at, created_at, last_sent`; no address, name, organization or ip | 48 h while pending |
| `addr:<hmac>` | `{enc, subs, epoch}`: the address, AES-GCM 256 (`v1.<iv>.<ciphertext>`, the hmac as additional data), and its subscription ids | 48 h while it has no confirmed subscription |
| `tok:<sha256(token)>` | `{id, hmac, exp, used}` | 48 h |
| `sent:<hmac>:<YYYY-MM-DD>` | `{state, upto, at, rows, attempts}` | 40 days |
| `supp:<hmac>` | `{reason: unsubscribed|bounce|complaint, at, epoch}`: what is left of an address that left (a bounce or complaint is never mailed again; an unsubscribed address may subscribe anew) | none |
| `ctx:<manifest version>` | the rules' context | 3 days |
| `cursor` | `{date, pending, checked_at}` | none |
| `rl:<route>:<hmac(ip)[:16]>:<window>` | a request count (the ip is never stored) | the window + 60 s |

The hmac is HMAC-SHA256 of the address trimmed and lower-cased. AES, HMAC, token and ip keys are all derived from the
one secret `ALERTS_KEY` (HKDF-SHA256, salt `om-alerts`). The address appears in plaintext only in the Worker's memory
while a mail is sent, and in the provider's request.

## Limits and metering

- Rate limits (KV counters, approximate as KV is eventually consistent): subscribe 5 per 10 min per ip, confirm 20,
  manage 30; three confirmation mails an hour per address whatever the ip (beyond that the answer is the same 202 and
  no mail); 20 subscriptions per address.
- Analytics Engine `om_alerts`, one point per route call, mail and cron run: `index1` route; `blob1` route, `blob2`
  outcome (`pending`, `confirmed`, `again`, `duplicate`, `rate_limited`, `turnstile_failed`, `suppressed`, `one_click`,
  `digest`, `digest_retry`, `logged`, `idle`, `run`, …), `blob3` provider, `blob4` origin; `double1` http status (0 for
  the cron), `double2` count (rows of a digest, subscriptions ended). Never an address (a test asserts no `@` in any
  point or log line).

## Develop and test

```sh
# from the platform root: `npm test` runs every package's vitest, then this Worker's own `npm test`
npm test -w workers/alerts       # builds status and catalog (dist), checks for addresses, compiles the schema validator, vitest in workerd
npm run typecheck -w workers/alerts
npm run build -w workers/alerts  # wrangler deploy --dry-run --minify to dist/ (the size line in scripts/size-budget.mjs)
```

The tests run in workerd (`@cloudflare/vitest-plugin`) over the real local KV, with a fake network (Resend, Turnstile,
the catalog files in `test/fixtures/`), a fixed clock and a fake Analytics Engine; storage is reset after each test.
`scripts/schema-validator.mjs` compiles the `alerts-subscription` schema with ajv into standalone code in
`test/generated/` (git-ignored; workerd refuses code generated at run time), and the tests validate every `sub:`
record written. `scripts/no-addresses.mjs` fails on any address in this folder but `alerts@oceanmetrics.io`, `ben@oceanmetrics.io` (the public contact) and
RFC 2606 examples, with a seeded fault. Locally: put a throwaway `ALERTS_KEY="$(openssl rand -base64 32)"` in
`.dev.vars` (git-ignored), `npx wrangler dev --test-scheduled`, then `curl localhost:8787/__scheduled?cron=0+*+*+*+*`.

## Runbook

1. **Done 2026-10-23**: `npx wrangler kv namespace create ALERTS` → `480d45d67202420c9fe94d071dbe904f` (in `wrangler.toml`).
   Analytics Engine is on for the account (`om_gazetteer`); `om_alerts` is created on first write.
2. **Done 2026-10-23**: deployed in log mode (no secret), `npx wrangler deploy` from `workers/alerts/` on the mini.
   `curl <base>/v1/health` says `provider: log, keyed: false`; the POST routes answer 503 until step 3. (A first
   request right after a deploy may get Cloudflare's error 1042 for a few seconds while workers.dev catches up.)
3. **Done 2026-10-23 for `ALERTS_KEY`** (generated into `alerts.env` and put on the Worker from the laptop). The secrets, from `~/.config/oceanmetrics/alerts.env` on the mini (mode 600, never in a repo or chat,
   the `r2.env` pattern), each with `wrangler secret put <NAME>` reading stdin, e.g.
   `set -a; . ~/.config/oceanmetrics/alerts.env; set +a; printf %s "$ALERTS_KEY" | npx wrangler secret put ALERTS_KEY`:
   - `ALERTS_KEY`: `openssl rand -base64 32`, made once. **Keep a copy in `alerts.env` and never rotate it casually**:
     a new key cannot decrypt the stored addresses and changes every hmac (all subscriptions orphaned); a rotation needs
     a re-encrypt script that is not written.
   - `TURNSTILE_SECRET`: the widget for `oceanmetrics.io` and `localhost` (dashboard, Turnstile). The site key is public
     and goes in the alerts form page. Until it is set the check is skipped and every subscribe answer says
     `x-om-turnstile: skipped`.
   - `RESEND_KEY`: a sending-only key for `oceanmetrics.io` (step 4).
   - `RESEND_WEBHOOK_SECRET` (optional, `whsec_…`): Resend dashboard, Webhooks, endpoint
     `<base>/v1/provider-events`, events `email.bounced` and `email.complained`.
   - Not secrets, vars in `wrangler.toml`: `FROM` (`Ocean Metrics alerts <alerts@oceanmetrics.io>`, the sender; the
     resend provider uses `env.FROM`, a test asserts it) and `REPLY_TO` (`ben@oceanmetrics.io`, the public contact). Both
     are overridable with `--var FROM:...` at deploy.
4. **Done 2026-10-23** Resend (D1, the free plan): the domain is verified as the root `oceanmetrics.io` (not
   `mail.oceanmetrics.io`), so mail comes from `alerts@oceanmetrics.io`. Resend's auto-setup added the records at
   Cloudflare: DKIM TXT `resend._domainkey` and the `send`/`rsend` return-path records. DMARC is the root `_dmarc`
   record, and DKIM signs as `oceanmetrics.io`, so it aligns. **BEN-DOES** only the sending key (below).
5. **BEN-DOES** Switch (the one remaining step): in Resend, API keys, create a key with the *Sending access* permission
   for `oceanmetrics.io`; put `RESEND_KEY=re_...` in `~/.config/oceanmetrics/alerts.env`; from `workers/alerts/` run
   `grep RESEND_KEY ~/.config/oceanmetrics/alerts.env | cut -d= -f2- | npx wrangler secret put RESEND_KEY`; set
   `PROVIDER = "resend"` in `wrangler.toml` and `npx wrangler deploy`. Then Ben subscribes himself at
   `https://oceanmetrics.io/alerts/`, confirms from the mail. Smoke: wait for the next cron with a change; Gmail "Show original"
   reads SPF, DKIM and DMARC PASS; `curl <base>/v1/health` says `provider: resend, turnstile: on, keyed: true`.
6. Later (D9): once the zone is active, uncomment the `routes` custom domain `alerts.oceanmetrics.io`, set
   `API_BASE` to it, and change the pages' `om-alerts-api` meta. Mails sent before keep working: the old workers.dev
   URL stays up. `CHANGES_BASE` moved to `storage.oceanmetrics.io/indicators/` after the storage cutover of 2026-10-23 (its default is
   catalog's `DEFAULT_INDICATORS_BASE`).

**Cost: $0 at pilot size.** Workers Free (100,000 requests a day, cron included, 10 ms CPU an invocation); KV free
(100,000 reads and 1,000 writes a day: a subscribe is about 5 writes, a confirm 4, a digest 2 plus one per
subscription); Analytics Engine free; Turnstile free; Resend free (3,000 mails a month, 100 a day). Beyond that: Resend
Pro $20 a month (50,000, no daily cap), Workers Paid $5 a month if a cron run passes Free's CPU limit (watch it with
`wrangler tail` on a day with a large change file: the 868-row OBIS day of 2026-10-23 ran in a local smoke) or
needs more than Free's 50 subrequests a run (one per change file and mail).

## The pages (for the website)

The confirm and manage pages are static pages on oceanmetrics.io that POST; their HTML is in `pages/`, to port into
the Hugo layouts with the scripts as they are:

- [`pages/confirm.html`](pages/confirm.html): `/alerts/confirm/#t=<token>`. One button, Confirm; then a link to
  manage. 0.7 kB gzip of script.
- [`pages/manage.html`](pages/manage.html): `/alerts/manage/#t=<manage token>` (and `&u=all` from the Unsubscribe
  link and the GET redirect, which shows the Unsubscribe from all button first). Lists the address's alerts on load
  (read only), changes the kinds and the cadence of one, deletes one, or unsubscribes from all. 1.7 kB gzip of script.

The website also needs `/alerts/` (the form: the address, what is watched read from the query, `?place=ONMS:CINMS` or
the report keys `pi px ii ix` with `title`, the kinds and cadence, the Turnstile widget, a POST to `/v1/subscribe` as
in the table above) and `/alerts/privacy/` (what is kept: the KV layout above, in words; pending requests 48 h; an
unsubscribe deletes the record and keeps only the address's fingerprint). Each page reads the API base from
`<meta name="om-alerts-api" content="https://om-alerts.ben-f07.workers.dev">`.
