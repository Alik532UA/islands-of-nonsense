import type { Simulation } from '$lib/engine/simulation';
import type { Move } from './roomTypes';

export const MAX_CATCHUP_TICKS = 216_000;

const FIXED_STEP = 1 / 60;
const RESYNC_CHUNK_TICKS = 480;
const RESYNC_CHUNK_BUDGET_MS = 12;
const HIDDEN_TAB_CHUNK_TICKS = 4000;
const HIDDEN_TAB_CHUNK_BUDGET_MS = 50;

interface ReplaySegment {
	moves: Move[];
	resetMove: Move | null;
	targetTick: number;
}

interface ReplayOperations {
	enqueue: (move: Move) => void;
	flush: (
		tick: number,
		emitCallbacks: boolean,
		suppressedCallbacks?: ReadonlySet<number>,
		originalCallbacks?: ReadonlyMap<number, Move>
	) => number;
	apply: (move: Move) => void;
	onApplied?: (move: Move) => void;
}

interface ReplayBaseOptions extends ReplayOperations {
	sim: Simulation;
	moves: Move[];
	minFinalTargetTick: number;
	emitCallbacks: boolean;
	telemetryTypes: ReadonlySet<string>;
}

interface AsyncReplayOptions extends ReplayBaseOptions {
	onProgress: (progress: number) => void;
	isCurrentGeneration: () => boolean;
}

interface SyncReplayOptions extends ReplayBaseOptions {
	recoveryCallbacks?: ReadonlyMap<number, Move>;
	suppressedCallbacks?: ReadonlySet<number>;
	recoverySegmentTargets?: ReadonlyMap<number, number>;
	finalTargetOverride?: number;
}

function splitReplaySegments(moves: readonly Move[]): ReplaySegment[] {
	const segments: ReplaySegment[] = [];
	let currentMoves: Move[] = [];
	let maxTick = 0;
	for (const move of moves) {
		maxTick = Math.max(maxTick, move.payload?.tick ?? 0);
		if (move.type === 'NEXT_ROUND' || move.type === 'RESTART_MATCH') {
			segments.push({ moves: currentMoves, resetMove: move, targetTick: maxTick });
			currentMoves = [];
			maxTick = 0;
		} else {
			currentMoves.push(move);
		}
	}
	segments.push({ moves: currentMoves, resetMove: null, targetTick: maxTick });
	return segments;
}

export async function replayMovesAsync(options: AsyncReplayOptions): Promise<boolean> {
	const segments = splitReplaySegments(options.moves);
	const initialTick = options.sim.tick;
	let completedEstimate = 0;
	const progressTarget = Math.max(
		1,
		segments.reduce((total, segment, index) => {
			const target =
				index === segments.length - 1 && options.minFinalTargetTick > 0
					? options.minFinalTargetTick
					: segment.targetTick;
			const clamped = Math.min(target, MAX_CATCHUP_TICKS);
			const segmentStart = index === 0 ? Math.min(initialTick, clamped) : 0;
			return total + Math.max(0, clamped - segmentStart);
		}, 0)
	);
	options.onProgress(0);

	for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
		if (!options.isCurrentGeneration()) return false;
		const segment = segments[segmentIndex];
		const desiredTarget =
			segmentIndex === segments.length - 1 && options.minFinalTargetTick > 0
				? options.minFinalTargetTick
				: segment.targetTick;
		const clampedTarget = Math.min(desiredTarget, MAX_CATCHUP_TICKS);
		for (const move of segment.moves) {
			if (!options.telemetryTypes.has(move.type)) options.enqueue(move);
		}
		options.flush(options.sim.tick, options.emitCallbacks);

		while (options.sim.tick < clampedTarget && !options.sim.winner) {
			if (!options.isCurrentGeneration()) return false;
			const isHiddenTab = typeof document !== 'undefined' && Boolean(document.hidden);
			const chunkTicks = isHiddenTab ? HIDDEN_TAB_CHUNK_TICKS : RESYNC_CHUNK_TICKS;
			const chunkBudgetMs = isHiddenTab ? HIDDEN_TAB_CHUNK_BUDGET_MS : RESYNC_CHUNK_BUDGET_MS;
			const chunkEnd = Math.min(clampedTarget, options.sim.tick + chunkTicks);
			const chunkStartedAt = performance.now();
			while (options.sim.tick < chunkEnd && !options.sim.winner) {
				const applied = options.flush(options.sim.tick, options.emitCallbacks);
				if (!options.sim.isRunning) {
					if (applied === 0) return false;
					continue;
				}
				options.sim.step(FIXED_STEP);
				completedEstimate++;
				if (performance.now() - chunkStartedAt >= chunkBudgetMs) break;
			}
			options.onProgress(Math.min(0.98, completedEstimate / progressTarget));
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
		}
		options.flush(options.sim.tick, options.emitCallbacks);
		if (segment.resetMove) {
			options.apply(segment.resetMove);
			if (options.emitCallbacks) options.onApplied?.(segment.resetMove);
		}
	}
	options.onProgress(1);
	return true;
}

export function replayMoves(options: SyncReplayOptions): void {
	const segments = splitReplaySegments(options.moves);
	const recoveryCallbacks = options.recoveryCallbacks ?? new Map<number, Move>();
	const suppressedCallbacks = options.suppressedCallbacks ?? new Set<number>();
	const recoverySegmentTargets = options.recoverySegmentTargets ?? new Map<number, number>();

	for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
		const segment = segments[segmentIndex];
		const isLastSegment = segmentIndex === segments.length - 1;
		const targetOverride = segment.resetMove
			? recoverySegmentTargets.get(segment.resetMove.seq)
			: options.finalTargetOverride;
		const desiredTarget =
			targetOverride ??
			(isLastSegment && options.minFinalTargetTick > 0
				? options.minFinalTargetTick
				: segment.targetTick);
		const clampedTarget = Math.min(desiredTarget, MAX_CATCHUP_TICKS);
		let lastRecoveryCallbackTick = 0;
		for (const move of segment.moves) {
			const original = recoveryCallbacks.get(move.seq);
			if (original) {
				lastRecoveryCallbackTick = Math.max(
					lastRecoveryCallbackTick,
					Math.min(original.payload?.tick ?? 0, clampedTarget)
				);
				options.enqueue({
					...original,
					payload: { ...original.payload, tick: lastRecoveryCallbackTick }
				});
			} else if (!options.telemetryTypes.has(move.type)) {
				options.enqueue(move);
			}
		}

		options.flush(options.sim.tick, options.emitCallbacks, suppressedCallbacks, recoveryCallbacks);
		while (options.sim.tick < clampedTarget && !options.sim.winner) {
			const applied = options.flush(
				options.sim.tick,
				options.emitCallbacks,
				suppressedCallbacks,
				recoveryCallbacks
			);
			if (!options.sim.isRunning) {
				if (applied === 0) break;
				continue;
			}
			options.sim.step(FIXED_STEP);
		}
		options.flush(options.sim.tick, options.emitCallbacks, suppressedCallbacks, recoveryCallbacks);

		if (segment.resetMove) {
			options.apply(segment.resetMove);
			if (options.emitCallbacks) options.onApplied?.(segment.resetMove);
		}
	}
}
