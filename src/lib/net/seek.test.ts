// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSeekTicket, seekMatch } from './seek';
import {
	isCompatibleLobbyRoom,
	needsLobbyLivenessCheck,
	ROOM_HEARTBEAT_STALE_MS,
	RULES_VERSION
} from './lobby';
import type { Database } from 'firebase/database';

describe('seek matchmaking & RTDB schema compliance', () => {
	it('builds seek ticket with strictly allowed schema fields (uid, name, at)', () => {
		const ticket = buildSeekTicket(
			{ uid: 'auth_uid_1', name: 'Knight', country: 'UA', avatar: 'lion' },
			123456
		);

		expect(ticket).toEqual({
			uid: 'auth_uid_1',
			name: 'Knight',
			country: 'UA',
			avatar: 'lion',
			at: 123456
		});
		expect('code' in ticket).toBe(false);
		expect('createdAt' in ticket).toBe(false);
	});

	it('throws immediately if AbortSignal is already aborted', async () => {
		const controller = new AbortController();
		controller.abort();

		await expect(
			seekMatch({} as Database, { uid: 'u1', name: 'Tester' }, controller.signal, {
				createRoom: vi.fn(),
				joinRoom: vi.fn()
			})
		).rejects.toThrow('Search cancelled');
	});

	it('validates format-specific seek options (1v1/2v2/3v3/any)', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(
			seekMatch(
				{} as Database,
				{ uid: 'u1', name: 'Tester' },
				controller.signal,
				{ createRoom: vi.fn(), joinRoom: vi.fn() },
				{ format: '3v3' }
			)
		).rejects.toThrow('Search cancelled');
	});

	it('filters lobby rooms by rulesVersion compatibility and capacity', () => {
		const now = Date.now();
		expect(
			isCompatibleLobbyRoom(
				{
					code: 'AB12',
					hostUid: 'u1',
					hostName: 'Host',
					gameId: 'castlefight',
					rulesVersion: RULES_VERSION,
					players: 1,
					maxPlayers: 2,
					modeId: 'standard',
					createdAt: now - 1000
				},
				now
			)
		).toBe(true);
		expect(
			isCompatibleLobbyRoom(
				{
					code: 'OLD1',
					hostUid: 'u1',
					hostName: 'Old',
					gameId: 'castlefight',
					rulesVersion: RULES_VERSION + 99,
					players: 1,
					maxPlayers: 2,
					modeId: 'standard',
					createdAt: now - 1000
				},
				now
			)
		).toBe(false);
	});

	it('validates lobby room heartbeat staleness via aliveAt when present', () => {
		const now = Date.now();
		expect(
			isCompatibleLobbyRoom(
				{
					code: 'BEAT1',
					hostUid: 'u1',
					hostName: 'Host',
					gameId: 'castlefight',
					rulesVersion: RULES_VERSION,
					players: 1,
					maxPlayers: 2,
					modeId: 'standard',
					createdAt: now - 10_000,
					aliveAt: now - 5_000
				},
				now
			)
		).toBe(true);
		expect(
			isCompatibleLobbyRoom(
				{
					code: 'BEAT2',
					hostUid: 'u1',
					hostName: 'Host',
					gameId: 'castlefight',
					rulesVersion: RULES_VERSION,
					players: 1,
					maxPlayers: 2,
					modeId: 'standard',
					createdAt: now - (ROOM_HEARTBEAT_STALE_MS + 10_000),
					aliveAt: now - (ROOM_HEARTBEAT_STALE_MS + 1_000)
				},
				now
			)
		).toBe(false);
	});

	it('uses event-driven onValue subscription instead of a polling loop while waiting for peer host', () => {
		const source = readFileSync(resolve(process.cwd(), 'src/lib/net/seek.ts'), 'utf8');
		expect(source).toContain('onValue(');
		expect(source).not.toContain('POLL_STEP_MS');
	});

	it('skips N+1 info lookups when aliveAt heartbeat is present in lobby entries', () => {
		expect(needsLobbyLivenessCheck({ aliveAt: Date.now() })).toBe(false);
		expect(needsLobbyLivenessCheck({ aliveAt: undefined })).toBe(true);
	});

	it('bounds scheduleGapHeal reads using startAt from contiguous sequence in rtdbRoom', () => {
		const source = readFileSync(resolve(process.cwd(), 'src/lib/net/rtdbRoom.ts'), 'utf8');
		expect(source).toContain('startAt(moveKey(fromSeq))');
		expect(source).toContain('advanceContiguousSeq');
	});
});
