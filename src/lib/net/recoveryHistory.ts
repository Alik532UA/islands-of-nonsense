import type { Move } from './roomTypes';

interface HistoricalRecovery {
	begins: Move[];
	checksums: Map<string, string>;
	ready: Set<string>;
	lastReadyAt: number;
	resume: Move | null;
	moves: Move[];
	invalidGameplay: boolean;
	deferredGameplay: number[];
}

export function reconstructRecoveryHistory(
	moves: readonly Move[],
	participants: ReadonlyMap<string, number>,
	telemetryTypes: ReadonlySet<string>,
	maxTick: number,
	now: () => number
) {
	const callbacks = new Map<number, Move>();
	const segmentTargets = new Map<number, number>();
	const suppressedMoves = new Set<number>();
	const suppressedCallbacks = new Set<number>();
	let recovery: HistoricalRecovery | null = null;
	let lastBeginIndex = -1;
	let completedIndex = -1;
	const targetThrough = (endIndex: number): number | undefined => {
		if (lastBeginIndex < 0) return undefined;
		let target = moves[lastBeginIndex].payload?.tick ?? 0;
		if (completedIndex >= 0) {
			for (let index = completedIndex; index < endIndex; index++) {
				target = Math.max(target, moves[index].payload?.tick ?? 0);
			}
		}
		return target;
	};
	const finishRecovery = (at: number, nextIndex: number): void => {
		const current = recovery;
		if (!current || !current.resume || !participants.size) return;
		const sums = [...participants.keys()].map((uid) => current.checksums.get(uid));
		if (
			sums.some((sum) => !sum || sum !== sums[0]) ||
			[...participants.keys()].some((uid) => !current.ready.has(uid)) ||
			at < current.lastReadyAt + 3000 ||
			current.invalidGameplay
		) {
			return;
		}
		for (const begin of current.begins) callbacks.set(begin.seq, begin);
		callbacks.set(current.resume.seq, {
			...current.resume,
			at: Math.max(current.resume.at ?? 0, current.lastReadyAt + 3000)
		});
		recovery = null;
		completedIndex = nextIndex;
	};

	for (let index = 0; index < moves.length; index++) {
		const move = moves[index];
		finishRecovery(move.at ?? now(), index);
		const payload = move.payload ?? {};
		if (
			move.type === 'RESYNC_BEGIN' &&
			participants.has(move.by) &&
			typeof payload.tick === 'number' &&
			payload.tick <= maxTick
		) {
			if (recovery) {
				for (const seq of recovery.deferredGameplay) {
					suppressedMoves.delete(seq);
					suppressedCallbacks.add(seq);
				}
			}
			recovery = {
				begins: recovery ? [...recovery.begins, move] : [move],
				checksums: new Map(),
				ready: new Set(),
				lastReadyAt: 0,
				resume: null,
				moves: [],
				invalidGameplay: false,
				deferredGameplay: []
			};
			lastBeginIndex = index;
			completedIndex = -1;
			continue;
		}
		if (!recovery) {
			if (move.type === 'NEXT_ROUND' || move.type === 'RESTART_MATCH') {
				const target = targetThrough(index + 1);
				if (target !== undefined) segmentTargets.set(move.seq, target);
				lastBeginIndex = -1;
				completedIndex = -1;
			}
			continue;
		}
		const begin = recovery.begins[recovery.begins.length - 1];
		if (
			move.type.startsWith('RESYNC_') &&
			participants.has(move.by) &&
			payload.recoverySeq === begin.seq &&
			payload.tick === begin.payload?.tick
		) {
			recovery.moves.push(move);
			if (move.type === 'RESYNC_CHECKSUM' && typeof payload.checksum === 'string') {
				recovery.checksums.set(move.by, payload.checksum);
			} else if (move.type === 'RESYNC_READY') {
				recovery.ready.add(move.by);
				recovery.lastReadyAt = Math.max(recovery.lastReadyAt, move.at ?? now());
			} else if (move.type === 'RESYNC_RESUME' && move.by === begin.by) {
				recovery.resume = move;
			}
		} else if (!telemetryTypes.has(move.type)) {
			suppressedMoves.add(move.seq);
			if (move.type !== 'RESUME') {
				recovery.invalidGameplay = true;
				recovery.deferredGameplay.push(move.seq);
			}
		}
	}
	finishRecovery(now(), moves.length);
	const activeRecovery: HistoricalRecovery | null = recovery;
	if (activeRecovery) {
		for (const begin of activeRecovery.begins.slice(0, -1)) callbacks.set(begin.seq, begin);
	}
	return {
		callbacks,
		segmentTargets,
		suppressedMoves,
		suppressedCallbacks,
		activeRecovery,
		finalTarget: targetThrough(moves.length)
	};
}
