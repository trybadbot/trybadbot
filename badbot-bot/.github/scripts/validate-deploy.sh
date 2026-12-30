#!/bin/sh
# Smoke-tests the deploy without touching a real host.
#
# Merge resolutions have twice shipped broken deploys: one left restart-premium-bots.sh
# with an unmatched brace, the other left main-public.yml writing to an unset $LOCKFILE
# under `set -u`, which stranded the lock on every run. A third outage came from the
# deploy only ever calling `pm2 restart`, which exits 0 even when the app does not exist,
# so a host whose pm2 was empty silently stayed empty. None of these are TypeScript
# errors, so nothing else in CI looks at them. This runs the real deploy body and the
# real restart scripts against stubbed git/npm/pm2/systemctl and asserts the invariants.
#
# The public deploy also has a rollout contract, asserted here against a stub pm2 that counts how
# many restarts are in flight at once: instances restart in batches of at most
# BADBOT_RESTART_CONCURRENCY, really in parallel inside a batch, with a batch verified before the
# next one starts; the first failed batch stops the rollout and leaves every later instance
# untouched; instances that did come up are never restarted twice; and nothing holds an instance
# back for a fixed time. Hosts run side by side, so the workflow may not serialise them either.
set -u

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

BIN="$WORK/bin"
APP="$WORK/app"
LOCK="$WORK/deploy-bot.lock"
SH=$(command -v bash 2>/dev/null || command -v sh)

# The stub pm2 keeps the ids `pm2 id` reports in PM2_STATE ("0, 1, 2"), and one file per
# instance in PM2_PROCS holding what `pm2 jlist` would report for it:
# "<status> <pid> <restarts> <started_at>". PM2_TIMES records every start, in ms. PM2_INFLIGHT
# collects, at the moment each restart begins, how many restarts are running (itself included).
PM2_STATE="$WORK/pm2-state"
PM2_PROCS="$WORK/pm2-procs"
PM2_LOG="$WORK/pm2-log"
PM2_TIMES="$WORK/pm2-times"
PM2_INFLIGHT="$WORK/pm2-inflight"
PM2_INFLIGHT_DIR="$WORK/pm2-inflight.d"
NPM_LOG="$WORK/npm-log"
export PM2_STATE PM2_PROCS PM2_LOG PM2_TIMES PM2_INFLIGHT PM2_INFLIGHT_DIR NPM_LOG

# Short waits and small counts: the shape of the rollout is under test, not how long it takes.
# 7 instances in batches of 3 is three batches, the last one short.
BADBOT_INSTANCES=7
BADBOT_RESTART_CONCURRENCY=3
BADBOT_START_SETTLE=1
BADBOT_START_TIMEOUT=2
export BADBOT_INSTANCES BADBOT_RESTART_CONCURRENCY BADBOT_START_SETTLE BADBOT_START_TIMEOUT

PASS=0
FAIL=0
ok()  { PASS=$((PASS + 1)); echo "  ok    $1"; }
bad() { FAIL=$((FAIL + 1)); echo "  FAIL  $1"; }
is()  { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (expected '$3', got '$2')"; fi; }
lock_state() { if flock -n "$LOCK" -c true 2>/dev/null; then echo free; else echo held; fi; }

wait_free() {
    n=0
    while [ "$(lock_state)" = held ]; do
        n=$((n + 1))
        [ "$n" -gt 90 ] && return 1
        sleep 1
    done
    return 0
}

clear_logs() {
    : > "$PM2_LOG"; : > "$PM2_TIMES"; : > "$PM2_INFLIGHT"; : > "$NPM_LOG"
    rm -rf "$PM2_INFLIGHT_DIR"
    mkdir -p "$PM2_INFLIGHT_DIR"
}

# Resets the stub pm2 to <n> instances, ids 0..n-1, all online since long before any build;
# 0 leaves it an empty daemon.
fleet() {
    rm -rf "$PM2_PROCS"
    mkdir -p "$PM2_PROCS"
    : > "$PM2_STATE"
    clear_logs
    i=0
    while [ "$i" -lt "$1" ]; do
        echo "online $((500 + i)) 0 1000" > "$PM2_PROCS/$i"
        if [ "$i" -eq 0 ]; then printf '%s' "$i" >> "$PM2_STATE"; else printf ', %s' "$i" >> "$PM2_STATE"; fi
        i=$((i + 1))
    done
}

restarted() { grep -qx "restart $1" "$PM2_LOG"; }

# The shortest gap, in ms, between two consecutive pm2 starts, restarts or scales; -1 with fewer
# than two.
min_gap() {
    awk 'NR > 1 && (gap == "" || $NF - prev < gap) { gap = $NF - prev } { prev = $NF }
         END { print (gap == "" ? -1 : gap) }' "$PM2_TIMES"
}

# How many times consecutive restarts were at least $1 ms apart. The restarts of one batch begin
# within moments of each other and the next batch waits for the previous to be verified, so each
# pause that long is the boundary between two batches.
gaps_over() {
    awk -v min="$1" '$1 == "restart" { if (seen && $NF - prev >= min) n++; prev = $NF; seen = 1 }
                     END { print n + 0 }' "$PM2_TIMES"
}

# The longest pause, in ms, between two consecutive restarts. Between batches it is the settle
# window plus overhead; a fixed hold put back anywhere shows up here.
max_gap() {
    awk '$1 == "restart" { if (seen && $NF - prev > gap) gap = $NF - prev; prev = $NF; seen = 1 }
         END { print gap + 0 }' "$PM2_TIMES"
}

# The most restarts the stub pm2 ever had in flight at once; 0 when it was never asked to restart.
peak() { sort -n "$PM2_INFLIGHT" | awk '{ n = $1 } END { print n + 0 }'; }

command -v flock >/dev/null 2>&1 || { echo "flock is required to validate the deploy lock"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "node is required: the restart scripts read pm2 jlist with it"; exit 1; }

mkdir -p "$BIN" "$APP/.github/scripts" "$APP/bin" "$APP/dist" "$WORK/home/.nvm"
echo 'nvm() { :; }' > "$WORK/home/.nvm/nvm.sh"
export HOME="$WORK/home"
export PATH="$BIN:$PATH"

cat > "$BIN/git" <<'EOF'
#!/bin/sh
case "$1" in
  rev-parse) echo "${GIT_REV:-rev-1}" ;;
  *) echo "git $*" ;;
esac
EOF
cat > "$BIN/npm" <<'EOF'
#!/bin/sh
echo "npm $*"
echo "$*" >> "$NPM_LOG"
# npm leaves children behind; they must not end up holding the deploy lock.
nohup sleep 90 >/dev/null 2>&1 &
if [ "$1" = "run" ]; then
    [ "${FAIL_BUILD:-0}" = "1" ] && exit 1
    mkdir -p dist                                  # what tsc leaves behind
fi
exit 0
EOF
# Mirrors pm2 7.0.3 as measured: `restart` exits 0 even for an id that does not exist,
# `describe` is the only command that reports absence in its exit code, and a cluster of
# N takes ids 0..N-1 (NOT 1..N). `id` prints with console.log, as pm2 does, so a list of
# more than a handful of ids comes out over several lines. Every start gives the instance a
# new pid. An instance file may name another app as a fifth field; otherwise it is bot1.
# A restart takes PM2_RESTART_HOLD seconds, as the real CLI takes a moment to answer, and records
# how many restarts are in flight while it does: that is what lets the validator see parallelism
# and its bound. PM2_CRASH names an instance that dies right after it comes up: jlist shows it
# online once, then errored. PM2_NOOP_RESTART makes `restart` do nothing at all, which it still
# exits 0 for, and PM2_NOOP_SCALE does the same for `scale`. PM2_RESTART_FAIL names an instance
# whose `restart` exits 1. PM2_LINGER makes `restart` leave a child behind, as a daemon would.
cat > "$BIN/pm2" <<'EOF'
#!/bin/sh
echo "pm2 $*"
launch() {
    pid=$(( $(cat "$PM2_PROCS/.pid" 2>/dev/null || echo 1000) + 1 ))
    echo "$pid" > "$PM2_PROCS/.pid"
    echo "online $pid $2 $(date +%s%3N) ${3:-}" > "$PM2_PROCS/$1"
    if [ "${PM2_CRASH:-}" = "$1" ]; then echo 0 > "$PM2_PROCS/$1.crash"; else rm -f "$PM2_PROCS/$1.crash"; fi
}
grow() {
    n=0; ids=""
    while [ "$n" -lt "$1" ]; do
        [ -f "$PM2_PROCS/$n" ] || launch "$n" 0
        if [ -z "$ids" ]; then ids="$n"; else ids="$ids, $n"; fi
        n=$((n + 1))
    done
    printf '%s' "$ids" > "$PM2_STATE"
}
case "$1" in
  describe)
      [ -s "$PM2_STATE" ] && exit 0
      echo "[PM2][WARN] $2 doesn't exist"; exit 1 ;;
  id)
      node -e 'console.log(JSON.parse(process.argv[1]))' "[$(cat "$PM2_STATE")]"
      exit 0 ;;
  restart)
      echo "restart $2" >> "$PM2_LOG"
      echo "restart $2 $(date +%s%3N)" >> "$PM2_TIMES"
      : > "$PM2_INFLIGHT_DIR/$2"
      ls "$PM2_INFLIGHT_DIR" | wc -l >> "$PM2_INFLIGHT"
      sleep "${PM2_RESTART_HOLD:-0.3}"
      if [ "${PM2_RESTART_FAIL:-}" = "$2" ]; then
          rm -f "$PM2_INFLIGHT_DIR/$2"
          echo "[PM2][ERROR] could not restart $2"; exit 1
      fi
      if [ -f "$PM2_PROCS/$2" ] && [ "${PM2_NOOP_RESTART:-0}" != "1" ]; then
          read -r _ _ restarts _ name < "$PM2_PROCS/$2"
          launch "$2" $((restarts + 1)) "$name"
      fi
      rm -f "$PM2_INFLIGHT_DIR/$2"
      if [ "${PM2_LINGER:-0}" = "1" ]; then nohup sleep 90 >/dev/null 2>&1 & fi
      [ -s "$PM2_STATE" ] || echo "[PM2][ERROR] Process $2 not found"
      exit 0 ;;                                    # exits 0 either way, like the real pm2
  scale)
      target=$3
      case "$target" in
        +*) cur=$(tr ',' '\n' < "$PM2_STATE" | grep -c '[0-9]'); target=$((cur + ${target#+})) ;;
      esac
      echo "scale $target" >> "$PM2_LOG"
      echo "scale $target $(date +%s%3N)" >> "$PM2_TIMES"
      [ "${PM2_NOOP_SCALE:-0}" = "1" ] && exit 0
      grow "$target"
      exit 0 ;;
  start)
      if [ -s "$PM2_STATE" ]; then
          echo "[PM2][ERROR] Script already launched, add -f option to force re-execution"
          exit 1
      fi
      [ "${FAIL_START:-0}" = "1" ] && { echo "[PM2][ERROR] start failed"; exit 1; }
      count=1; prev=""
      for a in "$@"; do [ "$prev" = "-i" ] && count=$a; prev=$a; done
      grow "$count"
      echo "start i=$count" >> "$PM2_LOG"
      echo "start $count $(date +%s%3N)" >> "$PM2_TIMES"
      # Stands in for the pm2 God daemon, which outlives the deploy.
      nohup sleep 90 >/dev/null 2>&1 &
      exit 0 ;;
  jlist)
      # pm2 can print warnings ahead of the list, and the reader has to get past them.
      echo "[PM2][WARN] Current process list is not synchronized with saved list."
      sep=""
      printf '['
      for id in $(ls "$PM2_PROCS" | grep -x '[0-9]*' | sort -n); do
          f="$PM2_PROCS/$id"
          read -r status pid restarts started name < "$f"
          if [ -f "$f.crash" ]; then
              seen=$(cat "$f.crash")
              echo $((seen + 1)) > "$f.crash"
              [ "$seen" -ge 1 ] && status=errored
          fi
          printf '%s{"pm_id":%s,"name":"%s","pid":%s,"pm2_env":{"status":"%s","restart_time":%s,"pm_uptime":%s}}' \
              "$sep" "$id" "${name:-bot1}" "$pid" "$status" "$restarts" "$started"
          sep=","
      done
      printf ']'
      exit 0 ;;
  save)
      echo "save" >> "$PM2_LOG"; exit 0 ;;
esac
exit 0
EOF
cat > "$BIN/systemctl" <<'EOF'
#!/bin/sh
if [ "$1" = "list-units" ]; then printf 'premium3.service loaded active running\n'; exit 0; fi
echo "systemctl $*"
EOF
cat > "$BIN/sudo" <<'EOF'
#!/bin/sh
exec "$@"
EOF
chmod +x "$BIN"/git "$BIN"/npm "$BIN"/pm2 "$BIN"/systemctl "$BIN"/sudo

cp "$ROOT/.github/scripts/restart-public-bots.sh" "$APP/.github/scripts/"
cp "$ROOT/.github/scripts/restart-premium-bots.sh" "$APP/.github/scripts/"
cp "$ROOT/bin/startBadbot.sh" "$ROOT/bin/pm2_pacing.sh" "$APP/bin/"
# Keep the premium restart holding the lock long enough for the concurrent deploy below.
sed -i 's/^\( *\)sleep 3$/\1sleep 10/' "$APP/.github/scripts/restart-premium-bots.sh"

# Pull the deploy body out of the workflow exactly as the SSH action would run it.
extract() {
    awk '
        /script: \|/ && !found { match($0, /^ */); ind = RLENGTH; found = 1; next }
        found {
            if ($0 ~ /^[ \t]*$/) { print ""; next }
            match($0, /^ */); if (RLENGTH <= ind) exit
            print substr($0, ind + 3)
        }
    ' "$1" \
    | sed -e 's|${{ [^}]*}}|placeholder|g' \
          -e "s|^APP_DIR=.*|APP_DIR=\"$APP\"|" \
          -e "s|/tmp/deploy-bot.lock|$LOCK|g" \
          -e "s|/tmp/\(restart-[a-z]*-bots\.log\)|$WORK/\1|g" > "$2"
}

# Extracts one workflow's deploy body into $DEPLOY, and an $IMPATIENT copy of it that gives
# up on the lock after a second; fails when the body cannot be run at all.
prepare() {
    DEPLOY="$WORK/deploy-$1.sh"
    IMPATIENT="$WORK/impatient-$1.sh"
    extract "$ROOT/.github/workflows/main-$1.yml" "$DEPLOY"
    if [ -s "$DEPLOY" ]; then ok "deploy body extracted"; else bad "no deploy body found"; return 1; fi
    if $SH -n "$DEPLOY" 2>/dev/null; then
        ok "deploy body parses"
    else
        bad "deploy body has a syntax error"
        $SH -n "$DEPLOY" 2>&1 | sed 's/^/        /'
        return 1
    fi
    if grep -q 'flock' "$DEPLOY"; then ok "deploy body takes the lock with flock"; else bad "deploy body does not use flock"; fi
    sed 's/^LOCK_WAIT=.*/LOCK_WAIT=1/' "$DEPLOY" > "$IMPATIENT"
}

echo "Validating deploy scripts with $SH"

for s in .github/scripts/restart-public-bots.sh .github/scripts/restart-premium-bots.sh bin/startBadbot.sh bin/pm2_pacing.sh; do
    if sh -n "$ROOT/$s" 2>/dev/null; then
        ok "$s parses"
    else
        bad "$s has a syntax error"
        sh -n "$ROOT/$s" 2>&1 | sed 's/^/        /'
    fi
done

# The fixed per-instance hold is gone, not merely set to zero.
if grep -rqi 'BADBOT_START_STAGGER' "$ROOT/.github/workflows" "$ROOT/bin" \
    "$ROOT/.github/scripts/restart-public-bots.sh" "$ROOT/.github/scripts/restart-premium-bots.sh"; then
    bad "the fixed per-instance hold (BADBOT_START_STAGGER) is still referenced"
else
    ok "no fixed per-instance hold is left in the pipeline"
fi
defaults=$(unset BADBOT_RESTART_CONCURRENCY BADBOT_START_TIMEOUT BADBOT_START_SETTLE; . "$APP/bin/pm2_pacing.sh"; echo "$CONCURRENCY $START_TIMEOUT $SETTLE")
is "defaults: 10 instances at a time, 120s to come up, 20s watched" "$defaults" "10 120 20"

echo "-- main-public.yml"
if prepare public; then
    # Hosts roll side by side: nothing in the workflow may serialise them or let one cancel the rest.
    if grep -q 'max-parallel' "$ROOT/.github/workflows/main-public.yml"; then
        bad "hosts are serialised by max-parallel"
    else
        ok "hosts deploy in parallel"
    fi
    if grep -Eq '^[[:space:]]*fail-fast:[[:space:]]*false' "$ROOT/.github/workflows/main-public.yml"; then
        ok "a failing host does not cancel the restarts on the others"
    else
        bad "fail-fast is not off: one failing host cancels the rest"
    fi

    rm -f "$LOCK" "$APP/dist/.rollout"
    fleet 7
    # A longer settle window so the pause between batches stands out from the spread inside one,
    # and a pm2 that leaves a child behind: the lock must still be free once the deploy returns.
    out=$(PM2_LINGER=1 GIT_REV=rev-1 BADBOT_START_SETTLE=2 $SH "$DEPLOY" 2>&1); rc=$?
    returned=$(date +%s%3N)
    is "clean deploy succeeds" "$rc" "0"
    [ "$rc" -eq 0 ] || echo "$out" | sed 's/^/        /'
    is "every instance is restarted, once, before the deploy returns" "$(grep -c '^restart ' "$PM2_LOG")" "7"
    is "the lock is free once the deploy has returned" "$(lock_state)" "free"
    case "$out" in *"Rolling restart complete."*) ok "the restart is streamed into the job log" ;; *) bad "the restart never reached the job log" ;; esac
    p=$(peak)
    if [ "$p" -le 3 ]; then ok "never more than 3 restarts in flight (peak $p)"; else bad "$p restarts were in flight at once; the limit is 3"; fi
    if [ "$p" -ge 2 ]; then ok "a batch restarts in parallel (peak $p)"; else bad "restarts never overlapped (peak $p)"; fi
    is "7 instances in batches of 3 pause only between the 3 batches" "$(gaps_over 1500)" "2"
    longest=$(max_gap)
    if [ "$longest" -lt 6000 ]; then ok "no pause between batches beyond the settle window (longest ${longest}ms)"; else bad "a ${longest}ms pause between batches: something is holding the rollout back"; fi
    last=$(tail -n 1 "$PM2_TIMES" | awk '{ print $NF }')
    if [ $((returned - last)) -ge 1500 ]; then
        ok "the last batch is watched for its settle window before the job returns"
    else
        bad "the deploy returned $((returned - last))ms after its last restart began"
    fi

    clear_logs
    out=$(GIT_REV=rev-1 $SH "$DEPLOY" 2>&1); rc=$?
    is "a re-run of a deployed commit succeeds" "$rc" "0"
    is "a re-run of a deployed commit neither reinstalls nor rebuilds" "$(grep -c . "$NPM_LOG")" "0"
    is "a re-run of a deployed commit restarts nothing" "$(grep -c '^restart ' "$PM2_LOG")" "0"

    # Slower, so the rolling restart is certain to still hold the lock when the impatient
    # deploy arrives. The lock file still says rolling-restart from the run above, so it is
    # emptied first: waiting on that stale line would start the impatient deploy at the same
    # instant as this one, and whichever got to flock first would win.
    : > "$LOCK"
    BADBOT_START_SETTLE=3 GIT_REV=rev-2 $SH "$DEPLOY" > "$WORK/held.out" 2>&1 &
    held=$!
    i=0
    until grep -q 'phase=rolling-restart' "$LOCK" 2>/dev/null || [ "$i" -ge 100 ]; do
        i=$((i + 1))
        sleep 0.1
    done
    out=$($SH "$IMPATIENT" 2>&1); rc=$?
    is "a deploy is refused while a rolling restart holds the lock" "$rc" "1"
    [ "$rc" -eq 1 ] || echo "$out" | sed 's/^/        /'
    case "$out" in *"already running"*) ok "refusal names the holder" ;; *) bad "refusal message missing" ;; esac
    wait "$held"; rc=$?
    is "the deploy holding the lock still completes" "$rc" "0"
    is "lock released when the rolling restart ends" "$(lock_state)" "free"
    is "lock file is left on disk" "$([ -f "$LOCK" ] && echo yes || echo no)" "yes"

    fleet 7
    out=$(GIT_REV=rev-3 PM2_CRASH=1 $SH "$DEPLOY" 2>&1); rc=$?
    if [ "$rc" -ne 0 ]; then ok "an instance that does not stay up fails the deploy"; else bad "a crashed instance did not fail the deploy"; fi
    case "$out" in *"instance 1 did not stay up"*) ok "the failure names the instance" ;; *) bad "the failure does not name the instance" ;; esac
    if restarted 0 && restarted 2; then ok "its batch-mates were restarted together with it"; else bad "the rest of the failed batch was not restarted"; fi
    if restarted 3 || restarted 4 || restarted 5 || restarted 6; then bad "the rollout went on past the failed batch"; else ok "the rollout stops at the failed batch, the rest untouched"; fi
    is "a failed restart leaves no lock behind" "$(lock_state)" "free"

    clear_logs
    out=$(GIT_REV=rev-3 $SH "$DEPLOY" 2>&1); rc=$?
    is "a re-run after a failed batch succeeds" "$rc" "0"
    is "a re-run after a failed batch reuses the build" "$(grep -c . "$NPM_LOG")" "0"
    if restarted 0 || restarted 2; then bad "a re-run restarted instances that had already come up on the build"; else ok "a re-run skips the instances of the failed batch that did come up"; fi
    if restarted 1 && restarted 3 && restarted 4 && restarted 5 && restarted 6; then ok "a re-run resumes at the instance that failed and the batches after it"; else bad "a re-run did not restart the rest"; fi

    clear_logs
    out=$(GIT_REV=rev-4 FAIL_BUILD=1 $SH "$DEPLOY" 2>&1); rc=$?
    if [ "$rc" -ne 0 ]; then ok "a failed build fails the deploy"; else bad "a failed build did not fail the deploy"; fi
    is "a failed build restarts nothing" "$(grep -c '^restart ' "$PM2_LOG")" "0"
    is "a failed build leaves no lock behind" "$(lock_state)" "free"

    rm -f "$LOCK"; : > "$LOCK"
    out=$(GIT_REV=rev-4 $SH "$DEPLOY" 2>&1); rc=$?
    is "a leftover lock file does not block a deploy" "$rc" "0"
fi

echo "-- main-premium.yml"
if prepare premium; then
    # The premium restart is still detached: the job returns as soon as it has started it.
    rm -f "$LOCK"
    out=$($SH "$DEPLOY" 2>&1); rc=$?
    is "clean deploy succeeds" "$rc" "0"
    [ "$rc" -eq 0 ] || echo "$out" | sed 's/^/        /'
    is "lock held by the detached restart" "$(lock_state)" "held"

    out=$($SH "$IMPATIENT" 2>&1); rc=$?
    is "concurrent deploy is refused" "$rc" "1"
    case "$out" in *"already running"*) ok "refusal names the holder" ;; *) bad "refusal message missing" ;; esac

    if wait_free; then
        ok "lock released when the rolling restart ends"
    else
        bad "lock still held after the restart ended (a child inherited FD 9)"
    fi
    is "lock file is left on disk" "$([ -f "$LOCK" ] && echo yes || echo no)" "yes"

    out=$(FAIL_BUILD=1 $SH "$DEPLOY" 2>&1); rc=$?
    if [ "$rc" -ne 0 ]; then ok "a failed build fails the deploy"; else bad "a failed build did not fail the deploy"; fi
    is "a failed build leaves no lock behind" "$(lock_state)" "free"

    rm -f "$LOCK"; : > "$LOCK"
    out=$($SH "$DEPLOY" 2>&1); rc=$?
    is "a leftover lock file does not block a deploy" "$rc" "0"
    wait_free || bad "lock not released after the final deploy"
fi

echo "-- restart-public-bots.sh: pm2 process lifecycle"
RESTART="$APP/.github/scripts/restart-public-bots.sh"
ROLLOUT="$APP/dist/.rollout"
rm -f "$ROLLOUT"

fleet 0                                      # pm2 empty, as on a host whose daemon was lost
out=$(PM2_LINGER=1 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
is "empty pm2: exits 0" "$rc" "0"
[ "$rc" -eq 0 ] || echo "$out" | sed 's/^/        /'
if grep -q '^start ' "$PM2_LOG"; then ok "empty pm2: cold starts the app"; else bad "empty pm2: never started anything"; fi
if grep -q '^start i=1$' "$PM2_LOG"; then ok "empty pm2: starts one instance, not all at once"; else bad "empty pm2: launched every instance simultaneously"; fi
is "empty pm2: scales the rest up in batches of 3" "$(grep '^scale ' "$PM2_LOG" | tr '\n' ' ')" "scale 4 scale 7 "
is "empty pm2: reaches the full instance count" "$(tr ',' '\n' < "$PM2_STATE" | grep -c '[0-9]')" "7"
gap=$(min_gap)
if [ "$gap" -ge 900 ]; then ok "empty pm2: each batch is verified before the next is started"; else bad "empty pm2: two starts only ${gap}ms apart"; fi
if grep -q '^restart ' "$PM2_LOG"; then bad "empty pm2: tried to restart non-existent instances"; else ok "empty pm2: no pointless restarts"; fi
if grep -q '^save$' "$PM2_LOG"; then ok "empty pm2: saves the new process list"; else bad "empty pm2: did not persist dump.pm2"; fi
case "$out" in *"cold starting"*) ok "empty pm2: says so in the log" ;; *) bad "empty pm2: no cold-start message" ;; esac

clear_logs                                   # app now registered with ids 0..6
out=$(sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
is "populated pm2: exits 0" "$rc" "0"
if grep -q '^start ' "$PM2_LOG"; then bad "populated pm2: cold started a second copy"; else ok "populated pm2: does not re-start the app"; fi
for id in 0 1 2 3 4 5 6; do
    if restarted "$id"; then :; else bad "populated pm2: skipped instance $id"; fi
done
is "populated pm2: restarted exactly the reported instances, once each" "$(grep -c '^restart ' "$PM2_LOG")" "7"
p=$(peak)
if [ "$p" -ge 2 ] && [ "$p" -le 3 ]; then ok "populated pm2: batches of 3 run in parallel (peak $p)"; else bad "populated pm2: peak of $p restarts in flight, expected 2 or 3"; fi
is "populated pm2: a pause only between the 3 batches" "$(gaps_over 900)" "2"
longest=$(max_gap)
if [ "$longest" -lt 5000 ]; then ok "populated pm2: no pause between batches beyond the settle window (longest ${longest}ms)"; else bad "populated pm2: a ${longest}ms pause between batches"; fi

# More at once than the bound proves the instrumentation can see a breach, and one at a time is
# the same knob turned down.
fleet 7
out=$(BADBOT_RESTART_CONCURRENCY=6 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
p=$(peak)
if [ "$rc" -eq 0 ] && [ "$p" -gt 3 ] && [ "$p" -le 6 ]; then ok "concurrency 6: the in-flight counter does see more than 3 at once (peak $p)"; else bad "concurrency 6: rc $rc, peak $p"; fi
fleet 3
out=$(BADBOT_RESTART_CONCURRENCY=1 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
is "concurrency 1: exits 0" "$rc" "0"
is "concurrency 1: restarts one at a time" "$(peak)" "1"

# A production-sized host: another app holds pm2 id 0 and bot1 has 60 instances on ids
# 1..60, which `pm2 id` prints over several lines.
fleet 0
echo "online 400 0 1000 nirn-proxy" > "$PM2_PROCS/0"
i=1
while [ "$i" -le 60 ]; do
    echo "online $((500 + i)) 0 1000" > "$PM2_PROCS/$i"
    if [ "$i" -eq 1 ]; then printf '%s' "$i" >> "$PM2_STATE"; else printf ', %s' "$i" >> "$PM2_STATE"; fi
    i=$((i + 1))
done
began=$(date +%s)
out=$(BADBOT_RESTART_CONCURRENCY=20 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
took=$(($(date +%s) - began))
is "60 instances: exits 0" "$rc" "0"
[ "$rc" -eq 0 ] || echo "$out" | tail -n 3 | sed 's/^/        /'
is "60 instances: restarts every bot1 instance once" "$(grep -c '^restart ' "$PM2_LOG")" "60"
if restarted 0; then bad "60 instances: restarted another app's process"; else ok "60 instances: leaves other apps alone"; fi
p=$(peak)
if [ "$p" -le 20 ] && [ "$p" -ge 2 ]; then ok "60 instances: in batches of 20, in parallel (peak $p)"; else bad "60 instances: peak of $p restarts in flight, expected 2 to 20"; fi
if [ "$took" -lt 45 ]; then ok "60 instances: all restarted in ${took}s, nothing is held back per instance"; else bad "60 instances: took ${took}s"; fi

fleet 7
printf 'rev-x\n1\n' > "$ROLLOUT"
out=$(sh "$RESTART" "$WORK/p.lock" "$ROLLOUT" 2>&1); rc=$?
is "rollout: exits 0" "$rc" "0"
if restarted 1; then bad "rollout: restarted an instance already on this build"; else ok "rollout: skips an instance already on this build"; fi
if restarted 0 && restarted 2 && restarted 3 && restarted 4 && restarted 5 && restarted 6; then ok "rollout: restarts the others"; else bad "rollout: skipped an instance it had not done"; fi
is "rollout: records each instance it restarted" "$(tail -n +2 "$ROLLOUT" | sort | tr '\n' ' ')" "0 1 2 3 4 5 6 "

fleet 0
printf 'rev-x\n' > "$ROLLOUT"
out=$(sh "$RESTART" "$WORK/p.lock" "$ROLLOUT" 2>&1); rc=$?
is "rollout: a cold start records every instance it started" "$(tail -n +2 "$ROLLOUT" | sort | tr '\n' ' ')" "0 1 2 3 4 5 6 "
clear_logs
out=$(sh "$RESTART" "$WORK/p.lock" "$ROLLOUT" 2>&1); rc=$?
is "rollout: a re-run after a cold start restarts nothing" "$(grep -c '^restart ' "$PM2_LOG")" "0"
rm -f "$ROLLOUT"

fleet 7
printf 'rev-x\n' > "$ROLLOUT"
out=$(PM2_CRASH=1 sh "$RESTART" "$WORK/p.lock" "$ROLLOUT" 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then ok "crash: an instance that dies after starting fails the restart"; else bad "crash: a crashed instance counted as started"; fi
case "$out" in *"instance 1 did not stay up"*) ok "crash: the failure names the instance" ;; *) bad "crash: the failure does not name the instance" ;; esac
case "$out" in *"batch 1/3 failed"*) ok "crash: the failure names the batch" ;; *) bad "crash: the failure does not name the batch" ;; esac
if restarted 3 || restarted 4 || restarted 5 || restarted 6; then bad "crash: went on to the next batch"; else ok "crash: stops before the next batch"; fi
if grep -q '^save$' "$PM2_LOG"; then bad "crash: still ran pm2 save"; else ok "crash: does not save the process list"; fi
is "crash: the batch-mates that stayed up are recorded as done, the crashed one is not" "$(tail -n +2 "$ROLLOUT" | sort | tr '\n' ' ')" "0 2 "
rm -f "$ROLLOUT"

fleet 7
out=$(PM2_RESTART_FAIL=2 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then ok "failed restart: a pm2 restart that exits non-zero fails the batch"; else bad "failed restart: exit status was ignored"; fi
case "$out" in *"instance 2: pm2 restart exited 1"*) ok "failed restart: the failure names the instance" ;; *) bad "failed restart: the failure does not name the instance" ;; esac
if restarted 3 || restarted 4 || restarted 5 || restarted 6; then bad "failed restart: went on to the next batch"; else ok "failed restart: stops before the next batch"; fi

fleet 7
out=$(PM2_NOOP_RESTART=1 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then ok "no-op restart: an instance pm2 never restarted does not count as started"; else bad "no-op restart: counted the old process as started"; fi
if restarted 3 || restarted 4 || restarted 5 || restarted 6; then bad "no-op restart: went on to the next batch"; else ok "no-op restart: stops before the next batch"; fi

fleet 7
out=$(BADBOT_RESTART_CONCURRENCY=0 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then ok "bad knob: a concurrency of 0 is refused"; else bad "bad knob: a concurrency of 0 was accepted"; fi
is "bad knob: pm2 was never touched" "$(grep -c . "$PM2_LOG")" "0"
out=$(BADBOT_START_SETTLE=soon sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then ok "bad knob: a settle window that is not a number is refused"; else bad "bad knob: a non-numeric settle window was accepted"; fi

fleet 0                                      # cold start that fails
out=$(FAIL_START=1 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then ok "failed cold start is reported as a failure"; else bad "failed cold start exited 0"; fi
if grep -q '^save$' "$PM2_LOG"; then bad "failed cold start still ran pm2 save (would clobber dump.pm2)"; else ok "failed cold start does not clobber dump.pm2"; fi

fleet 0
out=$(PM2_CRASH=0 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then ok "cold start: a first instance that does not stay up fails it"; else bad "cold start: a crashed instance counted as started"; fi
if grep -q '^scale ' "$PM2_LOG"; then bad "cold start: started more after the first instance failed"; else ok "cold start: starts nothing after a failed first instance"; fi
if grep -q '^save$' "$PM2_LOG"; then bad "cold start: saved after an instance failed"; else ok "cold start: does not save after an instance failed"; fi

fleet 0
out=$(BADBOT_INSTANCES=10 PM2_CRASH=5 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then ok "cold start: a batch with an instance that does not stay up fails it"; else bad "cold start: a failed batch counted as started"; fi
is "cold start: the scale-up stops at the failed batch" "$(grep '^scale ' "$PM2_LOG" | tr '\n' ' ')" "scale 4 scale 7 "
if grep -q '^save$' "$PM2_LOG"; then bad "cold start: saved after a batch failed"; else ok "cold start: does not save after a batch failed"; fi

fleet 0
out=$(PM2_NOOP_SCALE=1 sh "$RESTART" "$WORK/p.lock" 2>&1); rc=$?
if [ "$rc" -ne 0 ]; then ok "cold start: a pm2 scale that starts nothing fails it"; else bad "cold start: a scale that started nothing counted as started"; fi

echo
echo "$PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
