#!/usr/bin/sh
if [ -z "$1" ]; then
    echo "USAGE: $0 <Lock file path>"
    exit 1
fi

LOCKFILE="$1"

# The deploy lock is the kernel flock on FD 9, inherited from the workflow. The kernel
# releases it when this process exits, however it exits, so no trap is needed. Never
# delete the lock file: a re-created file is a different inode, and a second deploy
# would then lock that one and run alongside this restart.
printf 'pid=%s\nphase=rolling-restart\nstarted_at=%s\n' "$$" "$(date -u +%FT%TZ)" > "$LOCKFILE"

# Close FD 9 for every child, so that killing this script frees the lock at once
# instead of leaving it with an orphaned child.
{
    echo "Searching for premium bot services..."

    SERVICES=$(systemctl list-units --full -all --no-legend --plain | grep -oE '^premium[0-9]+\.service')

    if [ -z "$SERVICES" ]; then
        echo "No premium bot services found running!"
        exit 1
    else
        echo "Found services to restart:"
        count=1
        total=$(echo "$SERVICES" | wc -w)
        for service in $SERVICES; do
            echo "--------------------------------"
            echo "Restarting $count/$total: $service..."
            sudo systemctl restart $service
            sleep 3
            echo "Done."
            count=$((count + 1))
        done
    fi

    echo "Rolling restart complete."
} 9>&-
