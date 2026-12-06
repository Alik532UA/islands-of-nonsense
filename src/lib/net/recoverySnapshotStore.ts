import type { SimulationSnapshot } from '$lib/engine/simulation';
import type { Move } from './roomTypes';

export const SNAPSHOT_INTERVAL_TICKS = 900;
export const MAX_RECOVERY_SNAPSHOTS = 3;

export interface RecoverySnapshotEntry {
	round: number;
	tick: number;
	maxCapturedSeq: number;
	appliedSeqs: Set<number>;
	snapshot: SimulationSnapshot;
	verified: boolean;
}

/**
 * Manages rolling deterministic simulation snapshots for fast desync recovery.
 * Enforces poisoning protection: unverified snapshots are evicted on any checksum
 * mismatch, verified consensus snapshots are preferred, and failed recoveries clear
 * the cache so manual retries always fall back cleanly to tick 0.
 */
export class RecoverySnapshotStore {
	private entries: RecoverySnapshotEntry[] = [];

	public get size(): number {
		return this.entries.length;
	}

	public clear(): void {
		this.entries = [];
	}

	public capture(entry: RecoverySnapshotEntry): void {
		const existingIdx = this.entries.findIndex(
			(s) => s.round === entry.round && s.tick === entry.tick
		);
		if (existingIdx >= 0) {
			this.entries[existingIdx] = entry;
		} else {
			this.entries.push(entry);
			if (this.entries.length > MAX_RECOVERY_SNAPSHOTS) {
				this.entries.shift();
			}
		}
	}

	public markVerified(tick: number, round?: number): void {
		for (const entry of this.entries) {
			if (entry.tick === tick && (round === undefined || entry.round === round)) {
				entry.verified = true;
			}
		}
	}

	/**
	 * Evicts any unverified snapshots (which may have been captured after an undetected
	 * divergence) and any snapshots at or after `mismatchTick`.
	 */
	public invalidateFrom(mismatchTick: number): void {
		this.entries = this.entries.filter((entry) => entry.verified && entry.tick < mismatchTick);
	}

	/**
	 * Selects the latest snapshot at or before `targetTick` whose captured history
	 * is strictly consistent with `appliedHistory` (no late/out-of-order moves or
	 * round/pause resets after snapshot capture). Prefers peer-verified snapshots.
	 */
	public selectForRecovery(
		targetTick: number,
		appliedHistory: readonly Move[]
	): RecoverySnapshotEntry | null {
		let fallbackUnverified: RecoverySnapshotEntry | null = null;
		for (let i = this.entries.length - 1; i >= 0; i--) {
			const entry = this.entries[i];
			if (entry.tick > targetTick) continue;
			if (!this.isEntryHistoryConsistent(entry, appliedHistory)) continue;
			if (entry.verified) return entry;
			if (!fallbackUnverified) fallbackUnverified = entry;
		}
		return fallbackUnverified;
	}

	private isEntryHistoryConsistent(
		entry: RecoverySnapshotEntry,
		appliedHistory: readonly Move[]
	): boolean {
		for (const move of appliedHistory) {
			if (entry.appliedSeqs.has(move.seq)) continue;
			if (
				move.type === 'NEXT_ROUND' ||
				move.type === 'RESTART_MATCH' ||
				move.type === 'PAUSE' ||
				move.type === 'RESUME' ||
				move.type === 'RESYNC_RESUME'
			) {
				return false;
			}
			if (move.seq < entry.maxCapturedSeq) {
				return false;
			}
			const moveTick = move.payload?.tick;
			if (typeof moveTick !== 'number' || moveTick <= entry.tick) {
				return false;
			}
		}
		return true;
	}
}
