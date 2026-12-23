import { describe, it, expect, vi } from 'vitest';
import { writeMoveWithRetry, type RetryMoveWriteFailure } from './rtdbRoom';
import { LocalRoom } from './localRoom';

function permissionDeniedError(): Error & { code: string } {
	const err = new Error('PERMISSION_DENIED') as Error & { code: string };
	err.code = 'PERMISSION_DENIED';
	return err;
}

describe('roomTransport initial snapshot', () => {
	it('waits for the complete initial moves snapshot before notifying subscribers', async () => {
		vi.resetModules();
		const valueListeners = new Map<
			string,
			(snapshot: { exists: () => boolean; val: () => unknown }) => void
		>();
		let onAdded: ((snapshot: { key: string; val: () => unknown }) => void) | undefined;
		vi.doMock('./firebase', () => ({
			connect: async () => ({ uid: 'tester', db: {} }),
			serverTime: async () => 1,
			serverNow: () => 1
		}));
		vi.doMock('firebase/database', () => ({
			ref: (_db: unknown, path: string) => path,
			query: (path: string) => path,
			orderByKey: () => ({}),
			startAt: () => ({}),
			onValue: (
				path: string,
				listener: (snapshot: { exists: () => boolean; val: () => unknown }) => void
			) => {
				valueListeners.set(path, listener);
				return () => {};
			},
			onChildAdded: (_path: string, listener: typeof onAdded) => {
				onAdded = listener;
				return () => {};
			},
			onChildChanged: () => () => {},
			onChildRemoved: () => () => {},
			get: async () => ({}),
			serverTimestamp: () => ({}),
			update: async () => {}
		}));
		try {
			const { roomTransport } = await import('./rtdbRoom');
			const transport = await roomTransport('TEST');
			const snapshots: number[][] = [];
			const unsubscribe = transport.watch((snapshot) =>
				snapshots.push(snapshot.moves.map((move) => move.seq))
			);
			const snapshot = (value: unknown) => ({ exists: () => value !== null, val: () => value });
			valueListeners.get('rooms/TEST/info')?.(
				snapshot({ gameId: 'castlefight', status: 'playing', hostUid: 'tester', createdAt: 1 })
			);
			valueListeners.get('rooms/TEST/members')?.(snapshot({}));
			onAdded?.({ key: '000001', val: () => ({ by: 'tester', type: 'RESYNC_BEGIN' }) });
			await Promise.resolve();
			expect(snapshots).toEqual([]);
			onAdded?.({ key: '000002', val: () => ({ by: 'tester', type: 'RESYNC_READY' }) });
			valueListeners.get('rooms/TEST/moves')?.(
				snapshot({
					'000001': { by: 'tester', type: 'RESYNC_BEGIN' },
					'000002': { by: 'tester', type: 'RESYNC_READY' }
				})
			);
			await Promise.resolve();
			expect(snapshots).toEqual([[1, 2]]);
			unsubscribe();
		} finally {
			vi.doUnmock('./firebase');
			vi.doUnmock('firebase/database');
			vi.resetModules();
		}
	});
});

describe('roomTransport after a lost sequence number', () => {
	it('shows the move that took the number without waiting for another event', async () => {
		vi.resetModules();
		type Snap = { key?: string; exists: () => boolean; val: () => unknown };
		const snap = (value: unknown, key?: string): Snap => ({
			key,
			exists: () => value !== null,
			val: () => value
		});
		const values = new Map<string, (snapshot: Snap) => void>();
		let onAdded: ((snapshot: Snap) => void) | undefined;
		let writes = 0;
		vi.doMock('./firebase', () => ({
			connect: async () => ({ uid: 'me', db: {} }),
			serverTime: async () => 1,
			serverNow: () => 1
		}));
		vi.doMock('firebase/database', () => ({
			ref: (_db: unknown, path: string) => path,
			query: (path: string) => path,
			orderByKey: () => ({}),
			startAt: () => ({}),
			onValue: (path: string, listener: (snapshot: Snap) => void) => {
				values.set(path, listener);
				return () => {};
			},
			onChildAdded: (_path: string, listener: typeof onAdded) => {
				onAdded = listener;
				return () => {};
			},
			onChildChanged: () => () => {},
			onChildRemoved: () => () => {},
			get: async () => snap({}),
			serverTimestamp: () => ({}),
			update: async () => {
				if (++writes > 1) return new Promise(() => {});
				onAdded?.(snap({ by: 'peer', type: 'lead' }, '000001'));
				throw permissionDeniedError();
			}
		}));
		try {
			const { roomTransport } = await import('./rtdbRoom');
			const transport = await roomTransport('LOST');
			const seen: number[][] = [];
			const stop = transport.watch((s) => seen.push(s.moves.map((move) => move.seq)));
			values.get('rooms/LOST/info')?.(
				snap({ gameId: 'castlefight', status: 'playing', hostUid: 'peer', createdAt: 1 })
			);
			values.get('rooms/LOST/members')?.(snap({}));
			values.get('rooms/LOST/moves')?.(snap(null));
			await Promise.resolve();
			void transport.takeLead?.({ seq: 1, by: 'me', type: 'lead', at: 1 });
			await vi.waitFor(() => expect(writes).toBe(2));
			expect(seen.at(-1)).toEqual([1]);
			stop();
		} finally {
			vi.doUnmock('./firebase');
			vi.doUnmock('firebase/database');
			vi.resetModules();
		}
	});
});

describe('writeMoveWithRetry', () => {
	it('resolves simultaneous contention from all 14 playable clients', async () => {
		const clientCount = 14;
		const occupiedSeqs = new Set<number>();
		const successfulSeqs: number[] = [];
		let highest = 0;
		let initialArrivals = 0;
		let releaseInitialAttempts: (() => void) | undefined;
		const initialAttemptsReady = new Promise<void>((resolve) => {
			releaseInitialAttempts = resolve;
		});

		const results = await Promise.all(
			Array.from({ length: clientCount }, async () =>
				writeMoveWithRetry({
					initialSeq: 1,
					getHighestSeq: () => highest,
					attemptWrite: async (seq) => {
						if (seq === 1) {
							initialArrivals++;
							if (initialArrivals === clientCount) releaseInitialAttempts?.();
							await initialAttemptsReady;
						}
						if (occupiedSeqs.has(seq)) throw permissionDeniedError();
						occupiedSeqs.add(seq);
						successfulSeqs.push(seq);
						highest = Math.max(highest, seq);
					},
					doesSeqExist: async (seq) => occupiedSeqs.has(seq),
					waitMs: async () => {},
					random: () => 0
				})
			)
		);

		expect(results).toEqual(Array.from({ length: clientCount }, () => true));
		expect(successfulSeqs.sort((a, b) => a - b)).toEqual(
			Array.from({ length: clientCount }, (_, index) => index + 1)
		);
	});

	it('retains a six-digit key and sufficient sequence budget for long matches', async () => {
		const onFailure = vi.fn();
		const result = await writeMoveWithRetry({
			initialSeq: 500_000,
			getHighestSeq: () => 499_999,
			attemptWrite: vi.fn().mockResolvedValue(undefined),
			doesSeqExist: vi.fn(),
			onFailure
		});
		expect(result).toBe(true);
		expect(onFailure).not.toHaveBeenCalled();
	});

	it('advances past occupied sequence numbers on simultaneous peer writes', async () => {
		const attempted: number[] = [];
		const waits: number[] = [];
		const takenSeqs = new Set([10, 11]);
		let highest = 9;

		const ok = await writeMoveWithRetry({
			initialSeq: 10,
			getHighestSeq: () => highest,
			attemptWrite: async (seq) => {
				attempted.push(seq);
				if (takenSeqs.has(seq)) {
					highest = Math.max(highest, seq);
					throw permissionDeniedError();
				}
			},
			doesSeqExist: async (seq) => takenSeqs.has(seq),
			waitMs: async (ms) => {
				waits.push(ms);
			},
			random: () => 0
		});

		expect(ok).toBe(true);
		expect(attempted).toEqual([10, 11, 12]);
		expect(waits).toEqual([]);
	});

	it('backs off across up to 3 cooldown bursts when sequence slot is unclaimed', async () => {
		let writes = 0;
		const waits: number[] = [];

		const ok = await writeMoveWithRetry({
			initialSeq: 4,
			getHighestSeq: () => 3,
			attemptWrite: async () => {
				writes++;
				if (writes <= 3) {
					throw permissionDeniedError();
				}
			},
			doesSeqExist: async () => false,
			waitMs: async (ms) => {
				waits.push(ms);
			},
			random: () => 0
		});

		expect(ok).toBe(true);
		expect(writes).toBe(4);
		expect(waits).toEqual([95, 190, 380]);
	});

	it('returns false if still denied after exhausting cooldown retries', async () => {
		let writes = 0;
		const waits: number[] = [];
		let reportedFailure: RetryMoveWriteFailure | undefined;
		const ok = await writeMoveWithRetry({
			initialSeq: 1,
			getHighestSeq: () => 0,
			attemptWrite: async () => {
				writes++;
				throw permissionDeniedError();
			},
			doesSeqExist: async () => false,
			waitMs: async (ms) => {
				waits.push(ms);
			},
			onFailure: (failure) => {
				reportedFailure = failure;
			},
			random: () => 0
		});

		expect(ok).toBe(false);
		expect(writes).toBe(4);
		expect(waits).toEqual([95, 190, 380]);
		expect(reportedFailure).toEqual({
			initialSeq: 1,
			lastSeq: 1,
			attempts: 4,
			reason: 'retry-limit'
		});
	});

	it('propagates errors while checking whether a denied sequence exists', async () => {
		const networkError = new Error('connection lost');
		await expect(
			writeMoveWithRetry({
				initialSeq: 1,
				getHighestSeq: () => 0,
				attemptWrite: async () => {
					throw permissionDeniedError();
				},
				doesSeqExist: async () => {
					throw networkError;
				}
			})
		).rejects.toBe(networkError);
	});

	it('transfers host lead cleanly when previous host disconnects from presence', async () => {
		const room = new LocalRoom(
			{
				gameId: 'islands-of-nonsense',
				rulesVersion: 1,
				seed: 42,
				status: 'lobby',
				hostUid: 'host1',
				createdAt: 1000,
				config: {
					modeId: 'classic',
					teamSize: 1,
					targetWins: 3,
					allRandom: false,
					uniqueRaces: false,
					coinMode: 'normal',
					isPrivate: false,
					botDifficulty: 0
				}
			},
			[
				{ uid: 'host1', name: 'Host', role: 'player', order: 1, slot: 1, team: 'west' },
				{ uid: 'peer2', name: 'Peer', role: 'player', order: 2, slot: 2, team: 'east' }
			]
		);

		let latestHost = 'host1';
		const tPeer = room.transport({ as: 'peer2' });
		const unsub = tPeer.watch((snap) => {
			latestHost = snap.info.hostUid;
		});

		room.setPresent(['host1', 'peer2']);
		expect(
			await tPeer.takeLead?.({
				seq: 1,
				by: 'peer2',
				type: 'lead',
				payload: { from: 'host1' }
			})
		).toBe(false);
		expect(latestHost).toBe('host1');

		room.setPresent(['peer2']);
		expect(
			await tPeer.takeLead?.({
				seq: 1,
				by: 'peer2',
				type: 'lead',
				payload: { from: 'host1' }
			})
		).toBe(true);
		expect(latestHost).toBe('peer2');

		unsub();
	});
});
