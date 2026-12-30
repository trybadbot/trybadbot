#!/usr/bin/sh
# Cold-start definition for the public bot fleet, and the single source of truth for the
# instance count and memory limits. .github/scripts/restart-public-bots.sh runs this when
# pm2 has no bot1 app, so a change here changes production.
#
# --name is load-bearing, not cosmetic: pm2 exports it as process.env.name and index.ts
# derives global.botnumber from its digits, so the app MUST be called bot1 for the process
# to come up as the public bot.
#
# Instances are brought up in batches rather than with `-i 60`: the first one alone, then
# BADBOT_RESTART_CONCURRENCY more at a time with `pm2 scale`. Every instance queries Postgres
# during boot (index.ts -> bootPremium -> premium_boot.ts), and 60 Prisma clients opening pools in
# the same instant exhausts the server's connection slots. The instances that lose that race do not
# crash: the rejection is only logged, so they stay alive and never connect to Discord, leaving the
# fleet silently short. Each batch is verified by bin/pm2_pacing.sh before the next one is started,
# and the cold start stops at the first batch that fails. Discord's identify rate is not paced
# here: the sharder (startShards.js) enforces it for however many instances come up together.
set -eu

# shellcheck source=pm2_pacing.sh
. "$(dirname "$0")/pm2_pacing.sh"

APP_NAME=bot1
# PROBOT_INSTANCES is the name from before the rebrand, see pm2_pacing.sh.
INSTANCES=${BADBOT_INSTANCES:-${PROBOT_INSTANCES:-60}}
require_uint BADBOT_INSTANCES "$INSTANCES" 1 || exit 1

# verify_started <expected> <id>...
# `pm2 scale` exits 0 even when it started nothing, so the number of new ids is checked as well as
# their state: a silently short fleet is exactly what this is here to prevent.
verify_started() {
    expected=$1
    shift
    if [ "$#" -ne "$expected" ]; then
        echo "ERROR: expected $expected new instance(s) but pm2 reports $#; the cold start is stopping."
        exit 1
    fi
    if ! batch_verify /dev/null "$@"; then
        echo "ERROR: the cold start stopped at a failed batch; the instances after it were not started."
        exit 1
    fi
}

pm2 start dist/index.js --name "$APP_NAME" -i 1 \
    --restart-delay 15000 \
    --node-args="--max-old-space-size=3072" \
    --max-memory-restart 3200M

known=$(new_instance_ids "$APP_NAME" "")
# shellcheck disable=SC2086
verify_started 1 $known
count=1
echo "Started the first instance (ids: $known)."

while [ "$count" -lt "$INSTANCES" ]; do
    target=$((count + CONCURRENCY))
    if [ "$target" -gt "$INSTANCES" ]; then target=$INSTANCES; fi
    pm2 scale "$APP_NAME" "$target"
    started=$(new_instance_ids "$APP_NAME" "$known")
    # shellcheck disable=SC2086
    verify_started $((target - count)) $started
    known="$known $started"
    count=$target
    echo "Started $count/$INSTANCES instances (new ids: $started)."
done
