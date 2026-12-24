import { beforeEach, expect, it, vi } from 'vitest';

const profiles = new Map<string, { name: string; avatar?: string } | Error>();
const get = vi.fn(async (path: string) => {
	const found = profiles.get(path.split('/')[1]) ?? null;
	if (found instanceof Error) throw found;
	return { val: () => found };
});
let deliver: (rows: Record<string, object>) => void = () => {};

vi.mock('./firebase', () => ({ connect: async () => ({ uid: 'me', db: {} }) }));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path: string) => path,
	query: (path: string) => path,
	limitToLast: () => null,
	get: (path: string) => get(path),
	onValue: (_query: string, listener: (snap: object) => void) => {
		deliver = (rows) =>
			listener({
				exists: () => true,
				forEach: (visit: (child: object) => void) =>
					Object.entries(rows).forEach(([key, row]) => visit({ key, val: () => row }))
			});
		return () => {};
	}
}));

import { subscribeGlobalChat } from './chat';

const message = (senderUid: string, at = 1) => ({ senderUid, senderName: 'Admin', text: 'hi', at });

beforeEach(() => {
	profiles.clear();
	get.mockClear();
});

it('shows an account by its profile and marks everybody else as a guest', async () => {
	profiles.set('forger', { name: 'Real Name', avatar: 'moon:slate' });
	const onMessages = vi.fn();
	await subscribeGlobalChat(onMessages);
	deliver({ a: message('forger', 1), b: message('nobody', 2), c: message('forger', 3) });
	await vi.waitFor(() => expect(onMessages).toHaveBeenCalled());
	expect(onMessages.mock.calls[0][0]).toMatchObject([
		{ senderName: 'Real Name', senderAvatar: 'moon:slate' },
		{ senderName: 'Admin', guest: true },
		{ senderName: 'Real Name' }
	]);
	expect(get).toHaveBeenCalledTimes(2);
});

it('does not call a player a guest when the profile could not be read', async () => {
	profiles.set('offline', new Error('offline'));
	const onMessages = vi.fn();
	await subscribeGlobalChat(onMessages);
	deliver({ a: message('offline') });
	await vi.waitFor(() => expect(onMessages).toHaveBeenCalled());
	expect(onMessages.mock.calls[0][0][0].guest).toBeUndefined();
});
