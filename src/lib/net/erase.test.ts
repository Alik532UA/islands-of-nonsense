import { readFileSync } from 'node:fs';
import { beforeEach, describe, it, expect, vi } from 'vitest';

const db = new Map<string, unknown>();
const net = { failUpdate: false, denied: '' };
const user = { uid: 'u_me', isAnonymous: true, providerData: [], email: null };
const deleteUser = vi.fn(async () => {});
const updates: Record<string, null>[] = [];

vi.mock('./firebase', () => ({
	connect: async () => ({ uid: user.uid, db: {}, auth: { currentUser: user } }),
	forget: () => {},
	serverNow: () => Date.parse('2026-12-24')
}));
vi.mock('firebase/auth', () => ({ deleteUser, signInAnonymously: async () => {} }));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path = '/') => path,
	query: (path: string) => path,
	orderByChild: () => null,
	equalTo: () => null,
	get: async (path: string) => {
		if (path === net.denied) throw new Error('Permission denied');
		return { exists: () => db.has(path), val: () => db.get(path) ?? null };
	},
	update: async (_path: string, patch: Record<string, null>) => {
		if (net.failUpdate) throw new Error('PERMISSION_DENIED');
		updates.push(patch);
	}
}));
vi.mock('$lib/services/matchProgress.svelte', () => ({ clearLocalProgress: () => {} }));

import { buildErasePatch, dailyChallengeDates, deleteAccount, ERASE_FAILED } from './erase';

beforeEach(() => {
	db.clear();
	updates.length = 0;
	Object.assign(net, { failUpdate: false, denied: '' });
	deleteUser.mockClear();
});

describe('erase account data patch', () => {
	it('builds an atomic multi-path null patch for user data, handles, edges, and owned rooms', () => {
		const patch = buildErasePatch({
			uid: 'u_me',
			handle: 'hero_1',
			findable: true,
			followingUids: ['u_a', 'u_me'],
			followerUids: ['u_b'],
			ownedRooms: [{ code: 'AB12', gameId: 'castlefight' }],
			dailyDates: ['2026-12-01'],
			desyncLogKeys: ['2026-12-02_AB12_1000']
		});

		expect(patch).toEqual({
			'rooms/AB12': null,
			'lobby/castlefight/AB12': null,
			'users/u_a/followers/u_me': null,
			'users/u_b/following/u_me': null,
			'handles/hero_1': null,
			'find/hero_1': null,
			'leaders/u_me': null,
			'chatCooldowns/u_me': null,
			'presenceGlobal/u_me': null,
			'myRooms/u_me': null,
			'seek/castlefight/u_me': null,
			'daily/2026-12-01/u_me': null,
			'desyncLogs/2026-12-02/AB12_1000/u_me': null,
			'users/u_me': null
		});

		// Every database node belongs here, to `eraseMessages`, or to rooms that expire.
		const { rules } = JSON.parse(readFileSync('database.rules.json', 'utf8')) as {
			rules: Record<string, unknown>;
		};
		const erased = new Set(Object.keys(patch).map((path) => path.split('/')[0]));
		const left = Object.keys(rules).filter((node) => !erased.has(node));
		expect(left.sort()).toEqual(['__rulesVersion', 'dm', 'globalChat']);
	});

	it('lists every day of the daily challenge up to today', () => {
		const dates = dailyChallengeDates(Date.parse('2026-12-24T10:00:00Z'));
		expect(dates[0]).toBe('2026-11-01');
		expect(dates).toContain('2026-12-24');
		expect(dates.at(-1)).toBe('2026-12-25');
	});
});

describe('account deletion', () => {
	it('keeps the account when the data could not be erased', async () => {
		net.failUpdate = true;
		await expect(deleteAccount()).rejects.toThrow(ERASE_FAILED);
		expect(deleteUser).not.toHaveBeenCalled();
	});

	it('deletes the account after the data', async () => {
		await deleteAccount();
		expect(updates.at(-1)).toHaveProperty(['users/u_me'], null);
		expect(deleteUser).toHaveBeenCalledOnce();
	});

	it('erases own messages, but not the other side of the thread', async () => {
		db.set('users/u_me/dmPeers', { u_a: true });
		db.set('globalChat', { g1: { senderUid: 'u_me' } });
		db.set('dm/u_a__u_me/messages', { m1: { senderUid: 'u_me' }, m2: { senderUid: 'u_a' } });
		await deleteAccount();
		expect(updates[0]).toEqual({ 'globalChat/g1': null, 'dm/u_a__u_me/messages/m1': null });
		expect(updates[1]).toHaveProperty(['users/u_me'], null);
	});

	it('erases the rest under rules that do not allow deleting messages', async () => {
		net.denied = 'globalChat';
		await deleteAccount();
		expect(updates).toHaveLength(1);
		expect(deleteUser).toHaveBeenCalledOnce();
	});

	it('does not touch the search row of a player hidden from search', async () => {
		db.set('users/u_me/profile/handle', 'hero_1');
		await deleteAccount();
		expect(updates.at(-1)).toHaveProperty(['handles/hero_1'], null);
		expect(updates.at(-1)).not.toHaveProperty(['find/hero_1']);
	});
});
