import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Progress between devices and accounts. The database is a map with the two properties
 * the bugs came from: a transaction first sees `null`, and a read can be refused.
 */
const cloud = new Map<string, unknown>();
const user = { uid: 'guest', isAnonymous: true };
const net = { failRead: false, failWrite: false, failProfile: false };
const saveProfile = vi.fn(async () => true);

vi.mock('$lib/net/firebase', () => ({
	connect: async () => ({ uid: user.uid, db: {}, auth: { currentUser: user } }),
	forget: () => {}
}));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path: string) => path,
	serverTimestamp: () => ({ '.sv': 'timestamp' }),
	get: async (path: string) => {
		if (net.failRead) throw new Error('denied');
		return { exists: () => cloud.has(path), val: () => structuredClone(cloud.get(path)) };
	},
	runTransaction: async (path: string, change: (raw: unknown) => unknown) => {
		if (net.failWrite) throw new Error('denied');
		change(null);
		cloud.set(path, change(structuredClone(cloud.get(path) ?? null)));
		return { committed: true, snapshot: { val: () => structuredClone(cloud.get(path)) } };
	}
}));
const becomeUser = (uid: string, isAnonymous = false) => Object.assign(user, { uid, isAnonymous });
vi.mock('$lib/net/account', () => ({
	currentUserInfo: async () => ({ ...user, email: null }),
	readProfile: async () => {
		if (net.failProfile) throw new Error('offline');
		return null;
	},
	saveProfile: () => saveProfile(),
	linkEmail: async () => becomeUser('guest'),
	signInEmail: async (email: string) => becomeUser(email),
	signOut: async () => becomeUser('guest', true)
}));
vi.mock('$lib/net/leaders', () => ({ publishLeader: async () => true }));

vi.mock('$lib/services/storage', async (original) => {
	const kept = new Map<string, string>();
	const storage = {
		get: (key: string) => kept.get(key) ?? null,
		set: (key: string, value: string) => void kept.set(key, value),
		remove: (key: string) => void kept.delete(key),
		getJSON: (key: string, fallback: unknown) =>
			kept.has(key) ? JSON.parse(kept.get(key)!) : structuredClone(fallback),
		setJSON: (key: string, value: unknown) => void kept.set(key, JSON.stringify(value))
	};
	return { ...(await original<object>()), storage, safeStorage: storage };
});

const { AccountController } = await import('./account.svelte');
const { clearLocalProgress, getLocalPlayData, recordFinishedMatch } =
	await import('$lib/services/matchProgress.svelte');
const { storage } = await import('$lib/services/storage');
const { rewardsStore } = await import('$lib/services/rewardsService.svelte');

let matches = 0;
const play = () =>
	recordFinishedMatch({
		matchKey: `m${++matches}`,
		mode: 'solo',
		won: true,
		unitsKilled: 50,
		damageToCastle: 1000,
		durationSec: 300,
		race: 'human'
	});
type CloudPlay = { score: number; games: { castlefight: { plays: number } } };
type CloudRewards = {
	xp: number;
	unlocked: object;
	totals: { kills: number; bestMatchKills: number };
};
const cloudPlay = (uid: string) => cloud.get(`users/${uid}/play`) as CloudPlay;
const cloudRewards = (uid: string) => cloud.get(`users/${uid}/rewards`) as CloudRewards;

beforeEach(() => {
	cloud.clear();
	Object.assign(net, { failRead: false, failWrite: false, failProfile: false });
	becomeUser('guest', true);
	clearLocalProgress();
});

describe('a profile that could not be read', () => {
	it('is not taken for a missing one: nothing is saved until it loads', async () => {
		const form = { uid: 'me', name: 'Гравець', handle: 'player' };
		const controller = new AccountController();
		net.failProfile = true;
		await controller.load();
		expect(controller.profileUnread).toBe(true);
		expect(await controller.save(form)).toBe(false);
		expect(saveProfile).not.toHaveBeenCalled();

		net.failProfile = false;
		await controller.load();
		expect(await controller.save(form)).toBe(true);
	});
});

describe('a damaged local record', () => {
	it.each([
		['no fields', {}],
		['a list', []],
		['wrong types', { score: 'x', games: 5, history: { a: 1 } }],
		['a damaged game', { score: 10, games: { castlefight: null }, history: [null, 7] }]
	])('%s does not stop a match from being counted', async (_name, damaged) => {
		storage.setJSON('play_data', damaged);
		storage.setJSON('match_history', damaged);
		expect((await play())?.playData.games.castlefight.plays).toBe(1);
		expect(getLocalPlayData().history).toHaveLength(1);
	});

	it('keeps the losses of a record saved before they were counted', () => {
		storage.setJSON('play_data', {
			score: 10,
			games: { castlefight: { plays: 5, wins: 2, best: 9 } }
		});
		expect(getLocalPlayData().games.castlefight).toMatchObject({ plays: 5, wins: 2, losses: 3 });
	});
});

describe('linking an account', () => {
	it('sends the rewards together with the matches', async () => {
		await play();
		const controller = new AccountController();
		await controller.load();
		expect(cloud.size).toBe(0);
		expect(await controller.link('a@example.com', 'secret')).toBe(true);
		await vi.waitFor(() => expect(cloudRewards('guest').totals.kills).toBe(50));
		expect(cloudPlay('guest').games.castlefight.plays).toBe(1);
	});
});

describe('progress on another device', () => {
	it('adds the match to the cloud instead of replacing it', async () => {
		becomeUser('a');
		for (let i = 0; i < 5; i++) await play();
		await vi.waitFor(() => expect(cloudRewards('a').totals.kills).toBe(250));
		const before = { score: cloudPlay('a').score, xp: cloudRewards('a').xp };

		clearLocalProgress();
		await play();
		await vi.waitFor(() => expect(cloudRewards('a').totals.kills).toBe(300));
		expect(cloudPlay('a').games.castlefight.plays).toBe(6);
		expect(cloudPlay('a').score).toBeGreaterThan(before.score);
		expect(cloudRewards('a').xp).toBeGreaterThan(before.xp);
		expect(cloudRewards('a').totals.bestMatchKills).toBe(50);
		expect(getLocalPlayData().games.castlefight.plays).toBe(6);
	});

	it('keeps a title chosen after another one', async () => {
		becomeUser('a');
		for (let i = 0; i < 12; i++) await play();
		const titles = ['recruit', ...Object.keys(rewardsStore.data.unlocked)];
		expect(titles.length).toBeGreaterThan(1);
		cloud.set('users/a/rewards', { ...cloudRewards('a'), equippedTitle: 'architect' });
		await rewardsStore.equipTitle('recruit');
		expect(cloudRewards('a')).toMatchObject({ equippedTitle: 'recruit' });
	});

	it('writes nothing when the cloud could not be read', async () => {
		cloud.set('users/a/play', { score: 5000, games: {} });
		await play();
		net.failRead = true;
		const account = new AccountController();
		await account.signIn('a', 'pass');
		expect(cloudPlay('a').score).toBe(5000);
		expect(account.playData.score).toBeGreaterThan(0);
	});
});

describe('progress between accounts', () => {
	it('takes a guest into the account, but not one account into another', async () => {
		await play();
		const account = new AccountController();
		await account.signIn('a', 'pass');
		await vi.waitFor(() => expect(cloudPlay('a').games.castlefight.plays).toBe(1));

		expect(await account.signOut()).toBe(true);
		expect(getLocalPlayData().score).toBe(0);
		expect(rewardsStore.data.xp).toBe(0);

		await account.signIn('b', 'pass');
		expect(cloudPlay('b')).toBeUndefined();
		expect(account.playData.score).toBe(0);
	});

	it('drops the previous owner even when they never signed out here', async () => {
		const account = new AccountController();
		await account.signIn('a', 'pass');
		await play();
		await account.signIn('b', 'pass');
		expect(account.playData.score).toBe(0);
	});

	it('asks before signing out with unsaved progress', async () => {
		const account = new AccountController();
		await account.signIn('a', 'pass');
		net.failWrite = true;
		await play();
		expect(await account.signOut()).toBe(false);
		expect(user.uid).toBe('a');
		expect(getLocalPlayData().score).toBeGreaterThan(0);

		expect(await account.signOut(true)).toBe(true);
		expect(getLocalPlayData().score).toBe(0);
	});
});
