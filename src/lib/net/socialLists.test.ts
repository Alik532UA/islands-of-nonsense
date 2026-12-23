import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn<(path: string) => Promise<unknown>>();

vi.mock('./firebase', () => ({
	connect: async () => ({ uid: 'me', db: {}, auth: { currentUser: null } })
}));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path: string) => path,
	get: (path: string) => get(path)
}));

import { loadSocialLists } from './social';

describe('списки друзів', () => {
	beforeEach(() => {
		get.mockReset();
	});

	it('збій читання — це null, а не порожній список', async () => {
		get.mockRejectedValue(new Error('offline'));
		expect(await loadSocialLists()).toBeNull();
	});

	it('справді порожній список лишається порожнім списком', async () => {
		get.mockResolvedValue({ exists: () => false, val: () => null });
		expect(await loadSocialLists()).toEqual({ following: [], followers: [], mutual: [] });
	});
});
