import { beforeEach, expect, it, vi } from 'vitest';

const cloud = new Map<string, unknown>();

vi.mock('$lib/net/firebase', () => ({
	connect: async () => ({ uid: 'me', db: {}, auth: { currentUser: { isAnonymous: false } } }),
	forget: () => {}
}));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path = '') => path,
	query: (path: string) => path,
	orderByChild: () => null,
	limitToLast: () => null,
	serverTimestamp: () => 0,
	get: async (path: string) => ({
		exists: () => cloud.has(path),
		val: () => cloud.get(path) ?? null,
		forEach: () => {}
	}),
	set: async (path: string, value: unknown) => void cloud.set(path, value),
	update: async (_root: string, rows: Record<string, unknown>) => {
		for (const [path, value] of Object.entries(rows)) {
			if (value === null) cloud.delete(path);
			else cloud.set(path, value);
		}
	}
}));

const { AccountController } = await import('./account.svelte');
const { publishLeader } = await import('$lib/net/leaders');
const profile = { uid: 'me', name: 'Me', handle: 'me_1' };

beforeEach(() => cloud.clear());

it('a hidden player stays off the leaderboard until they publish again', async () => {
	const controller = new AccountController();
	controller.state = 'linked';
	controller.profile = profile;
	controller.playData = { ...controller.playData, score: 100 };

	expect(await controller.publishToLeaderboard()).toBe(true);
	expect(cloud.has('leaders/me')).toBe(true);

	expect(await controller.hideFromLeaderboard()).toBe(true);
	expect(controller.boardHidden).toBe(true);
	expect(cloud.has('leaders/me')).toBe(false);

	// What every finished match does
	expect(await publishLeader(profile, 120)).toBe(false);
	expect(cloud.has('leaders/me')).toBe(false);

	expect(await controller.publishToLeaderboard()).toBe(true);
	expect(controller.boardHidden).toBe(false);
	expect(cloud.has('leaders/me')).toBe(true);
});
