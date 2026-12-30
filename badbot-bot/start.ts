import path from "path";

import fs from "fs";
import { exec, ExecException } from 'child_process';
import Logger from '@ayanaware/logger';
import { database } from './base/prisma';
import config from './base/config';

const logger = Logger.get();

const unitPath = (id: string) => `/etc/systemd/system/premium${id}.service`;

const run = (cmd: string, id: string) => {
    exec(cmd, function (error: ExecException | null, stdout: string, stderr: string) {
        logger.info(`stdout: ${stdout}`, `bot#${id}`);
        if (stderr) logger.error(`stderr: ${stderr}`, `bot#${id}`);
        if (error !== null) {
            logger.error(`exec error: ${error}`, `bot#${id}`);
        }
    });
};

const ensureUnitFile = (id: string) => {
    if (fs.existsSync(unitPath(id))) return;

    logger.info("Creating service file for premium " + id);
    fs.writeFileSync(unitPath(id), `[Unit]
Description=Premium${id}
After=network.target

[Service]
Environment=name=premium${id}
Type=simple
User=root
WorkingDirectory=${require.main?.filename ? path.dirname(require.main?.filename) : "/home/bot/dist"}
ExecStart=/usr/bin/node --max-old-space-size=${["1679", "2"].includes(id) ? "10240" : "1240"} ${require.main?.filename ? path.dirname(require.main?.filename) : "/home/bot/dist"}/index.js
Restart=on-failure

[Install]
WantedBy=multi-user.target`);
};

// `restart_premium` is a reconcile signal rather than a start signal: link, token rotation, renewal,
// unlink, expiry and revoke all publish it, and the row decides which of those actually happened.
// Idempotent by design — publishing twice converges to the same state.
// `force` starts the unit regardless of what the row says. Operators need it: `##bot rs2` prompts
// "subscription is expired … restart anyway?" and must honour a yes, which a pure reconcile would
// invert into deleting the unit while reporting a restart.
// Returns false when the row could not be read, so callers can retry rather than assume teardown ran.
const reconcile = async (num: string | number | undefined, opts: { force?: boolean } = {}): Promise<boolean> => {
    const parsed = Number(num);
    // Every shell string below is built from `id`, never from `num`, so nothing but digits can reach
    // exec() no matter what the pub/sub payload contained.
    if (num === undefined || num === null || String(num).trim() === "" || !Number.isInteger(parsed) || parsed <= 0) {
        logger.info(`Can't reconcile ${num}`);
        return false;
    }
    const id = String(parsed);

    // Without systemd there are no unit files to write and no systemctl to call — each process
    // supervises itself and boots from the restart_premium naming it (see pubsub). Returning true
    // keeps check_end's teardown-before-release flow working instead of retrying forever.
    if (config.premiumSupervisor !== "systemd") {
        logger.info(`reconcile(${id}) is a no-op here: PREMIUM_SUPERVISOR=none, so premium${id} supervises itself.`, `bot#${id}`);
        return true;
    }

    const startUnit = () => {
        ensureUnitFile(id);
        // enable so the unit comes back after a host reboot
        run(`systemctl stop premium${id}; systemctl reset-failed premium${id}; systemctl enable premium${id}; systemctl start premium${id}`, id);
    };

    if (opts.force) {
        logger.info(`Force-starting premium${id} regardless of subscription state`, `bot#${id}`);
        startUnit();
        return true;
    }

    try {
        const row = await database.premium.findUnique({ where: { n: parsed } });
        const shouldRun = Boolean(row?.token) && Boolean(row?.end) && new Date(row!.end!) > new Date();

        if (shouldRun) {
            startUnit();
        } else {
            logger.info(`No linked token or active subscription — tearing down premium${id}`, `bot#${id}`);
            run(`systemctl stop premium${id}; systemctl disable premium${id}; rm -f ${unitPath(id)}; systemctl daemon-reload`, id);
        }
        return true;
    } catch (err) {
        logger.error(`reconcile failed for premium${id}: ${err}`, `bot#${id}`);
        return false;
    }
};


if (process.env.num) reconcile(process.env.num);

export default reconcile;
