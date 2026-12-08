import type { Move } from './roomTypes';

const FRAME_MS = 1000 / 60;
const MAX_CLOCK_OFFSET_MS = 10_000;
const MAX_OUTBOUND_TIMINGS = 32;
const MAX_CALIBRATION_SAMPLES = 7;
const LATE_LEAD_DECAY_INTERVAL_TICKS = 300;
const MAX_LATE_LEAD_BOOST = 16;

export interface OutboundTimingEntry {
	type: string;
	scheduledTick: number;
	sentTransportMs: number;
	sentWallMs: number;
}

export interface ClockCalibrationSample {
	rttMs: number;
	biasMs: number;
}

export interface ClockLeadTrackerOptions {
	commandLeadTicks: number;
	adaptiveLead: boolean;
	minCommandLeadTicks?: number;
	maxCommandLeadTicks?: number;
}

/**
 * Tracks client-to-server clock offset, self-echo/peer RTT, and adaptive command lead ticks.
 * Uses a sliding RTT window to attenuate asymmetric latency spikes during clock calibration.
 */
export class ClockLeadTracker {
	public readonly commandLeadTicks: number;
	public readonly adaptiveLead: boolean;
	public readonly minCommandLeadTicks: number;
	public readonly maxCommandLeadTicks: number;

	private outboundTimings: OutboundTimingEntry[] = [];
	private calibrationSamples: ClockCalibrationSample[] = [];
	private peerRtt = new Map<string, number>();
	private serverClockOffsetMs = 0;
	private hasCalibratedClock = false;
	private selfEchoRttMs = 0;
	private hasSelfEchoRtt = false;
	private lateResyncLeadBoost = 0;
	private ticksSinceLateLeadDecay = 0;
	private lastGameplayDispatchMs = 0;

	constructor(options: ClockLeadTrackerOptions) {
		this.commandLeadTicks = Math.max(0, Math.floor(options.commandLeadTicks));
		this.adaptiveLead = Boolean(options.adaptiveLead);
		this.minCommandLeadTicks = Math.max(
			0,
			Math.floor(options.minCommandLeadTicks ?? Math.min(20, this.commandLeadTicks))
		);
		this.maxCommandLeadTicks = Math.max(
			this.minCommandLeadTicks,
			Math.floor(options.maxCommandLeadTicks ?? Math.max(42, this.commandLeadTicks))
		);
	}

	public getServerClockOffsetMs(): number {
		return this.serverClockOffsetMs;
	}

	public getSelfEchoRttMs(): number {
		return this.selfEchoRttMs;
	}

	public getCalibratedNowMs(transportNowMs: number): number {
		return transportNowMs + this.serverClockOffsetMs;
	}

	public getPeerLatency(peerUid: string): number | undefined {
		return this.peerRtt.get(peerUid);
	}

	public markGameplayDispatch(nowMs: number = Date.now()): void {
		this.lastGameplayDispatchMs = nowMs;
	}

	public hasRecentGameplayDispatch(windowMs = 1500, nowMs: number = Date.now()): boolean {
		return this.lastGameplayDispatchMs > 0 && nowMs - this.lastGameplayDispatchMs < windowMs;
	}

	public trackOutbound(
		type: string,
		scheduledTick: number,
		sentTransportMs: number,
		sentWallMs: number = Date.now()
	): OutboundTimingEntry {
		const entry: OutboundTimingEntry = {
			type,
			scheduledTick,
			sentTransportMs,
			sentWallMs
		};
		this.outboundTimings.push(entry);
		if (this.outboundTimings.length > MAX_OUTBOUND_TIMINGS) {
			this.outboundTimings.shift();
		}
		return entry;
	}

	public cancelOutbound(entry: OutboundTimingEntry): void {
		const idx = this.outboundTimings.indexOf(entry);
		if (idx >= 0) {
			this.outboundTimings.splice(idx, 1);
		}
	}

	public calibrateFromEcho(move: Move, localUid: string, nowWallMs: number = Date.now()): void {
		if (move.by !== localUid || typeof move.at !== 'number') return;
		const payloadTick = typeof move.payload?.tick === 'number' ? move.payload.tick : -1;
		const idx = this.outboundTimings.findIndex(
			(entry) => entry.type === move.type && entry.scheduledTick === payloadTick
		);
		if (idx < 0) return;
		const [entry] = this.outboundTimings.splice(idx, 1);
		if (idx > 0) {
			this.outboundTimings.splice(0, idx);
		}
		const echoRttMs = Math.max(0, nowWallMs - entry.sentWallMs);
		if (echoRttMs > MAX_CLOCK_OFFSET_MS) return;

		const rawBiasMs = move.at - (entry.sentTransportMs + echoRttMs * 0.5);
		const clampedBiasMs = Math.max(-MAX_CLOCK_OFFSET_MS, Math.min(MAX_CLOCK_OFFSET_MS, rawBiasMs));

		this.calibrationSamples.push({ rttMs: echoRttMs, biasMs: clampedBiasMs });
		if (this.calibrationSamples.length > MAX_CALIBRATION_SAMPLES) {
			this.calibrationSamples.shift();
		}

		// Attenuate outlier RTT spikes when we already have lower-RTT baseline samples
		let minSampleRtt = echoRttMs;
		for (const sample of this.calibrationSamples) {
			if (sample.rttMs < minSampleRtt) minSampleRtt = sample.rttMs;
		}
		const isRttSpike =
			this.hasCalibratedClock &&
			this.calibrationSamples.length >= 3 &&
			echoRttMs > minSampleRtt * 2.5 + 80;

		const rttAlpha = isRttSpike ? 0.12 : 0.35;
		this.selfEchoRttMs = this.hasSelfEchoRtt
			? Math.round(this.selfEchoRttMs * (1 - rttAlpha) + echoRttMs * rttAlpha)
			: echoRttMs;
		this.hasSelfEchoRtt = true;

		const biasAlpha = isRttSpike ? 0.1 : 0.35;
		this.serverClockOffsetMs = this.hasCalibratedClock
			? this.serverClockOffsetMs * (1 - biasAlpha) + clampedBiasMs * biasAlpha
			: clampedBiasMs;
		this.hasCalibratedClock = true;
	}

	public recordPeerHeartbeat(
		peerUid: string,
		clientTimeMs: number,
		transportNowMs: number
	): number {
		const rtt = Math.max(0, Math.round(this.getCalibratedNowMs(transportNowMs) - clientTimeMs));
		this.peerRtt.set(peerUid, rtt);
		return rtt;
	}

	public boostLateResyncLead(step = 6): void {
		if (!this.adaptiveLead) return;
		this.lateResyncLeadBoost = Math.min(MAX_LATE_LEAD_BOOST, this.lateResyncLeadBoost + step);
		this.ticksSinceLateLeadDecay = 0;
	}

	public decayLateResyncLead(checkpointStepTicks = 30): void {
		if (this.lateResyncLeadBoost <= 0) {
			this.ticksSinceLateLeadDecay = 0;
			return;
		}
		this.ticksSinceLateLeadDecay += checkpointStepTicks;
		if (this.ticksSinceLateLeadDecay >= LATE_LEAD_DECAY_INTERVAL_TICKS) {
			this.ticksSinceLateLeadDecay = 0;
			this.lateResyncLeadBoost = Math.max(0, this.lateResyncLeadBoost - 1);
		}
	}

	/**
	 * Returns the current command scheduling lead in ticks.
	 * When `adaptiveLead` is enabled, scales dynamically with observed self-echo/peer RTT,
	 * active roster size, outbound queue depth, and recent late-resync pressure.
	 */
	public getEffectiveCommandLeadTicks(participantCount: number, outboundInFlight: number): number {
		if (!this.adaptiveLead) return this.commandLeadTicks;
		let baseLead = this.commandLeadTicks;
		let maxRtt = this.hasSelfEchoRtt ? this.selfEchoRttMs : 0;
		for (const rtt of this.peerRtt.values()) {
			if (rtt > maxRtt) maxRtt = rtt;
		}
		if (this.peerRtt.size > 0 || this.hasSelfEchoRtt) {
			baseLead = Math.ceil((maxRtt * 0.65 + 140) / FRAME_MS);
		}
		const participantMargin = Math.min(12, Math.round(Math.max(0, participantCount - 2) * 1.5));
		const queueMargin = outboundInFlight > 1 ? 3 : 0;
		const total = baseLead + participantMargin + queueMargin + this.lateResyncLeadBoost;
		return Math.max(this.minCommandLeadTicks, Math.min(this.maxCommandLeadTicks, total));
	}

	public reset(): void {
		this.outboundTimings = [];
		this.calibrationSamples = [];
		this.peerRtt.clear();
		this.serverClockOffsetMs = 0;
		this.hasCalibratedClock = false;
		this.selfEchoRttMs = 0;
		this.hasSelfEchoRtt = false;
		this.lateResyncLeadBoost = 0;
		this.ticksSinceLateLeadDecay = 0;
		this.lastGameplayDispatchMs = 0;
	}
}
