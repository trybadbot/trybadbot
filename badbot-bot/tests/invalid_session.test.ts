import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { once } from 'events';
import Eris from 'eris';

import { guardInvalidSession } from '../base/invalid_session';

// ws is Eris' own dependency, not ours: resolve it from Eris so the fake gateway speaks through the same version.
const { WebSocketServer } = require(require.resolve('ws', { paths: [path.dirname(require.resolve('eris'))] }));

type Reconnect = { reconnect?: boolean | 'auto' } | undefined;

// A stand-in for Eris' Shard with the three things the guard touches: onPacket, the session, and disconnect.
function makeShardClass() {
	return class FakeShard {
		id = 7;
		seq = 42;
		sessionID: string | null = 'session';
		resumeURL: string | null = 'wss://resume.example';
		delegated: unknown[] = [];
		disconnects: Reconnect[] = [];

		onPacket(packet: unknown) {
			this.delegated.push(packet);
			return 'original';
		}

		disconnect(options?: { reconnect?: boolean | 'auto' }) {
			this.disconnects.push(options);
		}
	};
}

test('every packet that is not Invalid Session takes the original path untouched', () => {
	const Shard = makeShardClass();
	guardInvalidSession(Shard);
	const shard = new Shard();
	const packet = { op: 0, t: 'READY', s: 1, d: {} };

	assert.equal(shard.onPacket(packet), 'original');
	assert.deepEqual(shard.delegated, [packet]);
	assert.deepEqual(shard.disconnects, []);
	assert.equal(shard.sessionID, 'session');
});

test('Invalid Session is never answered with an Identify: the session is dropped and the shard reconnects', () => {
	const Shard = makeShardClass();
	const seen: boolean[] = [];
	guardInvalidSession(Shard, (_shard, resumable) => seen.push(resumable));
	const shard = new Shard();

	shard.onPacket({ op: 9, d: false });

	assert.deepEqual(shard.delegated, [], 'the original handler, which identifies in place, must not run');
	assert.equal(shard.seq, 0);
	assert.equal(shard.sessionID, null);
	assert.equal(shard.resumeURL, null);
	assert.deepEqual(shard.disconnects, [{ reconnect: 'auto' }]);
	assert.deepEqual(seen, [false]);
});

test('a resumable Invalid Session keeps the session, so the reconnect is a free Resume and not a counted Identify', () => {
	const Shard = makeShardClass();
	const seen: boolean[] = [];
	guardInvalidSession(Shard, (_shard, resumable) => seen.push(resumable));
	const shard = new Shard();

	shard.onPacket({ op: 9, d: true });

	assert.equal(shard.seq, 42);
	assert.equal(shard.sessionID, 'session');
	assert.equal(shard.resumeURL, 'wss://resume.example');
	assert.deepEqual(shard.disconnects, [{ reconnect: 'auto' }]);
	assert.deepEqual(seen, [true]);
});

test('a failing log callback cannot stop the shard from disconnecting', () => {
	const Shard = makeShardClass();
	guardInvalidSession(Shard, () => {
		throw new Error('logger is broken');
	});
	const shard = new Shard();

	assert.throws(() => shard.onPacket({ op: 9, d: false }), /logger is broken/);
	assert.deepEqual(shard.disconnects, [{ reconnect: 'auto' }]);
});

test('installing twice wraps once, and restoring puts the original back', () => {
	const Shard = makeShardClass();
	const original = Shard.prototype.onPacket;

	const restore = guardInvalidSession(Shard);
	const guarded = Shard.prototype.onPacket;
	const restoreAgain = guardInvalidSession(Shard);

	assert.notEqual(guarded, original);
	assert.equal(Shard.prototype.onPacket, guarded, 'the second install must not wrap the wrapper');

	restoreAgain();
	assert.equal(Shard.prototype.onPacket, guarded, 'a no-op install has nothing to restore');

	restore();
	assert.equal(Shard.prototype.onPacket, original);
});

// The behaviour that matters, against the real Eris and a gateway that answers every Identify with
// Invalid Session — what Discord does to an Identify that exceeds its rate limit.
test('a gateway that rejects every Identify is retried through the shard manager, not in a loop', async () => {
	const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
	await once(server, 'listening');

	let identifies = 0;
	server.on('connection', (socket: any) => {
		socket.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 45000, _trace: [] } }));
		socket.on('message', (raw: Buffer) => {
			const packet = JSON.parse(raw.toString());
			if (packet.op === 1) socket.send(JSON.stringify({ op: 11 }));
			if (packet.op === 2) {
				identifies++;
				socket.send(JSON.stringify({ op: 9, d: false }));
			}
		});
	});

	const restore = guardInvalidSession(Eris.Shard as any);
	const client = new Eris.Client('Bot test', {
		compress: false,
		restMode: true,
		maxShards: 1,
		intents: ['guilds'],
	} as any);
	(client as any).gatewayURL = `ws://127.0.0.1:${server.address().port}`;

	// Every request to connect a shard: the first, and each one the guard sends it back for.
	let connectRequests = 0;
	const connect = client.shards.connect.bind(client.shards);
	client.shards.connect = (shard) => {
		connectRequests++;
		return connect(shard);
	};

	try {
		client.shards.spawn(0);
		await new Promise((resolve) => setTimeout(resolve, 1500));

		assert.equal(identifies, 1, 'Eris identified again on the same socket instead of reconnecting');
		assert.equal(connectRequests, 2, 'the guard did not send the shard back to be reconnected');
		assert.equal(client.shards.get(0)!.status, 'disconnected');
	} finally {
		client.options.autoreconnect = false;
		(client.shards as any).connectQueue.length = 0;
		clearTimeout((client.shards as any).connectTimeout);
		client.shards.forEach((shard) => shard.disconnect({ reconnect: false }));
		restore();
		for (const socket of server.clients) socket.terminate();
		await new Promise((resolve) => server.close(resolve));
	}
});
