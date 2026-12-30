import { NextFunction, Request, Response } from "express";

/**
 * Guild entitlement gate.
 *
 * `botnumber` is the flavour serving this guild: 1 = public/free, 2 = Prime, >2 = a dedicated Tier 2
 * bot. The bot gates the same features with `if (result.botnumber === 1) return;`
 * (handlers/modules/tickets.ts, handlers/modules/tempvoice.ts) — this must agree with it.
 *
 * The tier-1 branch used to read `botnumber < 1`, which can never be true: `botnumber` is
 * `Int @default(1)` and NOT NULL on the guild row, so it is never below 1. Every route behind
 * `isPremium(1)` — ticket panels, ticket stats, ticket logs, temp channels — was therefore completely
 * ungated and reachable by any administrator of a free guild, even though the bot refuses the same
 * feature inside Discord. The tier-2 branch had the matching off-by-one, admitting Prime to a check
 * whose message says Tier 2.
 */
export function isPremium(tier: number) {
    return (_req: Request, res: Response, next: NextFunction) => {
        // Fail closed. A missing or unparseable serverSettings.botnumber must read as "free", not slip
        // through: `undefined < 2` is false, so an absent value used to satisfy every comparison here.
        const raw = Number(res.locals.serverSettings?.botnumber);
        const botnumber = Number.isFinite(raw) ? raw : 1;

        if (tier >= 2 && botnumber <= 2) {
            return res.status(400).json({ error: "This feature requires Premium Tier 2." });
        }

        if (tier >= 1 && botnumber < 2) {
            return res.status(400).json({ error: "This feature requires Premium." });
        }

        return next();
    };
}
