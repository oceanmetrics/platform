#!/usr/bin/env bash
# take the STAGING deployment of om-sdm-publish down again: the Worker (with its secret and its cron), the KV
# namespace, the public bucket's r2.dev url and the two buckets. the reverse of scripts/staging-up.sh.
#
#   scripts/staging-down.sh              print every step; run nothing (the default)
#   scripts/staging-down.sh --really     run them, after the Worker's name is typed to confirm
#
# every name comes from the [env.staging] block of wrangler.toml, and the script REFUSES to go on when one of them has
# no `staging` in it; the KV namespace is deleted only when Cloudflare lists it under a title with `staging` in it.
# R2 deletes only an EMPTY bucket: a bucket that still holds objects gets a rule that expires them after a day, and
# this script is run once more a day or two later to delete it. nothing of production is named or touched.
# needs `npx wrangler login` on this machine (the owner's) and node. it holds and prints no secret.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_NAME=staging
MARK=staging

die() { echo "staging-down: $*" >&2; exit 1; }
usage() { sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-1}"; }

# the value of `<key> = "..."` in a live (uncommented) section of wrangler.toml
val() {
  awk -v sec="$1" -v key="$2" '
    /^[[:space:]]*#/ { next }
    /^[[:space:]]*\[/ { cur = $0; gsub(/[][[:space:]]/, "", cur); sub(/#.*/, "", cur); next }
    cur == sec {
      eq = index($0, "="); if (!eq) next
      k = substr($0, 1, eq - 1); gsub(/[[:space:]]/, "", k)
      if (k == key && match($0, /"[^"]*"/)) { print substr($0, RSTART + 1, RLENGTH - 2); exit }
    }' wrangler.toml
}
must_be_staging() { case "$2" in *"$MARK"*) ;; *) die "refusing: $1 is \"$2\", which has no \"$MARK\" in its name" ;; esac; }

WORKER="$(val "env.$ENV_NAME" name)"
BUCKET="$(val "env.$ENV_NAME.vars" BUCKET_NAME)"
UPLOADS="$(val "env.$ENV_NAME.vars" UPLOADS_NAME)"
DEPLOY_ENV="$(val "env.$ENV_NAME.vars" DEPLOY_ENV)"
KV_ID="$(val "env.$ENV_NAME.kv_namespaces" id)"

[ -n "$WORKER" ] && [ -n "$BUCKET" ] && [ -n "$UPLOADS" ] || die "could not read the [env.$ENV_NAME] names from wrangler.toml"
must_be_staging "the Worker" "$WORKER"
must_be_staging "the public bucket (BUCKET_NAME)" "$BUCKET"
must_be_staging "the uploads bucket (UPLOADS_NAME)" "$UPLOADS"
# the buckets the deploy really binds: every one named as staging's, and the same two the vars name
BOUND="$(awk -v sec="env.$ENV_NAME.r2_buckets" '
  /^[[:space:]]*#/ { next }
  /^[[:space:]]*\[/ { cur = $0; gsub(/[][[:space:]]/, "", cur); sub(/#.*/, "", cur); next }
  cur == sec && /^[[:space:]]*bucket_name[[:space:]]*=/ && match($0, /"[^"]*"/) { print substr($0, RSTART + 1, RLENGTH - 2) }' wrangler.toml | sort | tr '\n' ' ')"
for b in $BOUND; do must_be_staging "a bucket bound in [[env.$ENV_NAME.r2_buckets]]" "$b"; done
[ "$BOUND" = "$(printf '%s\n%s\n' "$BUCKET" "$UPLOADS" | sort | tr '\n' ' ')" ] || die "refusing: the buckets bound in [[env.$ENV_NAME.r2_buckets]] ($BOUND) are not BUCKET_NAME and UPLOADS_NAME ($BUCKET, $UPLOADS)"
[ "$DEPLOY_ENV" = "$MARK" ] || die "refusing: DEPLOY_ENV of [env.$ENV_NAME.vars] is \"$DEPLOY_ENV\", not \"$MARK\""

REALLY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --really)  REALLY=1; shift ;;
    -h|--help) usage 0 ;;
    *)         echo "staging-down: unknown argument $1" >&2; usage ;;
  esac
done

# print a command, and run it only with --really; a step that fails (a thing already gone) does not stop the rest
run() {
  printf '  $ %s\n' "$*"
  [ "$REALLY" = 1 ] || return 0
  "$@" || { echo "  (that step failed or had nothing to do; going on)"; return 1; }
}

if [ "$REALLY" = 1 ]; then
  echo "staging-down: this DELETES the staging Worker $WORKER, its KV namespace and the buckets $BUCKET and $UPLOADS,"
  echo "with every account, token and file staging holds. production is not named here and is not touched."
  printf 'type the Worker name to go on: '
  read -r typed
  [ "$typed" = "$WORKER" ] || die "not confirmed; nothing was done"
else
  echo "staging-down: the plan. NOTHING is run by this command; add --really to run it."
fi

echo "1. the Worker, with its secret and its cron"
run npx wrangler delete --env "$ENV_NAME" || true

echo "2. the KV namespace (accounts, token hashes, invites)"
if [[ "$KV_ID" =~ ^[0-9a-f]{32}$ ]]; then
  if [ "$REALLY" = 1 ]; then
    # the id says nothing of what it is: ask Cloudflare for its title, and delete only a namespace named as staging's
    title="$(npx wrangler kv namespace list | KV_ID="$KV_ID" node -e '
      let text = ""
      process.stdin.on("data", (d) => { text += d }).on("end", () => {
        const list = JSON.parse(text.slice(text.indexOf("[")))
        process.stdout.write((list.find((n) => n.id === process.env.KV_ID) || {}).title || "")
      })')" || die "could not list the KV namespaces: the namespace is left alone"
    if [ -z "$title" ]; then echo "  no KV namespace with the id in wrangler.toml: already gone"
    else
      must_be_staging "the KV namespace with the id in wrangler.toml" "$title"
      run npx wrangler kv namespace delete --namespace-id "$KV_ID" || true
    fi
  else
    echo "  # only after Cloudflare lists this id under a title with \"$MARK\" in it"
    run npx wrangler kv namespace delete --namespace-id "$KV_ID"
  fi
else
  echo "  the id in wrangler.toml is still the placeholder: nothing to delete"
fi

echo "3. the public address of the public bucket"
run npx wrangler r2 bucket dev-url disable "$BUCKET" || true

echo "4. the buckets (R2 deletes only an empty one)"
left=0
for b in "$BUCKET" "$UPLOADS"; do
  must_be_staging "a bucket to delete" "$b"
  if ! run npx wrangler r2 bucket delete "$b"; then
    left=1
    echo "  # $b still holds objects (or is already gone): expire everything in it after one day"
    run npx wrangler r2 bucket lifecycle add "$b" staging-teardown --expire-days 1 --force || true
  fi
done
if [ "$REALLY" = 0 ]; then
  echo "  # for a bucket that is not empty, in place of the delete:"
  echo "  $ npx wrangler r2 bucket lifecycle add <bucket> staging-teardown --expire-days 1 --force"
  echo "  # and this script once more, a day or two later"
fi

echo "5. wrangler.toml back to its placeholders (a local edit)"
echo "  $ scripts/staging-up.sh fill --reset"
if [ "$left" = 1 ]; then
  echo "staging-down: a bucket is left. run \`scripts/staging-down.sh --really\` again in a day or two (before \`fill --reset\`), when its objects have expired."
fi
echo "the Analytics Engine dataset om_sdm_publish_staging has no delete: its points expire by themselves after three months."
