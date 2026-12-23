import { describe, it, expect, vi } from 'vitest';
import { isActiveOwnRoomInfo } from './ownRooms';
import { isLiveRoomInfo } from './lobby';
import { ABANDONED_ROOM_MAX_AGE_MS, SWEEP_MAX_AGE_MS } from './sweepRooms';

describe('ownRooms & live lobby room helpers', () => {
	it('recognises active lobby/playing rooms within sweep TTL', () => {
		const now = 1_000_000_000;
		expect(
			isActiveOwnRoomInfo({ hostUid: 'u1', status: 'lobby', aliveAt: now - 5_000 }, 'u1', now)
		).toBe(true);
		expect(
			isActiveOwnRoomInfo({ hostUid: 'u1', status: 'playing', aliveAt: now - 10_000 }, 'u1', now)
		).toBe(true);
		expect(
			isActiveOwnRoomInfo({ hostUid: 'u1', status: 'over', aliveAt: now - 5_000 }, 'u1', now)
		).toBe(false);
		expect(
			isActiveOwnRoomInfo({ hostUid: 'other', status: 'lobby', aliveAt: now - 5_000 }, 'u1', now)
		).toBe(false);
		expect(
			isActiveOwnRoomInfo(
				{ hostUid: 'u1', status: 'lobby', aliveAt: now - SWEEP_MAX_AGE_MS - 1 },
				'u1',
				now
			)
		).toBe(false);
	});

	it('filters out dead or abandoned lobby rooms via isLiveRoomInfo', () => {
		const now = 1_000_000_000;
		expect(isLiveRoomInfo({ status: 'lobby', aliveAt: now - 30_000 }, now)).toBe(true);
		expect(isLiveRoomInfo({ status: 'over', aliveAt: now - 5_000 }, now)).toBe(false);
		expect(
			isLiveRoomInfo({ status: 'lobby', aliveAt: now - ABANDONED_ROOM_MAX_AGE_MS - 1000 }, now)
		).toBe(false);
		expect(isLiveRoomInfo(null, now)).toBe(false);
	});
});

describe('own rooms on a device whose clock is ahead', () => {
	it('keeps a live room: its age is counted by server time', async () => {
		const serverNow = Date.now() - 60 * 60 * 1000;
		const removed: string[] = [];
		const db = new Map<string, unknown>([
			['myRooms/me', { LIVE: { at: serverNow }, DEAD: { at: 1 } }],
			['rooms/LIVE/info', { hostUid: 'me', status: 'lobby', aliveAt: serverNow - 5_000 }],
			['rooms/DEAD/info', { hostUid: 'me', status: 'lobby', aliveAt: 1 }]
		]);
		vi.resetModules();
		vi.doMock('./firebase', () => ({
			connect: async () => ({ uid: 'me', db: {} }),
			serverTime: async () => serverNow,
			serverNow: () => serverNow
		}));
		vi.doMock('firebase/database', () => ({
			ref: (_db: unknown, path: string) => path,
			get: async (path: string) => ({ exists: () => db.has(path), val: () => db.get(path) }),
			remove: async (path: string) => void removed.push(path)
		}));
		try {
			const { listOwnRooms, pruneOwnRooms } = await import('./ownRooms');
			expect(await pruneOwnRooms()).toBe(1);
			expect(removed).toContain('rooms/DEAD');
			expect((await listOwnRooms()).map((room) => room.code)).toEqual(['LIVE']);
			expect(removed).not.toContain('rooms/LIVE');
		} finally {
			vi.doUnmock('./firebase');
			vi.doUnmock('firebase/database');
			vi.resetModules();
		}
	});
});
