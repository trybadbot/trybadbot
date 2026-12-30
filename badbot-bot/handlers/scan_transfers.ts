// Transfer-pattern half of ##user scan, kept free of Prisma and the gateway so it can run on fixture data.

export type ScanTx = { from: string; to: string; credits: number; time: Date | string };

type Account = { id: string; at: number };

const LARGE_TOTAL = 5_000_000;
const ALT_WINDOW_MS = 10 * 60 * 1000;
// Keeps the reply under Discord's 2000-character message limit.
const MAX_LISTED = 10;
const DISCORD_EPOCH = 1420070400000n;

const snowflakeTime = (id: string): number | null =>
	/^\d{17,20}$/.test(id) ? Number((BigInt(id) >> 22n) + DISCORD_EPOCH) : null;

const totalsBy = (txs: ScanTx[], key: 'from' | 'to'): Map<string, number> => {
	const totals = new Map<string, number>();
	for (const tx of txs) totals.set(tx[key], (totals.get(tx[key]) ?? 0) + Number(tx.credits));
	return totals;
};

// Largest group of accounts created within ALT_WINDOW_MS of each other; even two is rare by chance.
const creationCluster = (ids: string[]): Account[] => {
	const accounts = ids
		.map((id) => ({ id, at: snowflakeTime(id) }))
		.filter((a): a is Account => a.at !== null)
		.sort((a, b) => a.at - b.at);

	let best: Account[] = [];
	for (let start = 0, end = 0; end < accounts.length; end++) {
		while (accounts[end].at - accounts[start].at > ALT_WINDOW_MS) start++;
		if (end - start + 1 > best.length) best = accounts.slice(start, end + 1);
	}
	return best.length >= 2 ? best : [];
};

const outgoingVerdict = (outgoing: ScanTx[], now: number): string => {
	if (!outgoing.length) return '**🧾 Suspicion Level:** No outgoing transfers.';

	const totalSent = outgoing.reduce((sum, tx) => sum + Number(tx.credits), 0);
	const suspiciousCount = [...totalsBy(outgoing, 'to').values()].filter((total) => total >= LARGE_TOTAL).length;
	const oneHourAgo = now - 60 * 60 * 1000;
	const recentTransfers = outgoing.filter((tx) => new Date(tx.time).getTime() >= oneHourAgo).length;

	let message: string;
	if (suspiciousCount >= 25) {
		message = `**🔴 Suspicion Level: VERY HIGH**
↳ ${suspiciousCount} users received 5M+ credits
↳ Strong abuse pattern — mass distribution detected.`;
	} else if (suspiciousCount >= 10) {
		message = `**🟠 Suspicion Level: MEDIUM-HIGH**
↳ ${suspiciousCount} users received 5M+ credits
↳ Wide spread — possible farm system.`;
	} else if (suspiciousCount >= 5) {
		message = `**🟡 Suspicion Level: MEDIUM**
↳ ${suspiciousCount} users received 5M+ credits
↳ Repetitive distribution behavior detected.`;
	} else if (totalSent >= 70_000) {
		message = `**🔴 Suspicion Level: HIGH**
↳ ${totalSent.toLocaleString()} credits sent
↳ Massive credit transfer — needs investigation.`;
	} else if (totalSent >= 40_000) {
		message = `**🟠 Suspicion Level: MEDIUM**
↳ ${totalSent.toLocaleString()} credits sent
↳ Notable transfer volume.`;
	} else if (totalSent >= 20_000) {
		message = `**🟡 Suspicion Level: LOW-MEDIUM**
↳ ${totalSent.toLocaleString()} credits sent
↳ Slightly above normal behavior.`;
	} else {
		message = `**✅ Suspicion Level: LOW**
↳ Normal credit behavior.`;
	}

	if (recentTransfers >= 5) {
		message += `\n⏱️ **Suspicious Timing:** ${recentTransfers} transfers in the last hour — potential spam activity.`;
	}
	return message;
};

const incomingVerdict = (incoming: ScanTx[]): string => {
	const senders = totalsBy(incoming, 'from');
	const large = [...senders.values()].filter((total) => total >= LARGE_TOTAL);
	let message = large.length
		? `**📥 Incoming:** ${large.length} users sent 5M+ (${large.reduce((a, b) => a + b, 0).toLocaleString()} credits total)`
		: '**📥 Incoming:** No 5M+ senders.';

	const cluster = creationCluster([...senders.keys()]);
	if (cluster.length) {
		const day = new Date(cluster[0].at).toISOString().slice(0, 10);
		// Backticks, not <@id>: a mention in the reply would ping every account listed.
		const listed = cluster.slice(0, MAX_LISTED).map((a) => `\`${a.id}\``).join(', ');
		const more = cluster.length > MAX_LISTED ? ` +${cluster.length - MAX_LISTED} more` : '';
		message += `\n🚩 **Possible alts:** ${cluster.length} senders' accounts were created within 10 minutes of each other (${day})
↳ ${listed}${more}`;
	}
	return message;
};

export function analyzeTransfers(outgoing: ScanTx[], incoming: ScanTx[], now = Date.now()): string {
	// Old staff balance edits left self-transfer rows; they are neither a receiver nor a sender.
	const notSelf = (tx: ScanTx) => tx.from !== tx.to;
	return `${outgoingVerdict(outgoing.filter(notSelf), now)}\n${incomingVerdict(incoming.filter(notSelf))}`;
}
