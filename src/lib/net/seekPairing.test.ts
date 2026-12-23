// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'firebase/database';

const NOW = 1_000_000_000;
const db = new Map<string, unknown>();
const tickets: Record<string, unknown>[] = [];
let refuseFormat = false;
let onLobby: ((snap: { exists: () => boolean; val: () => unknown }) => void) | null = null;

const snap = (value: unknown) => ({ exists: () => value !== undefined, val: () => value ?? null });
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path: string) => path,
	query: (path: string) => path,
	orderByChild: () => null,
	limitToLast: () => null,
	serverTimestamp: () => NOW,
	get: async (path: string) => snap(db.get(path)),
	set: async (_path: string, ticket: Record<string, unknown>) => {
		if (refuseFormat && 'format' in ticket) throw new Error('PERMISSION_DENIED');
		tickets.push(ticket);
	},
	remove: async () => {},
	onDisconnect: () => ({ remove: async () => {}, cancel: async () => {} }),
	onValue: (_path: string, listener: typeof onLobby) => {
		onLobby = listener;
		return () => {};
	}
}));

import { RULES_VERSION } from './lobby';
import { seekMatch, type SeekFormat } from './seek';

const room = (maxPlayers: number) => ({
	code: 'PEER',
	hostUid: 'a',
	modeId: 'standard',
	rulesVersion: RULES_VERSION,
	players: 1,
	maxPlayers
});
const deps = () => ({
	createRoom: vi.fn(async () => 'MINE'),
	joinRoom: vi.fn(async () => {}),
	closeRoom: vi.fn(async () => {}),
	leaveRoom: vi.fn(async () => {}),
	publishToLobby: vi.fn(async () => () => {}),
	updateLobbyPlayers: vi.fn(async () => {}),
	now: () => NOW
});
const seek = (format: SeekFormat, d = deps(), signal?: AbortSignal) =>
	seekMatch({} as Database, { uid: 'b', name: 'B' }, signal, d, { format });

beforeEach(() => {
	db.clear();
	tickets.length = 0;
	refuseFormat = false;
	onLobby = null;
});

describe('pairing players from the queue', () => {
	it('puts the format into the ticket, or leaves it out under older rules', async () => {
		await seek('3v3');
		expect(tickets.at(-1)).toMatchObject({ uid: 'b', format: '3v3' });
		refuseFormat = true;
		expect(await seek('3v3')).toEqual({ code: 'MINE', isHost: true });
		expect(tickets.at(-1)).not.toHaveProperty('format');
	});

	it('does not wait for a player who wants another format', async () => {
		db.set('seek/castlefight', { a: { uid: 'a', at: NOW, format: '3v3' } });
		expect(await seek('1v1')).toEqual({ code: 'MINE', isHost: true });
		expect(onLobby).toBeNull();
	});

	it('joins the room of a player who wants the same', async () => {
		db.set('seek/castlefight', { a: { uid: 'a', at: NOW, format: '1v1' } });
		const found = seek('1v1');
		await vi.waitFor(() => expect(onLobby).not.toBeNull());
		onLobby?.(snap({ PEER: room(2) }));
		expect(await found).toEqual({ code: 'PEER', isHost: false });
	});

	it('does not enter a room of another size when the ticket has no format', async () => {
		vi.useFakeTimers();
		try {
			db.set('seek/castlefight', { a: { uid: 'a', at: NOW } });
			const found = seek('1v1');
			await vi.waitFor(() => expect(onLobby).not.toBeNull());
			onLobby?.(snap({ PEER: room(6) }));
			await vi.advanceTimersByTimeAsync(5_000);
			expect(await found).toEqual({ code: 'MINE', isHost: true });
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('cancelling the search', () => {
	it.each(['createRoom', 'publishToLobby'] as const)(
		'closes the new room when cancelled during %s',
		async (step) => {
			const controller = new AbortController();
			const d = deps();
			const original = d[step].getMockImplementation() as () => Promise<never>;
			d[step].mockImplementation(async () => {
				controller.abort();
				return original();
			});
			await expect(seek('1v1', d, controller.signal)).rejects.toThrow('Search cancelled');
			expect(d.closeRoom).toHaveBeenCalledWith('MINE');
			expect(d.publishToLobby).toHaveBeenCalledTimes(step === 'createRoom' ? 0 : 1);
		}
	);

	it('gives the seat back when cancelled while joining', async () => {
		db.set('lobby/castlefight', { PEER: { ...room(2), createdAt: NOW } });
		const controller = new AbortController();
		const d = deps();
		d.joinRoom.mockImplementation(async () => controller.abort());
		await expect(seek('1v1', d, controller.signal)).rejects.toThrow('Search cancelled');
		expect(d.leaveRoom).toHaveBeenCalledWith('PEER');
		expect(d.updateLobbyPlayers).toHaveBeenLastCalledWith({}, 'PEER', 1, 'castlefight');
	});
});
