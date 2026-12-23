import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn<(path: string) => Promise<{ exists: () => boolean; val: () => unknown }>>();
const update = vi.fn<(path: string, patch: Record<string, unknown>) => Promise<void>>();
const onValue = vi.fn(() => () => {});

vi.mock('./firebase', () => ({
	connect: async () => ({ uid: 'me', db: {}, auth: { currentUser: { isAnonymous: false } } })
}));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path = '/') => path,
	get: (path: string) => get(path),
	update: (path: string, patch: Record<string, unknown>) => update(path, patch),
	serverTimestamp: () => 0,
	onValue
}));

import { DEFAULT_PRIVACY, readPrivacy, savePrivacy, startPrivacyPresence } from './social';

const snap = (value: unknown) => ({ exists: () => value !== null, val: () => value });
const profile = { uid: 'me', name: 'Me', handle: 'me_1' };

describe('privacy settings', () => {
	beforeEach(() => {
		get.mockReset();
		update.mockReset().mockResolvedValue();
		onValue.mockClear();
	});

	it('tells a failed read from settings never saved', async () => {
		get.mockRejectedValue(new Error('offline'));
		expect(await readPrivacy()).toBeNull();
		get.mockResolvedValue(snap(null));
		expect(await readPrivacy()).toEqual(DEFAULT_PRIVACY);
	});

	it('does not show the player online when the settings could not be read', async () => {
		get.mockRejectedValue(new Error('offline'));
		await startPrivacyPresence({ name: 'Me' });
		expect(onValue).not.toHaveBeenCalled();
	});

	it('writes only the changed setting', async () => {
		expect(await savePrivacy('follow', false, profile)).toBe(true);
		expect(update).toHaveBeenCalledWith('/', { 'users/me/privacy/follow': false });
	});

	it('removes the leaderboard row in the same write', async () => {
		await savePrivacy('board', false, profile);
		expect(update).toHaveBeenCalledWith('/', {
			'users/me/privacy/board': false,
			'leaders/me': null
		});
	});

	it('removes the search row only when there is one', async () => {
		get.mockResolvedValue(snap('me'));
		await savePrivacy('search', false, profile);
		expect(update).toHaveBeenLastCalledWith('/', {
			'users/me/privacy/search': false,
			'find/me_1': null
		});
		get.mockResolvedValue(snap(null));
		await savePrivacy('search', false, profile);
		expect(update).toHaveBeenLastCalledWith('/', { 'users/me/privacy/search': false });
	});

	it('reports a refused save', async () => {
		update.mockRejectedValue(new Error('denied'));
		expect(await savePrivacy('follow', false, profile)).toBe(false);
	});
});
