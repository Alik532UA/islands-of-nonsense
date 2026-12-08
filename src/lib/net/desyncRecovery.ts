import type { Simulation } from '$lib/engine/simulation';
import type { Move, MovePayload, RoomTransport } from './roomTypes';
import { computeSimStateSignature } from './simulationChecksum';
import { MAX_CATCHUP_TICKS } from './syncReplay';

export interface DesyncRecoveryStatus {
	phase: 'paused' | 'replaying' | 'verifying' | 'countdown' | 'resumed' | 'failed';
	tick: number;
	progress: number;
	readyPlayers: number;
	totalPlayers: number;
	countdown: number | null;
	offendingUids: string[];
	offlineUids: string[];
	retryAfterMs: number;
}

export interface DesyncRecoveryContext {
	localUid: string;
	getSim: () => Simulation;
	getTransport: () => RoomTransport;
	getUidToSlot: () => ReadonlyMap<string, number>;
	getTargetTick: () => number | null | undefined;
	getCoordinatorUid: () => string | null | undefined;
	getCalibratedNowMs?: () => number;
	canCreateResyncSimulation: () => boolean;
	isResyncInProgress: () => boolean;
	resyncToTick: (
		targetTick: number,
		mismatchTick: number,
		generation: number,
		onProgress: (progress: number) => void
	) => Promise<boolean>;
	dispatch: (type: string, payload?: Partial<MovePayload>) => Promise<boolean>;
	processMoves: (moves: Move[]) => void;
	getSimChecksum: () => string;
	getCheckpoint: (tick: number) => string | undefined;
	getRawCheckpoint: (tick: number) => string | undefined;
	recordCheckpointChecksum: () => string;
	recordChecksumVote: (tick: number, uid: string, checksum: string) => string[];
	queuePendingChecksum: (tick: number, peerUid: string, checksum: string) => void;
	logSyncEvent: (event: string, data?: Record<string, unknown>) => void;
	onCommandApplied: (move: Move) => void;
	onDesync: (info: { tick: number; localChecksum: string; remoteChecksum: string }) => void;
	onPauseChange: (paused: boolean, failed: boolean) => void;
	onRecoveryChange: (status: DesyncRecoveryStatus) => void;
}

const DESYNC_RESYNC_COOLDOWN_TICKS = 300;
const RESYNC_PROGRESS_TIMEOUT_MS = 30_000;
const MAX_RECOVERY_TICK_DRIFT = 600;
const RECOVERY_OFFLINE_GRACE_MS = 5000;
const RECOVERY_REQUEST_COOLDOWN_MS = 5000;
const MAX_HISTORY_CHANGE_REPLAYS = 3;

/**
 * Coordinates deterministic lockstep desync recovery across participants:
 * manages the room-wide pause/verify/countdown/resume barrier, spectator local
 * recovery, offline-player grace windows, and retry rate limiting.
 */
export class DesyncRecoveryController {
	public isPaused = false;
	public hasFailed = false;
	public isSpectatorRecovery = false;

	private ctx: DesyncRecoveryContext;
	private desyncRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
	private lastRecoveryTick = 0;
	private lastDesyncResyncTick = -1;
	private generation = 0;
	private readyUids = new Set<string>();
	private countdownTimer: ReturnType<typeof setInterval> | null = null;
	private offlineTimer: ReturnType<typeof setTimeout> | null = null;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private onlineUids: Set<string> | null = null;
	private offendingUids: string[] = [];
	private recoverySeq: number | null = null;
	private coordinatorUid: string | null = null;
	private targetTick = 0;
	private checksums = new Map<string, string>();
	private localChecksum: string | null = null;
	private readySent = false;
	private lastReadyAt = 0;
	private historyChanged = false;
	private countdownStarted = false;
	private countdownComplete = false;
	private retryAt = 0;
	private pendingBegin: Move | null = null;
	private pendingResume: Move | null = null;

	constructor(ctx: DesyncRecoveryContext) {
		this.ctx = ctx;
	}

	public resetCooldownState(): void {
		this.lastDesyncResyncTick = -1;
	}

	public isCurrentGeneration(generation: number): boolean {
		return generation === this.generation;
	}

	public setOnlinePlayers(onlineUids: readonly string[]): void {
		this.onlineUids = onlineUids.includes(this.ctx.localUid) ? new Set(onlineUids) : null;
		this.updatePresenceGrace();
		if (this.isPaused && this.hasFailed) {
			this.emitStatus('failed', 0);
			return;
		}
		if (
			this.isPaused &&
			!this.hasFailed &&
			this.countdownComplete &&
			!this.pendingResume &&
			this.getEffectiveCoordinatorUid() === this.ctx.localUid &&
			this.hasMatchingChecksums() &&
			this.hasAllReady()
		) {
			void this.sendRecoveryMove('RESYNC_RESUME').catch((error: unknown) =>
				this.fail(`resume: ${String(error)}`)
			);
		}
	}

	private getNowMs(): number {
		return this.ctx.getCalibratedNowMs?.() ?? this.ctx.getTransport().now();
	}

	private getEffectiveCoordinatorUid(): string | null {
		return this.ctx.getCoordinatorUid() ?? this.coordinatorUid;
	}

	public retry(): void {
		if (!this.isPaused || !this.hasFailed || this.ctx.isResyncInProgress()) return;
		if (this.getRetryAfterMs() > 0) return;
		this.requestRecovery(this.lastRecoveryTick);
	}

	public onGameplayMoveDuringPause(move: Move): void {
		// An ordinary resume cannot bypass the recovery barrier.
		if (move.type === 'RESUME') return;
		this.historyChanged = true;
		if (!this.ctx.isResyncInProgress() && this.localChecksum !== null) {
			this.fail('gameplay command received during verification');
		}
	}

	public onResyncFinished(): void {
		const pending = this.pendingBegin;
		this.pendingBegin = null;
		if (pending && this.isPaused && !this.hasFailed) {
			this.beginRecovery(pending, pending.payload?.tick ?? this.lastRecoveryTick);
		}
	}

	public handleChecksumMismatch(
		tick: number,
		localChecksum: string,
		remoteChecksum: string,
		remoteUid?: string
	): void {
		const sim = this.ctx.getSim();
		const rawAtTick = this.ctx.getRawCheckpoint(tick) ?? computeSimStateSignature(sim).raw;
		const currentVotes = remoteUid
			? this.ctx.recordChecksumVote(tick, remoteUid, remoteChecksum)
			: [];
		this.offendingUids = currentVotes.length
			? currentVotes
			: [this.ctx.localUid, ...(remoteUid ? [remoteUid] : [])];
		this.ctx.logSyncEvent('CHECKSUM_MISMATCH', {
			mismatchTick: tick,
			localChecksum,
			remoteChecksum,
			rawAtTick,
			offendingUids: this.offendingUids
		});
		if (this.isPaused || this.ctx.isResyncInProgress()) {
			this.emitStatus('replaying', 0);
			return;
		}
		const canAttemptRecovery =
			this.ctx.canCreateResyncSimulation() &&
			!this.ctx.isResyncInProgress() &&
			(this.lastDesyncResyncTick < 0 ||
				sim.tick - this.lastDesyncResyncTick >= DESYNC_RESYNC_COOLDOWN_TICKS);

		this.ctx.onDesync({ tick, localChecksum, remoteChecksum });
		if (canAttemptRecovery) {
			this.lastDesyncResyncTick = sim.tick;
			this.requestRecovery(sim.tick);
		} else {
			this.setPaused(true);
			this.fail('automatic recovery unavailable');
		}
	}

	public requestRecovery(targetTick: number): void {
		const sim = this.ctx.getSim();
		const serverTarget = this.ctx.getTargetTick();
		if (typeof serverTarget === 'number' && Number.isFinite(serverTarget)) {
			targetTick = Math.max(targetTick, serverTarget);
		}
		targetTick = Math.max(0, Math.floor(targetTick));
		this.retryAt = Math.max(this.retryAt, this.getNowMs() + RECOVERY_REQUEST_COOLDOWN_MS);
		this.lastRecoveryTick = targetTick;
		if (targetTick > MAX_CATCHUP_TICKS) {
			this.setPaused(true);
			this.fail('recovery target exceeds replay limit');
			return;
		}
		if (!this.ctx.getUidToSlot().has(this.ctx.localUid)) {
			this.isSpectatorRecovery = true;
			this.setPaused(true);
			const generation = ++this.generation;
			this.emitStatus('paused', 0, null, targetTick);
			void this.performSpectatorRecovery(generation, targetTick);
			return;
		}
		if (this.hasFailed) this.recoverySeq = null;
		this.setPaused(true);
		const generation = this.generation;
		const coordinatorUid = this.ctx.getCoordinatorUid();
		const isCoordinator = coordinatorUid === undefined || coordinatorUid === this.ctx.localUid;
		const type = isCoordinator ? 'RESYNC_BEGIN' : 'RESYNC_REQUEST';
		const payload: Partial<MovePayload> = isCoordinator
			? { tick: targetTick }
			: { tick: sim.tick, checksum: this.ctx.getSimChecksum() };
		void this.ctx
			.dispatch(type, payload)
			.then((success) => {
				if (!success && generation === this.generation) {
					this.fail('recovery request rejected');
				}
			})
			.catch((error: unknown) => {
				if (generation === this.generation) {
					this.fail(`recovery request: ${String(error)}`);
				}
			});
	}

	public handleRecoveryRequest(move: Move): void {
		const coordinatorUid = this.ctx.getCoordinatorUid();
		if (
			!coordinatorUid ||
			coordinatorUid !== this.ctx.localUid ||
			!this.ctx.getUidToSlot().has(move.by)
		) {
			return;
		}
		const sim = this.ctx.getSim();
		const { tick, checksum } = move.payload ?? {};
		if (
			typeof tick !== 'number' ||
			!Number.isInteger(tick) ||
			tick < 0 ||
			tick > MAX_CATCHUP_TICKS ||
			typeof checksum !== 'string' ||
			Math.abs(tick - sim.tick) > MAX_RECOVERY_TICK_DRIFT
		) {
			return;
		}
		const localChecksum =
			tick === sim.tick ? this.ctx.recordCheckpointChecksum() : this.ctx.getCheckpoint(tick);
		if (!localChecksum) {
			if (tick > sim.tick) {
				this.ctx.queuePendingChecksum(tick, move.by, checksum);
			}
			return;
		}
		if (localChecksum === checksum) return;

		this.offendingUids = [this.ctx.localUid, move.by];
		this.ctx.logSyncEvent('RECOVERY_REQUEST_CONFIRMED', {
			by: move.by,
			tick,
			localChecksum,
			remoteChecksum: checksum
		});
		this.requestRecovery(tick);
	}

	public handleRecoveryMove(move: Move): boolean {
		const p = move.payload ?? {};
		if (!this.ctx.getUidToSlot().has(move.by) || typeof p.tick !== 'number') return false;
		if (move.type === 'RESYNC_BEGIN') {
			const coordinatorUid = this.ctx.getCoordinatorUid();
			if (coordinatorUid && move.by !== coordinatorUid) {
				this.ctx.logSyncEvent('RESYNC_BEGIN_REJECTED', {
					by: move.by,
					reason: 'not recovery coordinator'
				});
				return false;
			}
			const referenceTick = this.isPaused ? this.lastRecoveryTick : this.ctx.getSim().tick;
			const serverTarget = this.ctx.getTargetTick();
			const maxAllowedTick =
				Math.max(
					referenceTick,
					typeof serverTarget === 'number' && Number.isFinite(serverTarget) ? serverTarget : 0
				) + MAX_RECOVERY_TICK_DRIFT;
			const isAuthoritativeCoordinator = Boolean(coordinatorUid && move.by === coordinatorUid);
			const tooFarAhead = p.tick > maxAllowedTick;
			const tooFarBehind =
				!isAuthoritativeCoordinator && p.tick < referenceTick - MAX_RECOVERY_TICK_DRIFT;
			const invalidUntrustedJump =
				!coordinatorUid && Math.abs(p.tick - referenceTick) > MAX_RECOVERY_TICK_DRIFT;
			if (
				p.tick < 0 ||
				p.tick > MAX_CATCHUP_TICKS ||
				tooFarAhead ||
				tooFarBehind ||
				invalidUntrustedJump
			) {
				this.ctx.logSyncEvent('RESYNC_BEGIN_REJECTED', { by: move.by, tick: p.tick });
				return false;
			}
			if (this.recoverySeq !== null && move.seq <= this.recoverySeq) return false;
			if (this.pendingBegin && move.seq <= this.pendingBegin.seq) return false;
			if (this.ctx.isResyncInProgress()) {
				this.pendingBegin = move;
				this.generation++;
				this.isSpectatorRecovery = false;
				this.recoverySeq = null;
				this.localChecksum = null;
				this.readyUids.clear();
				this.setPaused(true);
				this.clearCountdown();
				this.emitStatus('paused', 0, null, p.tick);
				return true;
			}
			this.beginRecovery(move, p.tick);
			return true;
		}
		if (
			!this.isPaused ||
			this.hasFailed ||
			p.recoverySeq !== this.recoverySeq ||
			p.tick !== this.targetTick
		) {
			return false;
		}
		if (move.type === 'RESYNC_CHECKSUM' && typeof p.checksum === 'string') {
			this.checksums.set(move.by, p.checksum);
			this.ctx.logSyncEvent('RESYNC_CHECKSUM_RX', {
				by: move.by.slice(0, 8),
				count: this.checksums.size
			});
			this.maybeVerify();
			return true;
		}
		if (move.type === 'RESYNC_READY') {
			this.readyUids.add(move.by);
			this.ctx.logSyncEvent('RESYNC_READY_RX', {
				by: move.by.slice(0, 8),
				ready: this.readyUids.size
			});
			this.lastReadyAt = Math.max(
				this.lastReadyAt,
				typeof move.at === 'number' ? move.at : this.getNowMs()
			);
			this.maybeStartCountdown();
			if (this.localChecksum !== null && !this.countdownStarted) {
				this.emitStatus('verifying', 1, null, this.targetTick);
			}
			return true;
		}
		if (
			move.type === 'RESYNC_RESUME' &&
			(move.by === this.coordinatorUid || move.by === this.getEffectiveCoordinatorUid())
		) {
			if (this.completeResume()) return true;
			this.pendingResume = move;
		}
		return false;
	}

	public fail(reason: string): void {
		if (!this.isPaused || this.hasFailed) return;
		this.ctx.logSyncEvent('DESYNC_RECOVERY_FAILED', { reason });
		this.hasFailed = true;
		this.generation++;
		this.updatePresenceGrace();
		this.clearRecoveryTimer();
		this.clearCountdown();
		this.armRetryTimer();
		this.ctx.getSim().isRunning = false;
		this.emitStatus('failed', 0);
		this.ctx.onPauseChange(true, true);
	}

	public clearOffenders(): void {
		this.offendingUids = [];
	}

	public dispose(): void {
		this.generation++;
		if (this.offlineTimer) clearTimeout(this.offlineTimer);
		this.offlineTimer = null;
		this.clearRetryTimer();
		this.pendingBegin = null;
		this.pendingResume = null;
		this.clearRecoveryTimer();
		this.clearCountdown();
	}

	private clearRecoveryTimer(): void {
		if (this.desyncRecoveryTimer) {
			clearTimeout(this.desyncRecoveryTimer);
			this.desyncRecoveryTimer = null;
		}
	}

	private armRecoveryTimer(): void {
		this.clearRecoveryTimer();
		this.desyncRecoveryTimer = setTimeout(() => {
			if (this.isPaused) {
				this.ctx.logSyncEvent('DESYNC_RECOVERY_TIMEOUT', { tick: this.ctx.getSim().tick });
				this.fail('timeout');
			}
		}, RESYNC_PROGRESS_TIMEOUT_MS);
	}

	private clearCountdown(): void {
		if (this.countdownTimer) {
			clearInterval(this.countdownTimer);
			this.countdownTimer = null;
		}
	}

	private getRetryAfterMs(): number {
		return Math.max(0, Math.ceil(this.retryAt - this.getNowMs()));
	}

	private clearRetryTimer(): void {
		if (!this.retryTimer) return;
		clearTimeout(this.retryTimer);
		this.retryTimer = null;
	}

	private armRetryTimer(): void {
		this.clearRetryTimer();
		const delay = this.getRetryAfterMs();
		if (delay <= 0 || !this.isPaused || !this.hasFailed) return;
		this.retryTimer = setTimeout(() => {
			this.retryTimer = null;
			if (this.isPaused && this.hasFailed) {
				this.emitStatus('failed', 0);
			}
		}, delay);
	}

	private getOfflinePlayers(): string[] {
		if (!this.onlineUids || this.isSpectatorRecovery) return [];
		return [...this.ctx.getUidToSlot().keys()].filter((uid) => !this.onlineUids?.has(uid));
	}

	private updatePresenceGrace(): void {
		if (!this.isPaused || this.hasFailed || !this.getOfflinePlayers().length) {
			if (this.offlineTimer) clearTimeout(this.offlineTimer);
			this.offlineTimer = null;
			return;
		}
		if (this.offlineTimer) return;
		this.offlineTimer = setTimeout(() => {
			this.offlineTimer = null;
			if (this.getOfflinePlayers().length) {
				this.fail('participant offline');
			}
		}, RECOVERY_OFFLINE_GRACE_MS);
	}

	private emitStatus(
		phase: DesyncRecoveryStatus['phase'],
		progress: number,
		countdown: number | null = null,
		tick = this.ctx.getSim().tick
	): void {
		const uidCount = this.ctx.getUidToSlot().size;
		this.ctx.onRecoveryChange({
			phase,
			tick,
			progress: Math.max(0, Math.min(1, progress)),
			readyPlayers: this.readyUids.size,
			totalPlayers: Math.max(2, uidCount || 2),
			countdown,
			offendingUids: [...this.offendingUids],
			offlineUids: this.getOfflinePlayers(),
			retryAfterMs: this.getRetryAfterMs()
		});
	}

	private setPaused(paused: boolean): void {
		const sim = this.ctx.getSim();
		if (paused) {
			const changed = !this.isPaused;
			this.isPaused = true;
			this.hasFailed = false;
			sim.isRunning = false;
			if (changed) {
				this.lastRecoveryTick = sim.tick;
				this.ctx.logSyncEvent('DESYNC_PAUSE', { tick: sim.tick });
			}
			this.armRecoveryTimer();
			this.updatePresenceGrace();
			this.ctx.onPauseChange(true, false);
		} else {
			this.clearRecoveryTimer();
			this.clearCountdown();
			this.clearRetryTimer();
			if (!this.isPaused && !this.hasFailed) return;
			this.isPaused = false;
			this.hasFailed = false;
			this.updatePresenceGrace();
			sim.isRunning = true;
			this.ctx.logSyncEvent('DESYNC_RESUME', { tick: sim.tick });
			this.ctx.onPauseChange(false, false);
		}
	}

	private beginRecovery(move: Move, targetTick: number): void {
		const generation = ++this.generation;
		this.isSpectatorRecovery = false;
		this.recoverySeq = move.seq;
		this.coordinatorUid = move.by;
		this.targetTick = targetTick;
		this.lastRecoveryTick = targetTick;
		this.readyUids.clear();
		this.checksums.clear();
		this.localChecksum = null;
		this.readySent = false;
		this.lastReadyAt = 0;
		this.historyChanged = false;
		this.countdownStarted = false;
		this.countdownComplete = false;
		this.retryAt = Math.max(
			this.retryAt,
			(typeof move.at === 'number' ? move.at : this.getNowMs()) + RECOVERY_REQUEST_COOLDOWN_MS
		);
		this.pendingResume = null;
		this.clearCountdown();
		this.setPaused(true);
		this.emitStatus('paused', 0, null, targetTick);
		void this.performRecovery(generation, targetTick);
	}

	private async sendRecoveryMove(type: string, payload: Partial<MovePayload> = {}): Promise<void> {
		const recoverySeq = this.recoverySeq;
		if (recoverySeq === null) throw new Error('No active recovery');
		const success = await this.ctx.dispatch(type, {
			...payload,
			tick: this.targetTick,
			recoverySeq
		});
		if (!success) throw new Error(`${type} was rejected`);
	}

	private completeResume(): boolean {
		if (
			!this.isPaused ||
			this.hasFailed ||
			!this.countdownComplete ||
			!this.hasMatchingChecksums() ||
			!this.hasAllReady()
		) {
			return false;
		}
		this.pendingResume = null;
		this.recoverySeq = null;
		this.coordinatorUid = null;
		this.setPaused(false);
		this.emitStatus('resumed', 1, 0);
		return true;
	}

	private hasMatchingChecksums(): boolean {
		const uidToSlot = this.ctx.getUidToSlot();
		return (
			this.localChecksum !== null &&
			uidToSlot.size > 0 &&
			[...uidToSlot.keys()].every((uid) => this.checksums.get(uid) === this.localChecksum)
		);
	}

	private hasAllReady(): boolean {
		return [...this.ctx.getUidToSlot().keys()].every((uid) => this.readyUids.has(uid));
	}

	private maybeVerify(): void {
		if (!this.isPaused || this.hasFailed || !this.localChecksum) return;
		if ([...this.checksums.values()].some((checksum) => checksum !== this.localChecksum)) {
			this.fail('post-replay checksum mismatch');
			return;
		}
		if (!this.hasMatchingChecksums()) return;
		if (!this.ctx.getUidToSlot().has(this.ctx.localUid)) {
			this.maybeStartCountdown();
			return;
		}
		if (this.readySent) return;
		this.readySent = true;
		const generation = this.generation;
		void Promise.resolve()
			.then(() => {
				if (generation === this.generation) return this.sendRecoveryMove('RESYNC_READY');
			})
			.catch((error: unknown) => {
				if (generation === this.generation) {
					this.fail(`ready: ${String(error)}`);
				}
			});
	}

	private async replayUntilHistoryStable(
		generation: number,
		targetTick: number,
		isActive: () => boolean
	): Promise<'ok' | 'stale' | 'failed'> {
		const transport = this.ctx.getTransport();
		for (let attempt = 0; attempt <= MAX_HISTORY_CHANGE_REPLAYS; attempt++) {
			if (transport.fetchMoves) {
				const serverMoves = await transport.fetchMoves();
				this.ctx.processMoves(serverMoves);
			}
			if (generation !== this.generation || !isActive()) return 'stale';
			this.historyChanged = false;
			const recovered = await this.ctx.resyncToTick(
				targetTick,
				targetTick,
				generation,
				(progress) => {
					if (generation === this.generation) {
						this.armRecoveryTimer();
						this.emitStatus('replaying', progress, null, targetTick);
					}
				}
			);
			if (generation !== this.generation) return 'stale';
			if (!recovered || this.ctx.getSim().tick !== targetTick) {
				return 'failed';
			}
			if (!this.historyChanged) {
				return 'ok';
			}
			if (attempt < MAX_HISTORY_CHANGE_REPLAYS) {
				this.ctx.logSyncEvent('RESYNC_HISTORY_CHANGED_RETRY', {
					attempt: attempt + 1,
					targetTick
				});
			}
		}
		return 'failed';
	}

	private async performRecovery(generation: number, targetTick: number): Promise<void> {
		try {
			const status = await this.replayUntilHistoryStable(
				generation,
				targetTick,
				() => this.isPaused
			);
			if (status === 'stale') return;
			if (status === 'failed') {
				this.fail('replay incomplete or history changed');
				return;
			}
			this.localChecksum = this.ctx.getSimChecksum();
			this.emitStatus('verifying', 1, null, targetTick);
			if (this.ctx.getUidToSlot().has(this.ctx.localUid)) {
				await this.sendRecoveryMove('RESYNC_CHECKSUM', { checksum: this.localChecksum });
			}
			this.maybeVerify();
		} catch (error) {
			if (generation === this.generation) {
				this.fail(`replay: ${String(error)}`);
			}
		}
	}

	private async performSpectatorRecovery(generation: number, targetTick: number): Promise<void> {
		try {
			if (targetTick > MAX_CATCHUP_TICKS) throw new Error('recovery target exceeds replay limit');
			const status = await this.replayUntilHistoryStable(
				generation,
				targetTick,
				() => this.isSpectatorRecovery
			);
			if (status === 'stale') return;
			if (status === 'failed') {
				this.fail('spectator replay incomplete or history changed');
				return;
			}
			this.setPaused(false);
			this.isSpectatorRecovery = false;
			this.emitStatus('resumed', 1, 0);
		} catch (error) {
			if (generation === this.generation) {
				this.fail(`spectator replay: ${String(error)}`);
			}
		}
	}

	private maybeStartCountdown(): void {
		if (
			!this.isPaused ||
			this.hasFailed ||
			this.countdownTimer ||
			this.countdownStarted ||
			!this.hasMatchingChecksums() ||
			!this.hasAllReady()
		) {
			return;
		}

		const remainingMs = Math.max(0, 3000 - (this.getNowMs() - this.lastReadyAt));
		const deadline = Date.now() + remainingMs;
		this.countdownStarted = true;
		this.emitStatus('countdown', 1, Math.ceil(remainingMs / 1000));
		this.countdownTimer = setInterval(() => {
			const countdown = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
			if (Date.now() >= deadline) {
				this.clearCountdown();
				this.countdownComplete = true;
				this.emitStatus('countdown', 1, 0);
				const pending = this.pendingResume;
				if (pending && this.completeResume()) {
					this.ctx.onCommandApplied({
						...pending,
						at: Math.max(pending.at ?? 0, this.lastReadyAt + 3000)
					});
				} else if (this.getEffectiveCoordinatorUid() === this.ctx.localUid) {
					void this.sendRecoveryMove('RESYNC_RESUME').catch((error: unknown) =>
						this.fail(`resume: ${String(error)}`)
					);
				}
				return;
			}
			this.emitStatus('countdown', 1, countdown);
		}, 250);
	}
}
