# shellcheck shell=sh
# Sourced, not run: how bin/startBadbot.sh and .github/scripts/restart-public-bots.sh bring public
# bot instances up, so a cold start and a rolling restart behave the same way.
#
# Instances are started in batches of BADBOT_RESTART_CONCURRENCY: in parallel inside a batch, never
# all at once. Every instance queries Postgres during boot (index.ts -> bootPremium ->
# premium_boot.ts), and 60 Prisma clients opening pools in the same instant exhausts the server's
# connection slots. The instances that lose that race do not crash: the rejection is only logged, so
# they stay alive and never connect to Discord, leaving the fleet silently short. A batch is also the
# blast radius of a bad build: the caller stops at the first batch that fails, and every instance
# after it is left untouched.
#
# There is no fixed delay between instances or batches: a batch is verified, then the next one starts.
# Discord's identify rate is not paced here. It is enforced centrally by the sharder (startShards.js),
# which queues the shards of every restarted instance and releases them at a fixed rate, however many
# instances came up together.

# Whole numbers, all optional:
#   BADBOT_RESTART_CONCURRENCY  instances started together in one batch                 (default 10)
#   BADBOT_START_TIMEOUT        seconds a batch has to come online as new processes     (default 120)
#   BADBOT_START_SETTLE         seconds a batch is watched for a crash once it is up    (default 20)
# The PROBOT_* names from before the rebrand are still read when the BADBOT_* ones are unset, so a host
# that already exports them keeps its settings.
CONCURRENCY=${BADBOT_RESTART_CONCURRENCY:-${PROBOT_RESTART_CONCURRENCY:-10}}
START_TIMEOUT=${BADBOT_START_TIMEOUT:-${PROBOT_START_TIMEOUT:-120}}
SETTLE=${BADBOT_START_SETTLE:-${PROBOT_START_SETTLE:-20}}

require_uint() {
    case "$2" in
        '' | *[!0-9]*)
            echo "ERROR: $1 must be a whole number, got '$2'." >&2
            return 1
            ;;
    esac
    if [ "$2" -lt "$3" ]; then
        echo "ERROR: $1 must be at least $3, got $2." >&2
        return 1
    fi
}

# A bad knob stops the caller before it has touched pm2.
require_uint BADBOT_RESTART_CONCURRENCY "$CONCURRENCY" 1 || exit 1
require_uint BADBOT_START_TIMEOUT "$START_TIMEOUT" 1 || exit 1
require_uint BADBOT_START_SETTLE "$SETTLE" 0 || exit 1

# Answers from `pm2 jlist`, pm2's machine-readable process list. It is parsed here and never
# printed: it carries every instance's environment, secrets included.
#   pm2_query ids <app>       the app's pm2 ids, in order
#   pm2_query states <id>...  "<id> <status> <pid> <restarts> <started_at>" for each id pm2 knows.
#                             Any restart, crash or otherwise, changes the last three.
pm2_query() {
    pm2 jlist 2>/dev/null | node -e '
        let raw = "";
        process.stdin.on("data", (chunk) => (raw += chunk)).on("end", () => {
            const json = raw.split("\n").reverse().find((line) => /^\[[{\]]/.test(line.trim()));
            let list = [];
            try { list = JSON.parse(json); } catch (err) {}
            const [query, ...keys] = process.argv.slice(1);
            if (query === "ids") {
                const ids = list.filter((p) => p.name === keys[0]).map((p) => p.pm_id);
                console.log(ids.sort((a, b) => a - b).join(" "));
            } else {
                for (const key of keys) {
                    const app = list.find((p) => String(p.pm_id) === key);
                    if (app) console.log(key, app.pm2_env.status, app.pid, app.pm2_env.restart_time, app.pm2_env.pm_uptime);
                }
            }
        });
    ' "$@"
}

# Never from `pm2 id`: it prints with console.log, which spreads any list longer than a
# handful of ids over several lines, so a 60-instance host parsed as having none.
instance_ids() { pm2_query ids "$1"; }
instance_states() { pm2_query states "$@"; }

# new_instance_ids <app> <ids already known>
# The app's ids that are not in the list, space separated.
new_instance_ids() {
    for nid in $(instance_ids "$1"); do
        case " $2 " in
            *" $nid "*) ;;
            *) printf '%s ' "$nid" ;;
        esac
    done
}

# state_of <file> <id>: what <file>, instance_states output, holds for the id: "<status> <pid>
# <restarts> <started_at>", or nothing.
state_of() { awk -v id="$2" '$1 == id { sub(/^[^ ]+ /, ""); print; exit }' "$1"; }

# batch_fail <id> <why>
batch_fail() {
    BATCH_FAILED="$BATCH_FAILED $1"
    echo "ERROR: instance $1 $2"
}

# batch_verify <snapshot> <id>...
# <snapshot> is instance_states output taken before the batch was started: an empty file for
# instances that did not exist yet. An instance is up once it is online as a process other than the
# one in the snapshot, which is what tells a `pm2 restart` that exits 0 without restarting anything
# from one that worked. It must then stay exactly as it came up for SETTLE seconds: a crash, and
# pm2's restart of it, both show as a changed state. The whole batch shares one START_TIMEOUT
# deadline and one SETTLE window.
# Leaves the ids that passed in BATCH_OK and the ones that did not in BATCH_FAILED, and returns 1 if
# any failed.
batch_verify() {
    bv_before=$1
    shift
    bv_all="$*"
    BATCH_OK=""
    BATCH_FAILED=""
    bv_dir=$(mktemp -d) || {
        echo "ERROR: cannot create a scratch directory to verify the batch."
        BATCH_FAILED=" $bv_all"
        return 1
    }

    bv_pending=$bv_all
    bv_waited=0
    while [ -n "$bv_pending" ]; do
        # shellcheck disable=SC2086
        instance_states $bv_pending > "$bv_dir/now"
        bv_left=""
        for bv_id in $bv_pending; do
            bv_now=$(state_of "$bv_dir/now" "$bv_id")
            if [ "${bv_now%% *}" = online ] && [ "$bv_now" != "$(state_of "$bv_before" "$bv_id")" ]; then
                printf '%s\n' "$bv_now" > "$bv_dir/up.$bv_id"
            else
                bv_left="$bv_left $bv_id"
                printf '%s\n' "${bv_now:-no such id}" > "$bv_dir/seen.$bv_id"
            fi
        done
        bv_pending=${bv_left# }
        [ -z "$bv_pending" ] && break

        if [ "$bv_waited" -ge "$START_TIMEOUT" ]; then
            for bv_id in $bv_pending; do
                batch_fail "$bv_id" "did not come up within ${START_TIMEOUT}s (pm2 reports: $(cat "$bv_dir/seen.$bv_id"))."
            done
            break
        fi
        sleep 2
        bv_waited=$((bv_waited + 2))
        # The deploy streams this over SSH, and a session that stays silent for minutes can be dropped.
        if [ $((bv_waited % 30)) -eq 0 ]; then
            echo "  still waiting for instance(s) $bv_pending to come online (${bv_waited}s)"
        fi
    done

    bv_watch=""
    for bv_id in $bv_all; do
        if [ -f "$bv_dir/up.$bv_id" ]; then bv_watch="$bv_watch $bv_id"; fi
    done
    bv_watch=${bv_watch# }

    bv_time=$SETTLE
    while [ "$bv_time" -gt 0 ] && [ -n "$bv_watch" ]; do
        bv_step=5
        if [ "$bv_time" -lt "$bv_step" ]; then bv_step=$bv_time; fi
        sleep "$bv_step"
        bv_time=$((bv_time - bv_step))
        # shellcheck disable=SC2086
        instance_states $bv_watch > "$bv_dir/now"
        bv_keep=""
        for bv_id in $bv_watch; do
            bv_now=$(state_of "$bv_dir/now" "$bv_id")
            if [ "$bv_now" = "$(cat "$bv_dir/up.$bv_id")" ]; then
                bv_keep="$bv_keep $bv_id"
            else
                batch_fail "$bv_id" "did not stay up (pm2 reported: $(cat "$bv_dir/up.$bv_id"); now: ${bv_now:-no such id})."
            fi
        done
        bv_watch=${bv_keep# }
    done

    for bv_id in $bv_all; do
        case " $BATCH_FAILED " in
            *" $bv_id "*) ;;
            *) BATCH_OK="$BATCH_OK $bv_id" ;;
        esac
    done
    rm -rf "$bv_dir"
    [ -z "$BATCH_FAILED" ]
}

# restart_batch <id>...
# Restarts the instances together, one `pm2 restart` per id and all running at once: a single
# `pm2 restart` naming several ids would run them two at a time (PM2_CONCURRENT_ACTIONS). Then holds
# the batch to batch_verify, and leaves BATCH_OK / BATCH_FAILED as it does. A `pm2 restart` that
# itself fails counts against its instance.
restart_batch() {
    rb_dir=$(mktemp -d) || {
        echo "ERROR: cannot create a scratch directory to restart the batch."
        BATCH_OK=""
        BATCH_FAILED=" $*"
        return 1
    }

    instance_states "$@" > "$rb_dir/before"
    for rb_id in "$@"; do
        (
            pm2 restart "$rb_id" > "$rb_dir/out.$rb_id" 2>&1
            echo $? > "$rb_dir/rc.$rb_id"
        ) &
    done
    wait

    rb_started=""
    rb_failed=""
    for rb_id in "$@"; do
        rb_rc=$(cat "$rb_dir/rc.$rb_id" 2>/dev/null || echo 1)
        if [ "$rb_rc" -eq 0 ]; then
            rb_started="$rb_started $rb_id"
        else
            rb_failed="$rb_failed $rb_id"
            echo "ERROR: instance $rb_id: pm2 restart exited $rb_rc: $(tail -n 3 "$rb_dir/out.$rb_id" | tr '\n' ' ')"
        fi
    done

    # shellcheck disable=SC2086
    batch_verify "$rb_dir/before" $rb_started || :
    BATCH_FAILED="$rb_failed$BATCH_FAILED"
    rm -rf "$rb_dir"
    [ -z "$BATCH_FAILED" ]
}
