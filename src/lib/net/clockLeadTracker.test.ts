import { describe, it, expect } from 'vitest';
import { ClockLeadTracker } from './clockLeadTracker';

describe('ClockLeadTracker', () => {
	it('attenuates asymmetric high-RTT spikes during server clock offset calibration', () => {
		const tracker = new ClockLeadTracker({
			commandLeadTicks: 24,
			adaptiveLead: true,
			minCommandLeadTicks: 20,
			maxCommandLeadTicks: 42
		});

		// Two normal 40ms RTT samples with ~500ms server clock skew
		tracker.trackOutbound('HEARTBEAT', 10, 1000, 1000);
		tracker.calibrateFromEcho(
			{ seq: 1, by: 'u1', type: 'HEARTBEAT', at: 1520, payload: { tick: 10 } },
			'u1',
			1040
		);
		tracker.trackOutbound('HEARTBEAT', 40, 2000, 2000);
		tracker.calibrateFromEcho(
			{ seq: 2, by: 'u1', type: 'HEARTBEAT', at: 2520, payload: { tick: 40 } },
			'u1',
			2040
		);
		expect(tracker.getServerClockOffsetMs()).toBe(500);

		// One asymmetric 600ms upload spike should be attenuated, keeping skew close to 500ms
		tracker.trackOutbound('BUILD', 80, 3000, 3000);
		tracker.calibrateFromEcho(
			{ seq: 3, by: 'u1', type: 'BUILD', at: 3520, payload: { tick: 80 } },
			'u1',
			3600
		);
		expect(tracker.getServerClockOffsetMs()).toBeGreaterThan(460);
		expect(tracker.getServerClockOffsetMs()).toBeLessThan(510);
	});

	it('scales adaptive lead with RTT, roster size, queue depth, and decays late-resync boost gradually', () => {
		const tracker = new ClockLeadTracker({
			commandLeadTicks: 24,
			adaptiveLead: true,
			minCommandLeadTicks: 20,
			maxCommandLeadTicks: 42
		});

		expect(tracker.getEffectiveCommandLeadTicks(2, 0)).toBe(24);
		tracker.recordPeerHeartbeat('u2', 1000, 1180);
		expect(tracker.getEffectiveCommandLeadTicks(2, 0)).toBe(20); // ceil((180*0.65+140)/16.67) = 16 -> clamped to 20
		expect(tracker.getEffectiveCommandLeadTicks(6, 2)).toBe(25); // +6 roster +3 queue = 25

		tracker.boostLateResyncLead(6);
		expect(tracker.getEffectiveCommandLeadTicks(2, 0)).toBe(22); // 16 + 6 = 22
		for (let i = 0; i < 9; i++) tracker.decayLateResyncLead(30); // 270 ticks < 300
		expect(tracker.getEffectiveCommandLeadTicks(2, 0)).toBe(22);
		tracker.decayLateResyncLead(30); // 300 ticks -> boost drops by 1
		expect(tracker.getEffectiveCommandLeadTicks(2, 0)).toBe(21);
	});
});
