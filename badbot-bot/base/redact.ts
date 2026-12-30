// Strips bot tokens out of anything headed for a log.
//
// This exists because the Eris fork puts the credential in an Error message: on gateway close 4004 it
// emits `new Error(`Invalid token: ${this._token}`)` (node_modules/eris/lib/gateway/Shard.js:2540),
// which the client re-emits to `bot.on("error")`. Logging that object verbatim writes a live customer
// bot token into the log stream, defeating the at-rest encryption entirely.
//
// Two layers: the exact in-memory token (cheap, exact), and a shape match for anything token-like that
// arrives from somewhere we did not anticipate.
const DISCORD_TOKEN_SHAPE = /[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{27,}/g;

export function redactSecrets(input: unknown, ...exact: Array<string | null | undefined>): string {
	let text: string;
	if (input instanceof Error) text = `${input.message}\n${input.stack ?? ''}`;
	else if (typeof input === 'string') text = input;
	else {
		try {
			text = JSON.stringify(input) ?? String(input);
		} catch {
			text = String(input);
		}
	}

	for (const secret of exact) {
		if (!secret) continue;
		// The stored form carries a "Bot " prefix; redact the bare token too.
		const bare = secret.startsWith('Bot ') ? secret.slice(4) : secret;
		if (bare.length < 8) continue;
		text = text.split(bare).join('[REDACTED]');
	}

	return text.replace(DISCORD_TOKEN_SHAPE, '[REDACTED]');
}
