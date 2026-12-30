import http from 'http';
import https from 'https';
import { randomUUID } from 'crypto';
import fetch from 'node-fetch';
import Logger from '@ayanaware/logger';
import config from '../base/config';

const logger = Logger.get('CardRequest');

// The API renders rank/profile cards behind several third-party CDNs. It bounds each of its own
// steps, so this only needs to be above its realistic worst case — and far below the 15 minute
// follow-up window, because a card that never arrives leaves the interaction stuck on "thinking".
export const CARD_REQUEST_TIMEOUT_MS = 15000;

export type CardResult = { buffer: Buffer; ms: number; status: number; requestId: string; phases: string };

type Marks = { socket?: number; dns?: number; tcp?: number; tls?: number; headers?: number; body?: number };

/**
 * A timeout that only says "15000ms elapsed" cannot tell a DNS stall from a dead TCP connect from an
 * API that accepted the socket and never answered — which are three different incidents. Record the
 * transport milestones so the failure log names the phase that actually blocked.
 */
function timedAgent(url: string, marks: Marks) {
	const Base: any = url.startsWith('https:') ? https.Agent : http.Agent;
	const agent = new Base({ keepAlive: true });
	const createConnection = agent.createConnection.bind(agent);
	agent.createConnection = (options: any, callback: any) => {
		marks.socket = Date.now();
		const socket = createConnection(options, callback);
		socket.once('lookup', () => { marks.dns = Date.now(); });
		socket.once('connect', () => { marks.tcp = Date.now(); });
		socket.once('secureConnect', () => { marks.tls = Date.now(); });
		return socket;
	};
	return agent;
}

function describePhases(startedAt: number, marks: Marks) {
	const since = (from?: number, to?: number) => (from && to ? `${to - from}ms` : null);
	const parts: string[] = [];

	if (!marks.socket) parts.push('conn=reused');
	else {
		parts.push(`queue=${marks.socket - startedAt}ms`);
		const connectFrom = marks.dns || marks.socket;
		if (marks.dns) parts.push(`dns=${marks.dns - marks.socket}ms`);
		if (marks.tcp) parts.push(`tcp=${marks.tcp - connectFrom}ms`);
		if (marks.tls && marks.tcp) parts.push(`tls=${marks.tls - marks.tcp}ms`);
	}

	const connected = marks.tls || marks.tcp || marks.socket || startedAt;
	if (marks.headers) parts.push(`ttfb=${marks.headers - connected}ms`);
	const bodyMs = since(marks.headers, marks.body);
	if (bodyMs) parts.push(`body=${bodyMs}`);
	parts.push(`total=${(marks.body || marks.headers || Date.now()) - startedAt}ms`);
	return parts.join(' ');
}

/**
 * node-fetch puts the full request URL in its error messages, so if API_URL ever carries userinfo
 * those credentials end up in the log line below. Strip it before anything is written.
 */
const redactUrl = (value: unknown) => String(value).replace(/\/\/[^/@\s]+:[^/@\s]+@/g, '//***:***@');

/** Names the furthest transport milestone reached, so a stall is attributable without API logs. */
function stalledPhase(marks: Marks) {
	if (marks.headers) return 'reading-body';
	if (marks.tls || marks.tcp) return 'awaiting-api-response';
	if (marks.dns) return 'tcp-connect';
	if (marks.socket) return 'dns-lookup';
	return 'socket-open';
}

/**
 * Fetches a rendered card from the API. Never hangs: the request, the body read and a non-image
 * response all resolve into a thrown error the caller can turn into a user-visible reply.
 */
export async function fetchCard(
	path: string,
	query: Record<string, string | undefined | null>,
	timeoutMs: number = CARD_REQUEST_TIMEOUT_MS,
): Promise<CardResult> {
	// URLSearchParams, not encodeURI: names may contain & # + = and the avatar/icon values are full
	// URLs that already carry their own query string.
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);

	const url = `${config.API_URL}${path}?${params.toString()}`;
	const requestId = randomUUID();
	const marks: Marks = {};
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	const startedAt = Date.now();

	try {
		const response = await fetch(url, {
			signal: controller.signal as any,
			agent: timedAgent(url, marks) as any,
			headers: { 'x-api-token': config.BOT_API_TOKEN, 'x-request-id': requestId },
		});
		marks.headers = Date.now();

		if (!response.ok) throw new Error(`api responded ${response.status}`);

		const contentType = response.headers.get('content-type') || '';
		if (!contentType.startsWith('image/')) throw new Error(`api returned ${contentType || 'no content-type'}, expected an image`);

		const buffer = await response.buffer();
		marks.body = Date.now();
		if (!buffer.length) throw new Error('api returned an empty image');

		return { buffer, ms: Date.now() - startedAt, status: response.status, requestId, phases: describePhases(startedAt, marks) };
	} catch (err: any) {
		const aborted = err?.name === 'AbortError';
		const reason = redactUrl(aborted ? `timed out after ${timeoutMs}ms stalled_at=${stalledPhase(marks)}` : err?.message || String(err));
		logger.warn(`[cards] ${path} failed rid=${requestId} ${describePhases(startedAt, marks)} reason=${reason}`);
		throw new Error(reason);
	} finally {
		clearTimeout(timer);
	}
}
