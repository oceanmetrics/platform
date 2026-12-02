#!/usr/bin/env bash
# mint an invite code or an account token by hand, straight into the Worker's KV namespace (binding PUBLISH).
#
#   scripts/mint.sh invite [--uses 1] [--plan small] [--note "pilot"]         a code that opens signup while SIGNUP=invite
#   scripts/mint.sh token <user> [--name "Display Name"] [--plan internal]    an account with a token, no address
#                               [--quota <bytes>] [--curator]
#   common: [--env staging|production] (default staging)  [--local] (wrangler dev's KV, not the account's)
#           [--dry-run] (print the wrangler commands; touch nothing)
#
# the code or the token is printed ONCE, here; KV holds only its sha256 (invite:<sha256>, token:<sha256>), and
# neither is ever passed to wrangler. needs `wrangler login` (or CLOUDFLARE_API_TOKEN) for anything but --dry-run.
set -euo pipefail
cd "$(dirname "$0")/.."

usage() { sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-1}"; }

cmd="${1:-}"; [ $# -gt 0 ] && shift || true
ENV_NAME=staging; WHERE=--remote; DRY=0
USES=1; PLAN=""; NOTE=""; NAME=""; QUOTA=""; CURATOR=0; USER_SLUG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --env)     ENV_NAME="$2"; shift 2 ;;
    --local)   WHERE=--local; shift ;;
    --dry-run) DRY=1; shift ;;
    --uses)    USES="$2"; shift 2 ;;
    --plan)    PLAN="$2"; shift 2 ;;
    --note)    NOTE="$2"; shift 2 ;;
    --name)    NAME="$2"; shift 2 ;;
    --quota)   QUOTA="$2"; shift 2 ;;
    --curator) CURATOR=1; shift ;;
    -h|--help) usage 0 ;;
    -*)        echo "mint: unknown option $1" >&2; usage ;;
    *)         [ -z "$USER_SLUG" ] && USER_SLUG="$1" || { echo "mint: unexpected argument $1" >&2; usage; }; shift ;;
  esac
done

case "$ENV_NAME" in staging|production) ;; *) echo "mint: --env is staging or production" >&2; exit 1 ;; esac
[[ "$USES" =~ ^[1-9][0-9]{0,3}$ ]] || { echo "mint: --uses is a number from 1 to 9999" >&2; exit 1; }
[[ -z "$PLAN" || "$PLAN" =~ ^[a-z0-9_-]{1,32}$ ]] || { echo "mint: --plan is a plan name (free, small, large, internal, or one of PLANS)" >&2; exit 1; }
[[ -z "$QUOTA" || "$QUOTA" =~ ^[0-9]{1,15}$ ]] || { echo "mint: --quota is a number of bytes" >&2; exit 1; }
# free text goes into JSON: no quote, backslash or control character, and no address (KV holds no readable address)
plain() { [[ "$1" =~ ^[^\"\\@[:cntrl:]]{0,100}$ ]] || { echo "mint: $2 may not hold a quote, a backslash, an @ or a control character (100 characters at most)" >&2; exit 1; }; }
plain "$NOTE" --note; plain "$NAME" --name

random() { openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n'; }          # 32 bytes, base64url: 43 characters
sha256() { printf %s "$1" | shasum -a 256 | cut -d' ' -f1; }
kv() {  # kv put <key> <value> | kv get <key>
  local verb="$1"; shift
  if [ "$DRY" = 1 ]; then echo "  [dry-run] npx wrangler kv key $verb --binding PUBLISH --env $ENV_NAME $WHERE $*" >&2; return 0; fi
  npx wrangler kv key "$verb" --binding PUBLISH --env "$ENV_NAME" "$WHERE" "$@"
}
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

case "$cmd" in
  invite)
    code="inv_$(random)"
    value="{\"uses_left\":$USES${PLAN:+,\"plan\":\"$PLAN\"}${NOTE:+,\"note\":\"$NOTE\"},\"created\":\"$(now)\"}"
    kv put "invite:$(sha256 "$code")" "$value" >/dev/null
    echo "invite code ($ENV_NAME, $USES use(s)${PLAN:+, plan $PLAN}), shown once:"
    echo "  $code"
    echo "the invited person sends it as \"invite\" in the body of POST /v1/signup."
    ;;
  token)
    [[ "$USER_SLUG" =~ ^[a-z0-9]([a-z0-9_.-]{0,62}[a-z0-9])?$ && "$USER_SLUG" != *--* && "$USER_SLUG" != *..* ]] \
      || { echo "mint: the user is a slug: a-z 0-9 _ . - (start and end with a letter or digit, no -- and no ..)" >&2; exit 1; }
    if [ "$DRY" = 0 ] && kv get "user:$USER_SLUG" >/dev/null 2>&1; then
      echo "mint: the account $USER_SLUG exists; its owner rotates the token with POST /v1/token/rotate (or recovers it by signing up again with the same address)" >&2
      exit 1
    fi
    token="omp_$(random)"
    hash="$(sha256 "$token")"
    account="{\"user\":\"$USER_SLUG\",\"name\":\"${NAME:-$USER_SLUG}\",\"token_hash\":\"$hash\",\"created\":\"$(now)\"${PLAN:+,\"plan\":\"$PLAN\"}${QUOTA:+,\"quota_bytes\":$QUOTA}"
    [ "$CURATOR" = 1 ] && account="$account,\"curator\":true"
    account="$account}"
    kv put "user:$USER_SLUG" "$account" >/dev/null
    kv put "token:$hash" "{\"user\":\"$USER_SLUG\"}" >/dev/null
    echo "token for $USER_SLUG ($ENV_NAME${PLAN:+, plan $PLAN}${QUOTA:+, quota $QUOTA bytes}$([ "$CURATOR" = 1 ] && echo ', curator')), shown once:"
    echo "  $token"
    echo "this account has no address: its token cannot be recovered by mail. rotate it with POST /v1/token/rotate while you hold it."
    ;;
  *) usage ;;
esac
