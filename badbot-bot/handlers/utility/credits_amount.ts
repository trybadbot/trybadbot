// Amount parsing and tax arithmetic for credit transfers. Pure and dependency-free, so the money
// arithmetic can be exercised without a gateway client or a database.

/**
 * The largest representable balance, NOT a policy cap on transfers.
 *
 * There is deliberately no maximum transfer amount: what a user may send is bounded by what they
 * actually hold, and the conditional debit in credits_transfer.ts enforces that atomically.
 * `users.credits` is int8 (BigInt in both Prisma schemas), but balances are carried as JS numbers,
 * which are exact only up to 2^53 - 1 — past that, arithmetic on a balance silently rounds. So this
 * is Number.MAX_SAFE_INTEGER rather than the int8 maximum, and must stay in step with MAX_CREDITS in
 * badbot-api's validations/creditsApi.ts.
 */
export const MAX_CREDITS = Number.MAX_SAFE_INTEGER;

/** Fee taken from a transfer. Unchanged from the pre-suffix implementation. */
export const TAX_RATE = 5 / 100;
/** The recipient's share in whole percent, for exact integer arithmetic. 100 - 5. */
const TAX_PERCENT_KEPT = 95;

const SUFFIX_SCALE: Record<string, number> = { k: 1_000, m: 1_000_000, b: 1_000_000_000 };

// Any Unicode decimal digit that is not ASCII 0-9: Arabic-Indic ٠-٩, Extended Arabic-Indic ۰-۹,
// Devanagari, fullwidth ０-９ and every other Nd. This has to run against the token the user actually
// typed — the `args` getter in base/bot.ts pipes content through parseArabic(), which rewrites the
// first two families into ASCII, so an amount read from `msg.args` has already been normalised into
// something this check can no longer see.
const NON_ASCII_DIGIT = /[^\P{Nd}0-9]/u;

const AMOUNT = /^([0-9]+)([kmb])?$/i;

export type AmountRejection = 'not_ascii' | 'malformed' | 'out_of_range';
export type AmountResult = { ok: true; value: number } | { ok: false; reason: AmountRejection };

export function parseTransferAmount(raw: unknown): AmountResult {
	if (typeof raw !== 'string' && typeof raw !== 'number') return { ok: false, reason: 'malformed' };
	const token = String(raw).trim();

	if (NON_ASCII_DIGIT.test(token)) return { ok: false, reason: 'not_ascii' };

	const match = AMOUNT.exec(token);
	if (!match) return { ok: false, reason: 'malformed' };

	// MAX_CREDITS has 16 digits; anything much longer is out of range without parsing it. The bound
	// only keeps an absurd token from building a huge BigInt — the range check below is the real one.
	if (match[1].length > 20) return { ok: false, reason: 'out_of_range' };

	// In BigInt so the suffix multiplication is exact: in Number, `9007199254740993` already reads as
	// ...992, and a product past 2^53 can round onto a value that looks in range.
	const value = BigInt(match[1]) * BigInt(match[2] ? SUFFIX_SCALE[match[2].toLowerCase()] : 1);
	if (value < 1n || value > BigInt(MAX_CREDITS)) {
		return { ok: false, reason: 'out_of_range' };
	}

	return { ok: true, value: Number(value) };
}

/**
 * What the recipient receives when the sender is charged `gross`: floor(gross * 95 / 100), at least 1.
 *
 * Integer arithmetic, not `gross - gross * TAX_RATE`: 0.05 has no exact binary form, and once gross
 * is in the trillions the rounding in that product can move the floor by one credit.
 */
export function netForGross(gross: number): number {
	const net = (BigInt(gross) * BigInt(TAX_PERCENT_KEPT)) / 100n;
	return Math.max(1, Number(net));
}

/**
 * The smallest charge to the sender that delivers exactly `net` to the recipient.
 *
 * netForGross(g) = floor(95g / 100), so the smallest g reaching `net` is ceil(100 * net / 95), done in
 * BigInt so it is exact at any size. The earlier float estimate stepped one unit at a time to the
 * answer, which never terminates above 2^53, where `gross++` no longer changes the number. A result
 * past MAX_CREDITS is returned as is; the caller refuses it as more than anyone can hold.
 */
export function grossForNet(net: number): number {
	// netForGross never pays out less than 1, so a single credit delivers 1.
	if (net <= 1) return 1;
	const exact = (BigInt(net) * 100n + BigInt(TAX_PERCENT_KEPT) - 1n) / BigInt(TAX_PERCENT_KEPT);
	return Number(exact);
}

/**
 * Mirrors the `args` getter in base/bot.ts minus its parseArabic() call, so index 2 is the amount as
 * typed. Used only for the amount — every other argument is fine to read normalised.
 */
export function rawArgs(content: unknown): string[] {
	return String(content ?? '')
		.replace(/\s+/g, ' ')
		.split(/\s+/);
}

/** `with tax` sitting immediately after the amount inverts who absorbs the fee. Message path only. */
export function hasWithTaxFlag(args: string[]): boolean {
	return String(args[3] || '').toLowerCase() === 'with' && String(args[4] || '').toLowerCase() === 'tax';
}

/** Structurally enough of a message or an interaction to read a transfer out of, and nothing more. */
export interface TransferInput {
	interactionCommand?: boolean;
	content?: unknown;
	args?: string[];
	getOption?: (name: string) => unknown;
}

export interface TransferRequest {
	/** Exactly as the user typed it, never normalised, so parseTransferAmount can still refuse it. */
	amount: string;
	withTax: boolean;
	/** null when none was given — the caller owns the localised default. */
	reason: string | null;
}

/**
 * The two invocation paths carry the same transfer differently, so each is read the way it is
 * actually structured: a slash command by option name, a prefix command by argument position.
 *
 * The slash options must NOT be read out of the synthesised content string. Discord omits every
 * field the user left blank, so nothing past the amount sits at a fixed index, and a boolean
 * flattened into text is indistinguishable from a comment that happens to begin with that word.
 *
 * Returns null when no amount was supplied at all, which is the caller's cue to show a balance
 * rather than to refuse an amount.
 */
export function resolveTransferRequest(msg: TransferInput): TransferRequest | null {
	if (msg.interactionCommand) {
		const amount = msg.getOption?.('amount');
		// Type 3 gives a string. An older client that still has the integer registration cached sends a
		// number, which is the same figure once stringified — but never a k/m/b suffix.
		if (typeof amount !== 'string' && typeof amount !== 'number') return null;
		const token = String(amount).trim();
		if (!token) return null;

		const comment = msg.getOption?.('comment');
		const reason = typeof comment === 'string' ? comment.trim() : '';

		return {
			amount: token,
			// Type 5 gives a real boolean. Compared by identity so an unsupplied option and a supplied
			// `false` land in the same place, and no truthy string can turn the fee around.
			withTax: msg.getOption?.('with_tax') === true,
			reason: reason || null,
		};
	}

	// Read from raw content and not from args: the args getter runs parseArabic(), which rewrites ٠-٩
	// and ۰-۹ into ASCII, so an amount taken from there has already been normalised and the non-ASCII
	// digits parseTransferAmount has to refuse would arrive looking like ordinary ones.
	const amount = rawArgs(msg.content)[2];
	if (!amount) return null;

	const args = msg.args || [];
	const withTax = hasWithTaxFlag(args);
	return {
		amount,
		withTax,
		// `with tax` consumes two argument slots before the reason begins.
		reason: args.filter((_v, i) => i >= (withTax ? 5 : 3)).join(' ') || null,
	};
}
