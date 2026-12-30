#!/usr/bin/sh
if [ -z "$1" ]; then
    echo "USAGE: $0 <Lock file path> [<rollout file>]"
    exit 1
fi

LOCKFILE="$1"
# Written by the deploy: the commit the build in dist/ was made from, then the id of every
# instance already restarted onto that build, one per line. Those are skipped, so re-running
# a deploy that stopped half way resumes it instead of restarting the host all over again.
# Without one, every instance is restarted.
ROLLOUT="${2:-}"
# Must match the --name in bin/startBadbot.sh: pm2 exports it as process.env.name, and
# index.ts strips the leading letters to get global.botnumber, so bot1 IS "public bot".
APP_NAME=bot1

cd "$(dirname "$0")/../.." || exit 1
# shellcheck source=../../bin/pm2_pacing.sh
. bin/pm2_pacing.sh

# The deploy lock is the kernel flock on FD 9, inherited from the workflow. The kernel
# releases it when this process exits, however it exits, so no trap is needed. Never
# delete the lock file: a re-created file is a different inode, and a second deploy
# would then lock that one and run alongside this restart.
printf 'pid=%s\nphase=rolling-restart\nstarted_at=%s\n' "$$" "$(date -u +%FT%TZ)" > "$LOCKFILE"

# Close FD 9 for every child. pm2 starts a daemon that outlives this script and would
# otherwise inherit the lock and hold it forever; closing it also means killing this
# script frees the lock at once instead of leaving it with an orphaned child. The parallel
# restarts below are children too, so they sit inside this group.
{
    # `pm2 restart <id>` exits 0 even when that id does not exist, so a missing app is
    # silent: the deploy reports success having restarted nothing. `describe` is the only
    # pm2 command that reports absence in its exit code.
    if pm2 describe "$APP_NAME" > /dev/null 2>&1; then
        # Roll over the ids pm2 actually assigned. They are NOT guaranteed to be 1..60:
        # a cluster of N takes N consecutive ids whose base depends on what the daemon
        # started first, so a hardcoded range skips live instances and restarts nothing
        # at the far end.
        IDS=$(instance_ids "$APP_NAME")
        # shellcheck disable=SC2086
        set -- $IDS
        total=$#

        if [ "$total" -eq 0 ]; then
            echo "ERROR: $APP_NAME exists but reported no instances; leaving it alone."
            exit 1
        fi

        todo=""
        pending=0
        for id in "$@"; do
            if [ -f "$ROLLOUT" ] && tail -n +2 "$ROLLOUT" | grep -qx "$id"; then
                echo "Skipping instance $id: already runs this build"
            else
                todo="$todo $id"
                pending=$((pending + 1))
            fi
        done

        batches=$(((pending + CONCURRENCY - 1) / CONCURRENCY))
        echo "Rolling restart of $APP_NAME: $pending of $total instances in $batches batch(es) of up to $CONCURRENCY (ids:$todo)..."
        # shellcheck disable=SC2086
        set -- $todo
        batch_no=0
        while [ "$#" -gt 0 ]; do
            batch=""
            size=0
            while [ "$size" -lt "$CONCURRENCY" ] && [ "$#" -gt 0 ]; do
                batch="$batch $1"
                shift
                size=$((size + 1))
            done
            batch_no=$((batch_no + 1))

            echo "Restarting batch $batch_no/$batches:$batch"
            # shellcheck disable=SC2086
            restart_batch $batch
            batch_rc=$?

            # An instance that came up and stayed up is done even when one of its batch-mates was
            # not: a re-run of this commit restarts only the ones that failed, because every
            # restart is a fresh Discord identify for all of that instance's shards.
            if [ -f "$ROLLOUT" ]; then
                for id in $BATCH_OK; do
                    echo "$id" >> "$ROLLOUT"
                done
            fi

            if [ "$batch_rc" -ne 0 ]; then
                echo "ERROR: batch $batch_no/$batches failed (instances:$BATCH_FAILED); the $# instance(s) after it were left untouched."
                exit 1
            fi
            echo "Batch $batch_no/$batches is up and stable."
        done
        echo "Rolling restart complete."
    else
        # Cold start. pm2 has no record of the app — a fresh host, or a daemon that died
        # and came back with nothing to resurrect. startBadbot.sh brings the instances up in
        # batches, each verified like a restarted one above, and stops at one that fails.
        echo "$APP_NAME is not registered with pm2 — cold starting from bin/startBadbot.sh"
        if ! sh bin/startBadbot.sh; then
            echo "ERROR: cold start failed; $APP_NAME is NOT fully running."
            exit 1
        fi
        # Every instance it started runs this build, so a re-run must not restart them.
        [ -f "$ROLLOUT" ] && instance_ids "$APP_NAME" | tr ' ' '\n' | grep . >> "$ROLLOUT"
        echo "Cold start complete."
    fi

    # Persist the process list so a pm2 daemon restart can resurrect it. Only ever save a
    # list that actually contains the app: saving an empty one overwrites dump.pm2 and
    # destroys the only record of how the fleet is configured.
    if pm2 describe "$APP_NAME" > /dev/null 2>&1; then
        pm2 save || true
    else
        echo "WARNING: $APP_NAME is not running; skipping pm2 save to preserve dump.pm2."
        exit 1
    fi
} 9>&-
