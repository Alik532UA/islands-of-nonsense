import { validatePlayerMove } from '$lib/net/actionValidation';
import type { Move, MovePayload, RoomTransport } from '$lib/net/roomTypes';
import type { LtdSimulation } from '../engine/ltdSimulation';
import { applyLtdSimulationMove } from './ltdMoveApplier';

export function computeLtdSimChecksum(sim: LtdSimulation): string {
	const parts = [
		sim.tick,
		sim.wave,
		sim.phase,
		Math.round(sim.kings.west.hp),
		Math.round(sim.kings.east.hp),
		sim.activeCupNumber ?? 0,
		sim.getControlLineD(),
		sim.getRngState()
	];
	const raw = parts.join('|');
	let h1 = 0x811c9dc5;
	let h2 = 0x9e3779b9;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw.charCodeAt(i);
		h1 = Math.imul(h1 ^ ch, 0x01000193);
		h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
	}
	return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export interface LtdMatchSyncOptions {
	sim: LtdSimulation;
	transport: RoomTransport;
	localUid: string;
	localSlot: number;
	uidToSlot: Record<string, number>;
	commandLeadTicks?: number;
	onDesync?: (info: { tick: number; localChecksum: string; remoteChecksum: string }) => void;
	onGone?: (reason: string) => void;
}

/**
 * Deterministic lockstep synchronizer for Legion TD over existing RoomTransport (RTDB / LocalRoom).
 */
export class LtdMatchSync {
	public sim: LtdSimulation;
	public transport: RoomTransport;
	public localUid: string;
	public localSlot: number;

	private uidToSlot = new Map<string, number>();
	private nextSeq = 1;
	private processedSeqs = new Set<number>();
	private pendingMoves: Move[] = [];
	private checkpoints = new Map<number, string>();
	private commandLeadTicks: number;
	private unwatch: (() => void) | null = null;
	private onDesync?: LtdMatchSyncOptions['onDesync'];

	constructor(options: LtdMatchSyncOptions) {
		this.sim = options.sim;
		this.transport = options.transport;
		this.localUid = options.localUid;
		this.localSlot = options.localSlot;
		this.commandLeadTicks = options.commandLeadTicks ?? 2;
		this.onDesync = options.onDesync;
		for (const [uid, slot] of Object.entries(options.uidToSlot)) {
			this.uidToSlot.set(uid, slot);
		}

		this.unwatch = this.transport.watch(
			(snap) => this.ingestMoves(snap.moves),
			(why) => options.onGone?.(why)
		);
	}

	private ingestMoves(moves: readonly Move[]): void {
		const ordered = [...moves].sort((a, b) => a.seq - b.seq);
		for (const raw of ordered) {
			if (raw.seq >= this.nextSeq) {
				this.nextSeq = raw.seq + 1;
			}
			if (this.processedSeqs.has(raw.seq)) continue;
			const checked = validatePlayerMove(raw);
			if (!checked.valid || !checked.sanitized) {
				this.processedSeqs.add(raw.seq);
				continue;
			}
			const move = checked.sanitized;
			this.processedSeqs.add(move.seq);

			if (move.type === 'CHECKSUM') {
				const tTick = move.payload?.tick;
				const remote = move.payload?.checksum;
				if (typeof tTick === 'number' && typeof remote === 'string') {
					const local = this.checkpoints.get(tTick);
					if (local && local !== remote) {
						this.onDesync?.({ tick: tTick, localChecksum: local, remoteChecksum: remote });
					}
				}
				continue;
			}

			if (move.type === 'HEARTBEAT' || move.type === 'CHAT' || move.type === 'lead') {
				continue;
			}

			this.pendingMoves.push(move);
		}
	}

	public async dispatch(type: string, payload: MovePayload = {}): Promise<boolean> {
		const seq = this.nextSeq++;
		const scheduledTick =
			type === 'CHECKSUM' || type === 'HEARTBEAT'
				? this.sim.tick
				: Math.max(this.sim.tick, this.sim.tick + this.commandLeadTicks);
		const move: Move = {
			seq,
			by: this.localUid,
			type,
			at: this.transport.now(),
			payload: {
				...payload,
				tick: scheduledTick,
				playerSlot: this.localSlot
			}
		};
		return this.transport.append(move);
	}

	public flushTick(tick: number = this.sim.tick): number {
		if (this.pendingMoves.length === 0) return 0;
		const ready: Move[] = [];
		const future: Move[] = [];
		for (const m of this.pendingMoves) {
			if ((m.payload?.tick ?? 0) <= tick) ready.push(m);
			else future.push(m);
		}
		if (ready.length === 0) return 0;
		this.pendingMoves = future;
		ready.sort((a, b) => (a.payload?.tick ?? 0) - (b.payload?.tick ?? 0) || a.seq - b.seq);
		for (const m of ready) {
			applyLtdSimulationMove(this.sim, m, this.uidToSlot);
		}
		return ready.length;
	}

	public recordCheckpointChecksum(): string {
		const checksum = computeLtdSimChecksum(this.sim);
		this.checkpoints.set(this.sim.tick, checksum);
		return checksum;
	}

	public async broadcastChecksum(): Promise<boolean> {
		const checksum = this.recordCheckpointChecksum();
		return this.dispatch('CHECKSUM', { tick: this.sim.tick, checksum });
	}

	public dispose(): void {
		this.unwatch?.();
		this.unwatch = null;
	}
}
