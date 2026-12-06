import type { Simulation } from './simulation';
import type { MatchReplayData } from './replaySerializer';
import { applyReplayActionToSim } from './replayPlayback';

export const FIXED_STEP_SEC = 1 / 60;
export const CHECKPOINT_RECORD_INTERVAL_TICKS = 30;
export const CHECKSUM_BROADCAST_INTERVAL_TICKS = 900;

export interface BattleLoopSync {
	localSlot: number;
	flushTick: (tick: number) => number;
	recordCheckpointChecksum: () => string;
	broadcastChecksum: (tick: number) => Promise<boolean>;
}

export interface BattleLoopHooks {
	getSim: () => Simulation;
	getMatchSync: () => BattleLoopSync | null;
	getServerTargetTick: () => number | null;
	isOnlineSpectator: () => boolean;
	isSettingsOpen: () => boolean;
	isReplayMode: () => boolean;
	getReplayData: () => MatchReplayData | null;
	getReplayCursor: () => number;
	setReplayCursor: (next: number) => void;
	stepOfflineBots: (dt: number) => void;
	onStepsExecuted: (sim: Simulation) => void;
	onUiSync: (uiTick: number) => void;
}

/**
 * Coordinates fixed-timestep simulation stepping, online server-clock catchup,
 * replay action injection, offline bot updates, staggered checksum sync, and UI throttling.
 */
export class BattleLoopController {
	private lastTime = 0;
	private lastUiTickTime = 0;
	private lastStateVersion = -1;
	private lastCheckpointTick = -1;
	private accumulator = 0;

	constructor(
		private hooks: BattleLoopHooks,
		initialTime = 0
	) {
		this.lastTime = initialTime;
	}

	public resetClock(now: number): void {
		this.lastTime = now;
		this.accumulator = 0;
	}

	public stepFrame(now: number): number {
		const rawDelta = Math.min(0.25, Math.max(0, (now - this.lastTime) / 1000));
		this.lastTime = now;

		const sim = this.hooks.getSim();
		const matchSync = this.hooks.getMatchSync();
		if (!sim.isRunning || (!matchSync && this.hooks.isSettingsOpen())) {
			return 0;
		}

		let stepsCount = 0;
		const subDt = matchSync
			? FIXED_STEP_SEC
			: sim.speed >= 50
				? 1 / 15
				: sim.speed >= 10
					? 1 / 30
					: FIXED_STEP_SEC;

		const serverTargetTick = this.hooks.getServerTargetTick();
		if (matchSync && serverTargetTick !== null) {
			const maxCatchupSteps = 12;
			while (sim.tick < serverTargetTick && stepsCount < maxCatchupSteps) {
				matchSync.flushTick(sim.tick);
				sim.step(FIXED_STEP_SEC);
				this.maybeSyncChecksum(sim, matchSync, serverTargetTick);
				stepsCount++;
			}
			this.accumulator = 0;
		} else {
			const stepMultiplier = matchSync ? 1 : sim.speed;
			this.accumulator += rawDelta * stepMultiplier;
			const maxStepsPerFrame = matchSync ? 8 : sim.speed >= 50 ? 15 : sim.speed >= 10 ? 12 : 8;
			const replayMode = this.hooks.isReplayMode();
			const replayData = this.hooks.getReplayData();

			while (this.accumulator >= subDt && stepsCount < maxStepsPerFrame) {
				if (matchSync) {
					matchSync.flushTick(sim.tick);
				} else if (replayMode && replayData) {
					let cursor = this.hooks.getReplayCursor();
					while (
						cursor < replayData.actions.length &&
						replayData.actions[cursor].tick <= sim.tick
					) {
						applyReplayActionToSim(sim, replayData.actions[cursor++]);
					}
					this.hooks.setReplayCursor(cursor);
				}
				sim.step(subDt);
				this.maybeSyncChecksum(sim, matchSync, null);
				this.accumulator -= subDt;
				stepsCount++;
			}
			if (this.accumulator > subDt * 2) {
				this.accumulator = 0;
			}
		}

		if (stepsCount > 0 && !sim.winner && !matchSync && !this.hooks.isReplayMode()) {
			this.hooks.stepOfflineBots(stepsCount * subDt);
		}

		if (stepsCount > 0) {
			this.hooks.onStepsExecuted(sim);
			const stateChanged = sim.stateVersion !== this.lastStateVersion;
			if (stateChanged || now - this.lastUiTickTime >= 80) {
				this.lastUiTickTime = now;
				this.lastStateVersion = sim.stateVersion;
				this.hooks.onUiSync(sim.tick + sim.stateVersion);
			}
		} else {
			this.hooks.onUiSync(sim.stateVersion);
		}

		return stepsCount;
	}

	private maybeSyncChecksum(
		sim: Simulation,
		matchSync: BattleLoopSync | null,
		serverTargetTick: number | null
	): void {
		if (!matchSync || sim.tick <= 0) return;
		if (sim.tick < this.lastCheckpointTick) {
			this.lastCheckpointTick = -1;
		}
		if (sim.tick === this.lastCheckpointTick) return;
		if (sim.tick % CHECKPOINT_RECORD_INTERVAL_TICKS !== 0) return;
		this.lastCheckpointTick = sim.tick;

		matchSync.recordCheckpointChecksum();
		const isNearLive = serverTargetTick === null || serverTargetTick - sim.tick <= 30;
		const slotOffset = (Math.max(1, matchSync.localSlot) - 1) * CHECKPOINT_RECORD_INTERVAL_TICKS;
		const checkpointTick = sim.tick - slotOffset;
		if (
			!this.hooks.isOnlineSpectator() &&
			checkpointTick > 0 &&
			checkpointTick % CHECKSUM_BROADCAST_INTERVAL_TICKS === 0 &&
			isNearLive
		) {
			void matchSync.broadcastChecksum(checkpointTick);
		}
	}
}
