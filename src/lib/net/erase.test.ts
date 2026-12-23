import { beforeEach, describe, it, expect, vi } from 'vitest';

const db = new Map<string, unknown>();
const net = { failUpdate: false };
const user = { uid: 'u_me', isAnonymous: true, providerData: [], email: null };
const deleteUser = vi.fn(async () => {});
const updates: Record<string, null>[] = [];

vi.mock('./firebase', () => ({
	connect: async () => ({ uid: user.uid, db: {}, auth: { currentUser: user } }),
	forget: () => {}
}));
vi.mock('firebase/auth', () => ({ deleteUser, signInAnonymously: async () => {} }));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path = '/') => path,
	get: async (path: string) => ({ exists: () => db.has(path), val: () => db.get(path) ?? null }),
	update: async (_path: string, patch: Record<string, null>) => {
		if (net.failUpdate) throw new Error('PERMISSION_DENIED');
		updates.push(patch);
	}
}));
vi.mock('$lib/services/matchProgress.svelte', () => ({ clearLocalProgress: () => {} }));

import { buildErasePatch, deleteAccount, ERASE_FAILED } from './erase';

beforeEach(() => {
	db.clear();
	updates.length = 0;
	net.failUpdate = false;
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
			ownedRooms: [{ code: 'AB12', gameId: 'castlefight' }]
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
			'users/u_me': null
		});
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

	it('does not touch the search row of a player hidden from search', async () => {
		db.set('users/u_me/profile/handle', 'hero_1');
		await deleteAccount();
		expect(updates.at(-1)).toHaveProperty(['handles/hero_1'], null);
		expect(updates.at(-1)).not.toHaveProperty(['find/hero_1']);
	});
});
