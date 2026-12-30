# Deployment guide

[Back to the BadBot Bot README](../README.md)

Server names, the Kubernetes deployment names and `/home/probot/probot-bot` are the names of the live
infrastructure. They did not change in the rebrand, see
[Names that have not moved](../../README.md#names-that-have-not-moved).

## Where each bot runs

1. Public Bot: Run using pm2 on `probot-prod-01` to `probot-prod-06` (total 6) servers.
2. Prime Bot: Bot ID #2 runs all the prime subscriptions on the `probot-prime` server
3. Premium Bots: Unique bot id for each premium bot subscription. Runs on the `probot-premiums` server.
4. Staging Bot: Runs on the `probot-staging` server for the staging environment.

## Deploying each bot

1. Merge all changes to `main` branch. No CI/CD will take place at this point.
2. Merge `main` to `staging` to deploy to `staging` server and validate your changes.
3. Prime has no deploy branch: run the `Docker Build and k8s Deploy` workflow on `main` with `prime` checked. Generally its a quick deployment.
4. Merge `main` to `premiums` branch to deploy to premiums server. Can take up to an hour. The github action job will finish after launching the deployment script under `.github/scripts/restart-premium-bots.sh` script. You can monitor the progress in `/tmp/restart-premium-bots.log` file.
5. Merge `main` to `public` branch to deploy to all 6 public bot servers. The servers are deployed side by side, and each restarts its bot processes in batches of up to 10 (`BADBOT_RESTART_CONCURRENCY`): a batch must come online as new processes and stay up for 20 seconds (`BADBOT_START_SETTLE`) before the next one starts, so a server takes a few minutes. The job streams the progress (it is also in `/tmp/restart-public-bots.log` on the server), and a server stops at the first batch that does not stay up, leaving its remaining processes untouched while the other servers carry on. Re-running the same commit resumes where it stopped: processes already restarted onto that build are skipped. The deploy does not pace Discord connections: the sharder (`startShards.js`) does. It lets each server start at most `GATEWAY_START_WINDOW` shards at a time (8 by default, never two in one bot process), each holding its slot until the bot reports that shard READY, so a cold start goes as fast as the servers bring shards up and no faster; `redis-cli SET gateway:start_window <n>` changes the window while it runs. It grants nothing without a fresh report of Discord's own `session_start_limit`, which one bot process writes once a minute, and leaves `GATEWAY_IDENTIFY_RESERVE` of it unspent (2% of the total, at least 100, when unset), because Discord resets the bot token when that limit runs out; it also caps its own grants per 24 hours (`GATEWAY_IDENTIFY_LIMIT_24H`, three full restarts of the fleet when unset). A deploy can finish green while the sharder holds starts; watch its once-a-minute `Identify budget:` and `Starts:` lines.

   **The sharder runs in Kubernetes (`prod/probot-bot-public-sharder`), not on these servers, and no merge to `public` changes it.** Only the `Docker Build and k8s Deploy` workflow run on `main` with `public-sharder` checked does; restarting the pod keeps the image it already had. Deploy it before the bots whenever both change: a new sharder holds every start until a bot running the same build reports, while new bots under an old sharder get its old pacing. Its first log lines must include `Topology:`, `Start window:` and `Identify budget:`; a sharder that prints none of them is running an old image.

## Bringing the public bot back after a token reset

1. Put the new token in the `premium` row with `n = 1` (n = 1 and 2 are stored in plain text). Check what Discord will allow with it: `curl -s -H "Authorization: Bot $TOKEN" https://discord.com/api/v10/gateway/bot`. If `session_start_limit.remaining` is below the shard count plus the reserve, the fleet cannot come back in full until `reset_after` has passed, and the sharder will hold starts until then.
2. Deploy the sharder (see above) and check its first log lines.
3. Merge `main` into `public`. Every process boots with the token from the database; within a minute one of them reports Discord's count and the sharder starts granting.
4. Watch the sharder's `Starts:` line next to the hosts' CPU and inbound traffic in Grafana. While CPU stays under about 60% and inbound under about 300 Mbit/s per host, raise the window a step at a time (`redis-cli SET gateway:start_window 12`, then 16). Lower it the same way if either climbs, and `redis-cli DEL gateway:start_window` returns to `GATEWAY_START_WINDOW`.

**Note**: You can always merge with `[skip ci]` in the commit message to skip deployment process.
