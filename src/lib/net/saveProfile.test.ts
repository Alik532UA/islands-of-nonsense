import { beforeEach, expect, it, vi } from 'vitest';

const writes: string[][] = [];
const saved = new Map<string, unknown>();
vi.mock('./firebase', () => ({ connect: async () => ({ uid: 'me', db: {} }), forget: () => {} }));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path = '') => path,
	get: async (path: string) => ({ exists: () => saved.has(path), val: () => saved.get(path) }),
	set: async (path: string) => void writes.push([path]),
	update: async (_root: string, rows: object) => void writes.push(Object.keys(rows))
}));

import { saveProfile } from './account';

const profile = { uid: 'me', name: 'Me', handle: 'me_1' };

beforeEach(() => {
	writes.length = 0;
	saved.clear();
});

it('claims a new handle before the search row that must point to it', async () => {
	expect(await saveProfile(profile)).toBe(true);
	expect(writes[0]).toEqual(['handles/me_1']);
	expect(writes[1]).toContain('find/me_1');
});

it('saves in one write when the handle stays the same', async () => {
	saved.set('users/me/profile/handle', 'me_1');
	expect(await saveProfile(profile)).toBe(true);
	expect(writes).toHaveLength(1);
});
