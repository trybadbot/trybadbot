// Interim migration (2026-08-17): encrypt plaintext Tier-2 tokens with the CURRENT key
// (whatever base/config resolves — as of today, the fallback key shared with the API).
//
// - Only touches rows n > 2 whose token is NOT already a v1: envelope.
//   n=1 / n=2 are plaintext BY DESIGN and are never selected.
// - Roundtrip-verifies (encrypt -> decrypt -> compare) in memory before writing.
// - Idempotent: encrypted rows are skipped, so re-running is safe.
// - Never prints a token value.
//
// Usage (from /home/probot/probot-bot so .env is picked up):
//   node scripts/encrypt_plaintext_tokens.js           # dry run, no writes
//   node scripts/encrypt_plaintext_tokens.js --apply   # write changes
const { database } = require('../dist/base/prisma');
const { encryptToken, decryptToken } = require('../dist/base/token_crypto');

(async () => {
    const apply = process.argv.includes('--apply');

    const rows = await database.premium.findMany({
        where: { n: { gt: 2 }, token: { not: null } },
        select: { n: true, token: true, end: true },
        orderBy: { n: 'asc' },
    });

    const now = new Date();
    const plaintext = rows.filter(r => !r.token.startsWith('v1:'));
    const activePlaintext = plaintext.filter(r => r.end && new Date(r.end) > now);
    console.log(`token rows (n>2): ${rows.length}`);
    console.log(`already encrypted: ${rows.length - plaintext.length}`);
    console.log(`plaintext to encrypt: ${plaintext.length} (${activePlaintext.length} with active subscription)`);

    let done = 0, failed = 0;
    const failedNs = [];
    for (const row of plaintext) {
        try {
            const envelope = encryptToken(row.token);
            if (decryptToken(envelope) !== row.token) throw new Error('roundtrip mismatch');
            if (apply) {
                await database.premium.update({ where: { n: row.n }, data: { token: envelope } });
            }
            done++;
        } catch (e) {
            failed++;
            failedNs.push(row.n);
            console.error(`premium#${row.n}: ${e.message}`);
        }
    }

    console.log(`${apply ? 'ENCRYPTED' : 'DRY RUN - would encrypt'}: ${done}, failed: ${failed}`);
    if (failedNs.length) console.log(`failed rows: ${failedNs.join(',')}`);

    if (apply) {
        // Post-write verification: read back and decrypt every row we touched.
        const check = await database.premium.findMany({
            where: { n: { gt: 2 }, token: { not: null } },
            select: { n: true, token: true },
        });
        let stillPlain = 0, badDecrypt = 0;
        for (const row of check) {
            if (!row.token.startsWith('v1:')) { stillPlain++; continue; }
            try { decryptToken(row.token); } catch { badDecrypt++; console.error(`premium#${row.n}: POST-CHECK decrypt failed`); }
        }
        console.log(`post-check: still plaintext: ${stillPlain}, undecryptable envelopes: ${badDecrypt}`);
    }
    process.exit(failed ? 1 : 0);
})();
