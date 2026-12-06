import { describe, it, expect } from 'vitest';
import type { SimulationSnapshot } from '$lib/engine/simulation';
import type { Move } from './roomTypes';
import { RecoverySnapshotStore } from './recoverySnapshotStore';

const fakeSnapshot = (tick: number): SimulationSnapshot =>
	({ tick }) as unknown as SimulationSnapshot;

describe('RecoverySnapshotStore', () => {
	it('evicts unverified snapshots on checksum mismatch while retaining earlier verified ones', () => {
		const store = new RecoverySnapshotStore();
		store.capture({
			round: 1,
			tick: 900,
			maxCapturedSeq: 10,
			appliedSeqs: new Set([1, 2]),
			snapshot: fakeSnapshot(900),
			verified: false
		});
		store.markVerified(900, 1);

		store.capture({
			round: 1,
			tick: 1800,
			maxCapturedSeq: 20,
			appliedSeqs: new Set([1, 2, 3]),
			snapshot: fakeSnapshot(1800),
			verified: false
		});

		// Mismatch detected at 1800 evicts unverified 1800 but keeps peer-verified 900
		store.invalidateFrom(1800);
		expect(store.size).toBe(1);
		expect(store.selectForRecovery(1850, [])?.tick).toBe(900);

		// Mismatch at 900 evicts 900 as well
		store.invalidateFrom(900);
		expect(store.size).toBe(0);
	});

	it('prefers peer-verified snapshots over newer unverified snapshots', () => {
		const store = new RecoverySnapshotStore();
		store.capture({
			round: 1,
			tick: 900,
			maxCapturedSeq: 10,
			appliedSeqs: new Set([1]),
			snapshot: fakeSnapshot(900),
			verified: true
		});
		store.capture({
			round: 1,
			tick: 1800,
			maxCapturedSeq: 20,
			appliedSeqs: new Set([1, 2]),
			snapshot: fakeSnapshot(1800),
			verified: false
		});

		expect(store.selectForRecovery(1900, [])?.tick).toBe(900);
	});

	it('rejects snapshots invalidated by late moves or round resets', () => {
		const store = new RecoverySnapshotStore();
		store.capture({
			round: 1,
			tick: 900,
			maxCapturedSeq: 10,
			appliedSeqs: new Set([10]),
			snapshot: fakeSnapshot(900),
			verified: true
		});

		const lateMoveHistory: Move[] = [
			{ seq: 10, by: 'u1', type: 'BUILD', payload: { tick: 100 } },
			{ seq: 11, by: 'u2', type: 'BUILD', payload: { tick: 850 } }
		];
		expect(store.selectForRecovery(1000, lateMoveHistory)).toBeNull();

		const cleanHistory: Move[] = [
			{ seq: 10, by: 'u1', type: 'BUILD', payload: { tick: 100 } },
			{ seq: 12, by: 'u2', type: 'BUILD', payload: { tick: 950 } }
		];
		expect(store.selectForRecovery(1000, cleanHistory)?.tick).toBe(900);
	});
});
