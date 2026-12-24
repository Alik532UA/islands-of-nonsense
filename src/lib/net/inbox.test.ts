import { beforeEach, describe, expect, it, vi } from 'vitest';

let profile: { name: string; avatar?: string } | null = null;
const update = vi.fn(async (_path: string, _patch: Record<string, unknown>) => {});
const limitToLast = vi.fn((count: number) => count);

vi.mock('./firebase', () => ({
	connect: async () => ({ uid: 'me', db: {}, auth: { currentUser: { isAnonymous: false } } })
}));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path = '/') => path,
	push: (path: string) => Object.assign(new String(`${path}/new`), { key: 'new' }),
	query: (path: string) => path,
	onValue: () => () => {},
	serverTimestamp: () => 0,
	get: async () => ({ exists: () => profile !== null, val: () => profile }),
	limitToLast,
	update
}));

import { followUser, INBOX_LIMIT, sendRoomInvite, watchInbox } from './social';

beforeEach(() => {
	profile = { name: 'Saved', avatar: 'cat:amber' };
	update.mockClear();
});

describe('inbox', () => {
	it('signs an invite with the saved profile name', async () => {
		expect(await sendRoomInvite('peer', 'ab12')).toBe(true);
		expect(update.mock.calls[0][1]).toMatchObject({
			'users/peer/inbox/new': {
				fromUid: 'me',
				fromName: 'Saved',
				fromAvatar: 'cat:amber',
				roomCode: 'AB12'
			},
			'chatCooldowns/me': 0
		});
	});

	it('sends no invite without a saved profile', async () => {
		profile = null;
		expect(await sendRoomInvite('peer', 'ab12')).toBe(false);
		expect(update).not.toHaveBeenCalled();
	});

	it('signs a follow with the saved name, not the one this page remembers', async () => {
		await followUser('peer', { uid: 'me', name: 'Old', handle: 'me_1' });
		expect(update.mock.calls[0][1]).toMatchObject({
			'users/peer/inbox/new': { type: 'follower', fromName: 'Saved' },
			'chatCooldowns/me': 0
		});
	});

	it('reads a bounded number of items', async () => {
		await watchInbox(() => {});
		expect(limitToLast).toHaveBeenCalledWith(INBOX_LIMIT);
	});
});
