import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn<(path: string) => Promise<{ val: () => unknown }>>();
const set = vi.fn<(path: string, value: unknown) => Promise<void>>(async () => {});

vi.mock('./firebase', () => ({
	connect: async () => ({ uid: 'me', db: {}, auth: { currentUser: { isAnonymous: false } } })
}));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path: string) => path,
	get: (path: string) => get(path),
	set: (path: string, value: unknown) => set(path, value),
	serverTimestamp: () => 0
}));

import { publishLeader } from './leaders';

const profile = { uid: 'me', name: 'Me', handle: 'me_1' };

describe('leaderboard consent', () => {
	beforeEach(() => {
		get.mockReset();
		set.mockClear();
	});

	it('does not publish a player who turned the leaderboard off', async () => {
		get.mockResolvedValue({ val: () => false });
		expect(await publishLeader(profile, 100)).toBe(false);
		expect(get).toHaveBeenCalledWith('users/me/privacy/board');
		expect(set).not.toHaveBeenCalled();
	});

	it('does not publish when the setting could not be read', async () => {
		get.mockRejectedValue(new Error('offline'));
		expect(await publishLeader(profile, 100)).toBe(false);
		expect(set).not.toHaveBeenCalled();
	});

	it('takes the level and the title from the saved rewards, as the rules do', async () => {
		get.mockImplementation(async (path) => ({
			val: () => (path.endsWith('/rewards') ? { level: 3, equippedTitle: 'architect' } : null)
		}));
		expect(await publishLeader(profile, 100, { level: 4, title: 'recruit' })).toBe(true);
		expect(set.mock.calls[0][1]).toMatchObject({ level: 3, title: 'architect' });
	});

	it('publishes a player who never touched the setting', async () => {
		get.mockResolvedValue({ val: () => null });
		expect(await publishLeader(profile, 100)).toBe(true);
		expect(set).toHaveBeenCalledOnce();
	});
});
