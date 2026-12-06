import type { Simulation } from '$lib/engine/simulation';
import type { PlayerState } from '$lib/engine/types';
import type { Move, MovePayload, RoomTransport } from './roomTypes';
import { validatePlayerMove } from './actionValidation';
import { computeSimStateChecksum, computeSimStateSignature } from './simulationChecksum';
import { reconstructRecoveryHistory } from './recoveryHistory';
import { ChecksumTracker } from './checksumTracker';
import { buildForensicLog, buildHistoryDigest } from './syncDiagnostics';
import { MAX_CATCHUP_TICKS, replayMoves, replayMovesAsync } from './syncReplay';
import { DesyncRecoveryController, type DesyncRecoveryStatus } from './desyncRecovery';
export { computeSimStateChecksum, computeSimStateSignature } from './simulationChecksum';
export type { DesyncRecoveryStatus } from './desyncRecovery';

export interface MatchSyncOptions {
	sim: Simulation;
	transport: RoomTransport;
	localUid: string;
	localTeam: 'west' | 'east';
	localSlot?: number;
	uidToSlot?: Record<string, number>;
	commandLeadTicks?: number;
	getTargetTick?: () => number | null;
	getRecoveryCoordinatorUid?: () => string | null;
	createResyncSimulation?: () => Simulation | null;
	onSimResynced?: (sim: Simulation) => void;
	onCommandApplied?: (move: Move) => void;
	onGone?: (reason: string) => void;
	onPeerStatusChange?: (status: { peerUid: string; online: boolean }) => void;
	onPeerPing?: (ping: { peerUid: string; rtt: number }) => void;
	onDesync?: (info: { tick: number; localChecksum: string; remoteChecksum: string }) => void;
	onDesyncPauseChange?: (paused: boolean, failed: boolean) => void;
	onDesyncRecoveryChange?: (status: DesyncRecoveryStatus) => void;
}

const TELEMETRY_SEQ_SOFT_LIMIT = 900_000;

const IMMEDIATE_MOVE_TYPES = new Set([
	'HEARTBEAT',
	'CHECKSUM',
	'CHAT',
	'lead',
	'RESYNC_REQUEST',
	'RESUME',
	'NEXT_ROUND',
	'RESTART_MATCH',
	'RESYNC_BEGIN',
	'RESYNC_CHECKSUM',
	'RESYNC_READY',
	'RESYNC_RESUME'
]);

const TELEMETRY_MOVE_TYPES = new Set([
	'HEARTBEAT',
	'CHECKSUM',
	'CHAT',
	'lead',
	'RESYNC_REQUEST',
	'RESYNC_BEGIN',
	'RESYNC_CHECKSUM',
	'RESYNC_READY',
	'RESYNC_RESUME'
]);

/**
 * Deterministic RTS match synchronizer.
 * Ingests local player commands, serializes them as monotonic Move records over RoomTransport,
 * executes remote and local commands deterministically at scheduled simulation ticks,
 * and validates lockstep parity on matching simulation ticks.
 */
export class MatchSync {
	public sim: Simulation;
	public transport: RoomTransport;
	public localUid: string;
	public localTeam: 'west' | 'east';
	public localSlot: number;

	private commandLeadTicks: number;
	private getTargetTick?: () => number | null;
	private getRecoveryCoordinatorUid?: () => string | null;
	private createResyncSimulation?: () => Simulation | null;
	private onSimResynced?: (sim: Simulation) => void;
	private uidToSlot = new Map<string, number>();
	private hydrated = false;
	private resyncInProgress = false;
	private nextSeq = 1;
	private appliedSeq = 0;
	private processedSeqs = new Set<number>();
	private unwatch: (() => void) | null = null;
	private onCommandApplied?: (move: Move) => void;
	private onPeerStatusChange?: (status: { peerUid: string; online: boolean }) => void;
	private onPeerPing?: (ping: { peerUid: string; rtt: number }) => void;
	private peerSeen = new Map<string, number>();
	private peerRtt = new Map<string, number>();
	private checksums = new ChecksumTracker();
	private pendingMoves: Move[] = [];
	private appliedHistory: Move[] = [];
	private syncLog: string[] = [];
	private lastDispatchMs = 0;
	private outboundInFlight = 0;
	private outboundQueue: Promise<void> = Promise.resolve();
	private disposed = false;
	private recovery: DesyncRecoveryController;

	constructor(options: MatchSyncOptions) {
		this.sim = options.sim;
		this.transport = options.transport;
		this.localUid = options.localUid;
		this.localTeam = options.localTeam;
		this.localSlot = options.localSlot ?? (options.localTeam === 'east' ? 2 : 1);
		this.commandLeadTicks = Math.max(0, Math.floor(options.commandLeadTicks ?? 0));
		this.getTargetTick = options.getTargetTick;
		this.getRecoveryCoordinatorUid = options.getRecoveryCoordinatorUid;
		this.createResyncSimulation = options.createResyncSimulation;
		this.onSimResynced = options.onSimResynced;
		if (options.uidToSlot) {
			this.setRosterSlots(options.uidToSlot);
		}
		this.onCommandApplied = options.onCommandApplied;
		this.onPeerStatusChange = options.onPeerStatusChange;
		this.onPeerPing = options.onPeerPing;

		this.recovery = new DesyncRecoveryController({
			localUid: this.localUid,
			getSim: () => this.sim,
			getTransport: () => this.transport,
			getUidToSlot: () => this.uidToSlot,
			getTargetTick: () => this.getTargetTick?.(),
			getCoordinatorUid: () => this.getRecoveryCoordinatorUid?.(),
			canCreateResyncSimulation: () => Boolean(this.createResyncSimulation),
			isResyncInProgress: () => this.resyncInProgress,
			resyncToTick: (targetTick, mismatchTick, generation, onProgress) =>
				this.resyncSimulationToTickAsync(targetTick, mismatchTick, generation, onProgress),
			dispatch: (type, payload) => this.dispatch(type, payload),
			processMoves: (moves) => this.processMoves(moves),
			getSimChecksum: () => this.getSimChecksum(),
			getCheckpoint: (tick) => this.checksums.getCheckpoint(tick),
			getRawCheckpoint: (tick) => this.checksums.getRaw(tick),
			recordCheckpointChecksum: () => this.recordCheckpointChecksum(),
			recordChecksumVote: (tick, uid, checksum) => this.checksums.recordVote(tick, uid, checksum),
			queuePendingChecksum: (tick, peerUid, checksum) =>
				this.checksums.queuePending(tick, { peerUid, checksum }),
			logSyncEvent: (event, data) => this.logSyncEvent(event, data),
			onCommandApplied: (move) => this.onCommandApplied?.(move),
			onDesync: (info) => options.onDesync?.(info),
			onPauseChange: (paused, failed) => options.onDesyncPauseChange?.(paused, failed),
			onRecoveryChange: (status) => options.onDesyncRecoveryChange?.(status)
		});

		this.unwatch = this.transport.watch(
			(snapshot) => {
				if (snapshot.moves.length === 0 && (this.appliedSeq > 0 || this.processedSeqs.size > 0)) {
					this.appliedSeq = 0;
					this.nextSeq = 1;
					this.processedSeqs.clear();
					this.pendingMoves = [];
					this.appliedHistory = [];
					this.checksums.reset();
					this.recovery.resetCooldownState();
				}
				this.processMoves(snapshot.moves);
				this.checkMembers(snapshot.members);
			},
			(reason) => {
				options.onGone?.(reason);
			}
		);
	}

	public get isPausedForDesync(): boolean {
		return this.recovery.isPaused;
	}

	public get desyncRecoveryFailed(): boolean {
		return this.recovery.hasFailed;
	}

	public get isLocalSpectatorRecovery(): boolean {
		return this.recovery.isSpectatorRecovery;
	}

	private logSyncEvent(event: string, data?: Record<string, unknown>) {
		const entry = data
			? `[t=${this.sim.tick}] ${event} ${JSON.stringify(data)}`
			: `[t=${this.sim.tick}] ${event}`;
		this.syncLog.push(entry);
		if (this.syncLog.length > 250) {
			this.syncLog.shift();
		}
	}

	getHistoryDigest(): { count: number; hash: string } {
		return buildHistoryDigest(this.appliedHistory);
	}

	public setOnlinePlayers(onlineUids: readonly string[]): void {
		this.recovery.setOnlinePlayers(onlineUids);
	}

	public retryDesyncRecovery(): void {
		this.recovery.retry();
	}

	getForensicLog(): string {
		return buildForensicLog({
			sim: this.sim,
			localUid: this.localUid,
			localTeam: this.localTeam,
			localSlot: this.localSlot,
			uidToSlot: this.uidToSlot,
			appliedHistory: this.appliedHistory,
			syncLog: this.syncLog
		});
	}

	setSimulation(sim: Simulation) {
		this.sim = sim;
		this.hydrated = false;
		this.appliedSeq = 0;
		this.processedSeqs.clear();
		this.pendingMoves = [];
		this.appliedHistory = [];
		this.checksums.reset();
		this.recovery.resetCooldownState();
		this.logSyncEvent('SET_SIM', { raw: computeSimStateSignature(sim).raw });
	}

	setRosterSlots(mapping: Record<string, number>) {
		this.uidToSlot.clear();
		for (const [uid, slot] of Object.entries(mapping)) {
			if (Number.isInteger(slot) && slot >= 1 && slot <= 14) {
				this.uidToSlot.set(uid, slot);
			}
		}
	}

	setLocalIdentity(localTeam: 'west' | 'east', localSlot: number) {
		this.localTeam = localTeam;
		this.localSlot = localSlot;
	}

	getPeerLatency(peerUid: string): number | undefined {
		return this.peerRtt.get(peerUid);
	}

	getAppliedSeq(): number {
		return this.appliedSeq;
	}

	getPendingMoveCount(): number {
		return this.pendingMoves.length;
	}

	getSimChecksum(): string {
		return computeSimStateChecksum(this.sim);
	}

	/**
	 * Executes any buffered tick-scheduled commands whose target tick has been reached.
	 * Should be invoked right before `sim.step(...)` in the fixed-step simulation loop.
	 */
	flushTick(
		tick: number = this.sim.tick,
		emitCallbacks = true,
		suppressCallbacks?: ReadonlySet<number>,
		originalCallbacks?: ReadonlyMap<number, Move>
	): number {
		if (this.pendingMoves.length === 0) return 0;
		const ready: Move[] = [];
		const remaining: Move[] = [];
		for (const move of this.pendingMoves) {
			const targetTick = move.payload?.tick ?? 0;
			if (targetTick <= tick || (!this.sim.isRunning && move.type === 'RESUME')) {
				ready.push(move);
			} else {
				remaining.push(move);
			}
		}
		if (ready.length === 0) return 0;
		this.pendingMoves = remaining;
		ready.sort((a, b) => (a.payload?.tick ?? 0) - (b.payload?.tick ?? 0) || a.seq - b.seq);
		for (const move of ready) {
			this.applyMoveToSimulation(move);
			if (emitCallbacks && !suppressCallbacks?.has(move.seq)) {
				this.onCommandApplied?.(originalCallbacks?.get(move.seq) ?? move);
			}
		}
		return ready.length;
	}

	/**
	 * Records the simulation checksum for the current tick and verifies any buffered
	 * remote checksums waiting for this exact tick.
	 */
	recordCheckpointChecksum(): string {
		const tick = this.sim.tick;
		const { checksum: sum, raw } = computeSimStateSignature(this.sim);
		this.checksums.recordVote(tick, this.localUid, sum);
		this.checksums.recordCheckpoint(tick, sum, raw);

		for (const entry of this.checksums.takePending(tick)) {
			if (entry.checksum !== sum) {
				this.recovery.handleChecksumMismatch(tick, sum, entry.checksum, entry.peerUid);
			}
		}
		return sum;
	}

	async sendHeartbeat(): Promise<boolean> {
		if (this.nextSeq > TELEMETRY_SEQ_SOFT_LIMIT) return false;
		if (this.outboundInFlight > 0 || Date.now() - this.lastDispatchMs < 500) return false;
		return this.dispatch('HEARTBEAT', {
			clientTime: Math.floor(this.transport.now()),
			tick: this.sim.tick
		});
	}

	async broadcastChecksum(tick = this.sim.tick): Promise<boolean> {
		const checksum =
			tick === this.sim.tick ? this.recordCheckpointChecksum() : this.checksums.getCheckpoint(tick);
		if (!checksum) {
			this.logSyncEvent('CHECKSUM_CHECKPOINT_UNAVAILABLE', { tick });
			return false;
		}
		if (this.nextSeq > TELEMETRY_SEQ_SOFT_LIMIT) return false;
		return this.dispatch('CHECKSUM', {
			checksum,
			tick
		});
	}

	private checkMembers(members: readonly { uid: string; slot?: number }[]) {
		const presentUids = new Set(members.map((m) => m.uid));
		if (this.onPeerStatusChange) {
			for (const prevUid of [...this.peerSeen.keys()]) {
				if (!presentUids.has(prevUid)) {
					this.peerSeen.delete(prevUid);
					this.onPeerStatusChange({ peerUid: prevUid, online: false });
				}
			}
		}
		for (const m of members) {
			if (this.uidToSlot.size === 0 && typeof m.slot === 'number') {
				this.uidToSlot.set(m.uid, m.slot);
			}
			if (this.onPeerStatusChange && m.uid !== this.localUid) {
				this.peerSeen.set(m.uid, Date.now());
				this.onPeerStatusChange({ peerUid: m.uid, online: true });
			}
		}
	}

	/**
	 * Dispatches a player command to the room transport.
	 * Serializes outbound writes so each queued command computes its sequence number and
	 * target tick right before hitting the wire, avoiding stale ticks after queue/cooldown waits.
	 */
	async dispatch(type: string, payload: Partial<MovePayload> = {}): Promise<boolean> {
		if (this.disposed) return false;
		if (this.isPausedForDesync && !TELEMETRY_MOVE_TYPES.has(type)) {
			this.logSyncEvent('MOVE_BLOCKED_DURING_RECOVERY', { type });
			return false;
		}

		const sendMove = async (): Promise<boolean> => {
			if (this.disposed) return false;
			if (this.isPausedForDesync && !TELEMETRY_MOVE_TYPES.has(type)) {
				this.logSyncEvent('MOVE_BLOCKED_DURING_RECOVERY', { type });
				return false;
			}
			this.lastDispatchMs = Date.now();
			const seq = this.nextSeq++;
			const clockTick = this.getTargetTick?.();
			const baseTick = this.sim.isRunning
				? Math.max(this.sim.tick, typeof clockTick === 'number' ? clockTick : 0)
				: this.sim.tick;
			const scheduledTick = IMMEDIATE_MOVE_TYPES.has(type)
				? this.sim.tick
				: baseTick + (this.sim.isRunning ? this.commandLeadTicks : 0);
			const move: Move = {
				seq,
				by: this.localUid,
				type,
				payload: {
					tick: scheduledTick,
					team: this.localTeam,
					playerSlot: this.localSlot,
					...payload
				}
			};

			const success = await this.transport.append(move);
			if (!success && this.nextSeq === seq + 1) {
				this.nextSeq = seq;
			}
			return success;
		};

		const shouldQueue = this.outboundInFlight > 0;
		this.outboundInFlight++;
		const previousTail = this.outboundQueue;
		const run = (shouldQueue ? previousTail.then(() => sendMove()) : sendMove()).finally(() => {
			this.outboundInFlight--;
		});
		this.outboundQueue = run.then(
			() => undefined,
			() => undefined
		);
		return run;
	}

	private processMoves(moves: Move[]) {
		const sorted = [...moves].sort((a, b) => a.seq - b.seq);
		const isInitialHydration = !this.hydrated;
		this.hydrated = true;

		if (isInitialHydration && sorted.length > 0 && this.sim.tick === 0) {
			this.replayHistoricalBatch(sorted);
			return;
		}

		let needsLateResync = false;
		const resyncTargetTick = this.sim.tick;

		for (const rawMove of sorted) {
			if (this.processedSeqs.has(rawMove.seq)) continue;

			const validation = validatePlayerMove(rawMove);
			if (!validation.valid || !validation.sanitized) {
				this.processedSeqs.add(rawMove.seq);
				continue;
			}
			const move = validation.sanitized;

			this.processedSeqs.add(move.seq);
			const isOutOfOrderSeq = move.seq < this.appliedSeq;
			this.appliedSeq = Math.max(this.appliedSeq, move.seq);
			this.nextSeq = Math.max(this.nextSeq, this.appliedSeq + 1);

			if (move.type.startsWith('RESYNC_') && move.type !== 'RESYNC_REQUEST') {
				if (this.recovery.handleRecoveryMove(move)) this.onCommandApplied?.(move);
				continue;
			}
			if (this.isPausedForDesync && !TELEMETRY_MOVE_TYPES.has(move.type)) {
				if (move.type !== 'RESUME') {
					this.appliedHistory.push(move);
					this.appliedHistory.sort((a, b) => a.seq - b.seq);
				}
				this.recovery.onGameplayMoveDuringPause(move);
				continue;
			}

			if (!TELEMETRY_MOVE_TYPES.has(move.type)) {
				this.appliedHistory.push(move);
				if (isOutOfOrderSeq) {
					this.appliedHistory.sort((a, b) => a.seq - b.seq);
				}
			}

			const targetTick = move.payload?.tick;
			if (
				!IMMEDIATE_MOVE_TYPES.has(move.type) &&
				typeof targetTick === 'number' &&
				this.sim.isRunning
			) {
				if (targetTick > this.sim.tick) {
					this.pendingMoves.push(move);
					continue;
				}
				if (
					(targetTick < this.sim.tick || isOutOfOrderSeq) &&
					this.createResyncSimulation &&
					!this.resyncInProgress &&
					!this.isPausedForDesync
				) {
					needsLateResync = true;
					this.onCommandApplied?.(move);
					continue;
				}
			}

			this.applyMoveToSimulation(move);
			this.onCommandApplied?.(move);
		}

		if (needsLateResync) {
			this.logSyncEvent('LATE_RESYNC', { targetTick: resyncTargetTick });
			this.recovery.clearOffenders();
			this.recovery.requestRecovery(this.sim.tick);
		}
	}

	private replayHistoricalBatch(sorted: Move[]) {
		this.logSyncEvent('HYDRATE_BATCH_START', { count: sorted.length });
		const validMoves: Move[] = [];
		for (const rawMove of sorted) {
			if (this.processedSeqs.has(rawMove.seq)) continue;
			const validation = validatePlayerMove(rawMove);
			if (!validation.valid || !validation.sanitized) {
				this.processedSeqs.add(rawMove.seq);
				continue;
			}
			const move = validation.sanitized;
			this.processedSeqs.add(move.seq);
			this.appliedSeq = Math.max(this.appliedSeq, move.seq);
			this.nextSeq = Math.max(this.nextSeq, this.appliedSeq + 1);
			if (!TELEMETRY_MOVE_TYPES.has(move.type)) {
				this.appliedHistory.push(move);
			}
			validMoves.push(move);
		}
		if (validMoves.length === 0) return;

		const {
			callbacks: recoveryCallbacks,
			segmentTargets: recoverySegmentTargets,
			suppressedMoves,
			suppressedCallbacks,
			activeRecovery,
			finalTarget
		} = reconstructRecoveryHistory(
			validMoves,
			this.uidToSlot,
			TELEMETRY_MOVE_TYPES,
			MAX_CATCHUP_TICKS,
			() => this.transport.now()
		);
		this.appliedHistory = this.appliedHistory.filter(
			(move) => move.type !== 'RESUME' || !suppressedMoves.has(move.seq)
		);
		this.replayMovesThroughCurrentSim(
			validMoves.filter((move) => !suppressedMoves.has(move.seq)),
			0,
			true,
			recoveryCallbacks,
			suppressedCallbacks,
			recoverySegmentTargets,
			finalTarget
		);

		if (activeRecovery) {
			const begin = activeRecovery.begins[activeRecovery.begins.length - 1];
			if (this.recovery.handleRecoveryMove(begin)) {
				this.onCommandApplied?.(begin);
				for (const move of activeRecovery.moves) this.recovery.handleRecoveryMove(move);
				if (activeRecovery.invalidGameplay) {
					this.recovery.fail('gameplay command received during verification');
				}
			}
		}
	}

	private async resyncSimulationToTickAsync(
		targetTick: number,
		mismatchTick: number,
		generation: number,
		onProgress: (progress: number) => void
	): Promise<boolean> {
		if (this.resyncInProgress || !this.createResyncSimulation) return false;
		const freshSim = this.createResyncSimulation();
		if (!freshSim) return false;

		this.resyncInProgress = true;
		try {
			this.sim = freshSim;
			this.pendingMoves = [];
			this.checksums.reset();
			const completed = await this.replayMovesThroughCurrentSimAsync(
				[...this.appliedHistory],
				targetTick,
				false,
				onProgress,
				generation
			);
			if (!completed || !this.recovery.isCurrentGeneration(generation)) return false;
			this.sim.isRunning = false;
			this.logSyncEvent('RESYNC_DONE', {
				targetTick,
				mismatchTick,
				raw: computeSimStateSignature(this.sim).raw
			});
			this.onSimResynced?.(this.sim);
			return true;
		} finally {
			this.resyncInProgress = false;
			this.recovery.onResyncFinished();
		}
	}

	private async replayMovesThroughCurrentSimAsync(
		moves: Move[],
		minFinalTargetTick: number,
		emitCallbacks: boolean,
		onProgress: (progress: number) => void,
		generation: number
	): Promise<boolean> {
		return replayMovesAsync({
			sim: this.sim,
			moves,
			minFinalTargetTick,
			emitCallbacks,
			telemetryTypes: TELEMETRY_MOVE_TYPES,
			enqueue: (move) => this.pendingMoves.push(move),
			flush: (tick, emit) => this.flushTick(tick, emit),
			apply: (move) => this.applyMoveToSimulation(move),
			onApplied: (move) => this.onCommandApplied?.(move),
			onProgress,
			isCurrentGeneration: () => this.recovery.isCurrentGeneration(generation)
		});
	}

	private replayMovesThroughCurrentSim(
		moves: Move[],
		minFinalTargetTick: number,
		emitCallbacks: boolean,
		recoveryCallbacks: ReadonlyMap<number, Move> = new Map(),
		suppressedCallbacks: ReadonlySet<number> = new Set(),
		recoverySegmentTargets: ReadonlyMap<number, number> = new Map(),
		finalTargetOverride?: number
	) {
		replayMoves({
			sim: this.sim,
			moves,
			minFinalTargetTick,
			emitCallbacks,
			telemetryTypes: TELEMETRY_MOVE_TYPES,
			enqueue: (move) => this.pendingMoves.push(move),
			flush: (tick, emit, suppressed, originals) =>
				this.flushTick(tick, emit, suppressed, originals),
			apply: (move) => this.applyMoveToSimulation(move),
			onApplied: (move) => this.onCommandApplied?.(move),
			recoveryCallbacks,
			suppressedCallbacks,
			recoverySegmentTargets,
			finalTargetOverride
		});
	}

	private resolvePlayerForMove(move: Move): PlayerState {
		const p = move.payload ?? {};
		const mappedSlot = this.uidToSlot.get(move.by);
		// Countdown auto-finalization lets coordinator assign 'random' to pending AFK players;
		// all gameplay commands must strictly act on the sender's authoritative assigned slot.
		const isOwnSlot = mappedSlot !== undefined && p.playerSlot === mappedSlot;
		const coordinatorUid = this.getRecoveryCoordinatorUid?.();
		const isCoordinator = typeof coordinatorUid === 'string' && move.by === coordinatorUid;
		const allowCoordinatorSetRace =
			move.type === 'SET_RACE' &&
			p.race === 'random' &&
			typeof p.playerSlot === 'number' &&
			(isOwnSlot || isCoordinator);
		const explicitSlot = allowCoordinatorSetRace
			? p.playerSlot
			: (mappedSlot ?? (typeof p.playerSlot === 'number' ? p.playerSlot : undefined));
		if (explicitSlot !== undefined && this.sim.allPlayers?.length) {
			const matched = this.sim.allPlayers.find((pl) => pl.slot === explicitSlot);
			if (matched) return matched;
		}
		const team = p.team === 'west' || p.team === 'east' ? p.team : this.localTeam;
		return this.sim.players[team];
	}

	private applyMoveToSimulation(move: Move) {
		const p = move.payload ?? {};
		const player = this.resolvePlayerForMove(move);
		const mappedSlot = this.uidToSlot.get(move.by);
		const isOwnSlot = mappedSlot !== undefined && p.playerSlot === mappedSlot;
		const coordinatorUid = this.getRecoveryCoordinatorUid?.();
		const isCoordinator = typeof coordinatorUid === 'string' && move.by === coordinatorUid;
		const allowCoordinatorSetRace =
			move.type === 'SET_RACE' &&
			p.race === 'random' &&
			typeof p.playerSlot === 'number' &&
			(isOwnSlot || isCoordinator);
		const team =
			mappedSlot !== undefined && !allowCoordinatorSetRace
				? player.team
				: allowCoordinatorSetRace && !isOwnSlot
					? player.team
					: p.team === 'west' || p.team === 'east'
						? p.team
						: player.team;

		switch (move.type) {
			case 'BUILD':
				if (
					typeof p.buildingType === 'string' &&
					typeof p.x === 'number' &&
					typeof p.y === 'number'
				) {
					this.sim.build(team, p.buildingType, p.x, p.y, undefined, player, Boolean(p.shiftKey));
				}
				break;

			case 'UPGRADE':
				if (typeof p.targetId === 'string' && typeof p.buildingType === 'string') {
					this.sim.upgradeBuilding(team, p.targetId, p.buildingType, player);
				}
				break;

			case 'SELL':
				if (typeof p.targetId === 'string') {
					this.sim.sellBuilding(team, p.targetId, player);
				}
				break;

			case 'REPAIR':
				if (typeof p.targetId === 'string') {
					this.sim.repairBuilding(team, p.targetId, player);
				}
				break;

			case 'CONTINUE_BUILD':
				if (typeof p.targetId === 'string') {
					this.sim.continueConstruction(team, p.targetId, player);
				}
				break;

			case 'MOVE_WORKER':
				if (typeof p.worldX === 'number' && typeof p.worldY === 'number') {
					this.sim.moveWorker(team, p.worldX, p.worldY, player);
				}
				break;

			case 'ORDER_WORKER_MOVE':
				if (typeof p.worldX === 'number' && typeof p.worldY === 'number') {
					if (p.targetId === 'blink') {
						this.sim.teleportWorker(team, p.worldX, p.worldY, player);
					} else {
						this.sim.orderWorkerMove(team, p.worldX, p.worldY, player);
					}
				}
				break;

			case 'USE_ABILITY':
				this.sim.useRaceSkill(team, player);
				break;

			case 'BUY_ITEM':
				if (typeof p.itemId === 'string') {
					this.sim.buyCastleItem(team, p.itemId, player);
				}
				break;

			case 'DROP_ITEM':
				if (
					typeof p.slotIdx === 'number' &&
					typeof p.worldX === 'number' &&
					typeof p.worldY === 'number'
				) {
					this.sim.dropWorkerItem(team, p.slotIdx, p.worldX, p.worldY, player);
				}
				break;

			case 'PICKUP_ITEM':
				if (typeof p.targetId === 'string') {
					this.sim.pickupGroundItem(team, p.targetId, player);
				}
				break;

			case 'TRANSFER_ITEM':
				if (typeof p.slotIdx === 'number' && typeof p.targetPlayerSlot === 'number') {
					this.sim.transferWorkerItem(team, p.slotIdx, p.targetPlayerSlot, player);
				}
				break;

			case 'SWAP_ITEM':
				if (typeof p.slotIdx === 'number' && typeof p.toSlotIdx === 'number') {
					this.sim.swapWorkerInventorySlots(team, p.slotIdx, p.toSlotIdx, player);
				}
				break;

			case 'USE_ITEM':
				if (typeof p.slotIdx === 'number') {
					this.sim.useWorkerItem(team, p.slotIdx, player);
				}
				break;

			case 'UPGRADE_FORGE':
				if (p.forgeType === 'attack' || p.forgeType === 'armor' || p.forgeType === 'econ') {
					this.sim.upgradeForge(team, p.forgeType, player);
				}
				break;

			case 'SELECT_COMMANDER':
				if (
					p.commanderId === 'random' ||
					(typeof p.commanderId === 'number' && p.commanderId >= 1 && p.commanderId <= 6)
				) {
					this.sim.selectPlayerCommander(team, p.commanderId, player);
				}
				break;

			case 'SET_RACE':
				if (typeof p.race === 'string' && p.race.length > 0) {
					this.sim.setPlayerRace(team, p.race, player);
				}
				break;

			case 'BRIDGE_REPAIR':
				this.sim.orderBridgeRepair(team, player);
				break;

			case 'RESCUE_STRIKE':
				this.sim.triggerRescueStrike(
					team,
					player,
					typeof p.worldX === 'number' ? p.worldX : undefined,
					typeof p.worldY === 'number' ? p.worldY : undefined
				);
				break;

			case 'CASTLE_SHOT':
				if (p.targetId === 'short' || p.targetId === 'long') {
					this.sim.fireCastleCannon(team, p.targetId, player);
				} else if (p.targetId === 'auto_short') {
					this.sim.setCastleCannonAutoMode(team, 'short', player);
				} else if (p.targetId === 'auto_long') {
					this.sim.setCastleCannonAutoMode(team, 'long', player);
				} else if (p.targetId === 'auto_off') {
					this.sim.setCastleCannonAutoMode(team, null, player);
				}
				break;

			case 'UPGRADE_CASTLE_CANNON':
				this.sim.upgradeCastleCannon(team, player);
				break;

			case 'SURRENDER':
				this.sim.forfeitTeam(team);
				break;

			case 'PAUSE':
				this.sim.isRunning = false;
				break;

			case 'RESUME':
			case 'RESYNC_RESUME':
				this.sim.isRunning = true;
				break;

			case 'NEXT_ROUND':
				if (typeof p.round !== 'number' || p.round === this.sim.round) {
					this.pendingMoves = [];
					this.checksums.reset();
					this.recovery.resetCooldownState();
					if (this.sim.matchWinner) {
						this.sim.startNewMatch();
					} else {
						this.sim.round++;
						this.sim.resetRound();
					}
					this.sim.isRunning = true;
				}
				break;

			case 'RESTART_MATCH':
				this.pendingMoves = [];
				this.checksums.reset();
				this.recovery.resetCooldownState();
				this.sim.startNewMatch();
				this.sim.isRunning = true;
				break;

			case 'HEARTBEAT':
				if (typeof p.clientTime === 'number' && move.by !== this.localUid) {
					const rtt = Math.max(0, Math.round(this.transport.now() - p.clientTime));
					this.peerRtt.set(move.by, rtt);
					this.onPeerPing?.({ peerUid: move.by, rtt });
				}
				break;

			case 'CHECKSUM':
				if (
					typeof p.checksum === 'string' &&
					typeof p.tick === 'number' &&
					move.by !== this.localUid
				) {
					this.checksums.recordVote(p.tick, move.by, p.checksum);
					if (p.tick === this.sim.tick) {
						const localChecksum = this.recordCheckpointChecksum();
						if (localChecksum !== p.checksum) {
							this.recovery.handleChecksumMismatch(p.tick, localChecksum, p.checksum, move.by);
						}
					} else if (p.tick < this.sim.tick) {
						const historical = this.checksums.getCheckpoint(p.tick);
						if (historical && historical !== p.checksum) {
							this.recovery.handleChecksumMismatch(p.tick, historical, p.checksum, move.by);
						}
					} else {
						// Remote peer is slightly ahead; verify when local sim reaches `p.tick`
						this.checksums.queuePending(p.tick, {
							peerUid: move.by,
							checksum: p.checksum
						});
					}
				}
				break;

			case 'RESYNC_REQUEST':
				this.recovery.handleRecoveryRequest(move);
				break;

			case 'CHAT':
			default:
				// Metadata/keepalive moves that don't alter simulation physics
				break;
		}
	}

	dispose() {
		this.disposed = true;
		this.recovery.dispose();
		if (this.unwatch) {
			this.unwatch();
			this.unwatch = null;
		}
		this.processedSeqs.clear();
		this.pendingMoves = [];
		this.appliedHistory = [];
		this.checksums.reset();
	}
}
