import { describe, expect, it } from 'vitest';
import { LocalRoom } from '$lib/net/localRoom';
import type { Member, RoomInfo } from '$lib/net/roomTypes';
import { LtdSimulation } from '../engine/ltdSimulation';
import { computeLtdSimChecksum, LtdMatchSync } from './ltdMatchSync';

describe('Legion TD MatchSync & LocalRoom Deterministic Parity (Phase 6)', () => {
	it('synchronizes commands and checksums identically across two peers in LocalRoom', async () => {
		const info: RoomInfo = {
			gameId: 'castlefight',
			rulesVersion: 1,
			seed: 4242,
			status: 'playing',
			hostUid: 'u1',
			createdAt: 1000,
			config: {
				modeId: 'legionTd',
				teamSize: 1,
				targetWins: 1,
				ltdPickMode: 'ap',
				ltdModifiers: 'cc,hg,gg'
			}
		};
		const members: Member[] = [
			{ uid: 'u1', name: 'Alice', role: 'player', team: 'west', slot: 1, order: 1 },
			{ uid: 'u2', name: 'Bob', role: 'player', team: 'east', slot: 2, order: 2 }
		];

		const room = new LocalRoom(info, members);
		const mkSim = () =>
			new LtdSimulation({
				seed: info.seed,
				pickMode: 'ap',
				modifiers: { cc: true, hg: true, gg: true },
				slots: [
					{ slot: 1, team: 'west', name: 'Alice', isBot: false },
					{ slot: 2, team: 'east', name: 'Bob', isBot: false }
				]
			});

		const sim1 = mkSim();
		const sim2 = mkSim();
		const uidToSlot = { u1: 1, u2: 2 };
		let desynced = false;

		const sync1 = new LtdMatchSync({
			sim: sim1,
			transport: room.transport({ as: 'u1' }),
			localUid: 'u1',
			localSlot: 1,
			uidToSlot,
			commandLeadTicks: 1,
			onDesync: () => {
				desynced = true;
			}
		});
		const sync2 = new LtdMatchSync({
			sim: sim2,
			transport: room.transport({ as: 'u2' }),
			localUid: 'u2',
			localSlot: 2,
			uidToSlot,
			commandLeadTicks: 1,
			onDesync: () => {
				desynced = true;
			}
		});

		const f1 = sim1.getAvailableFightersForPlayer(sim1.getPlayerBySlot(1)!)[0];
		const f2 = sim2.getAvailableFightersForPlayer(sim2.getPlayerBySlot(2)!)[0];

		await sync1.dispatch('LTD_BUY_FIGHTER', { itemId: f1, x: 3, y: 2 });
		await sync2.dispatch('LTD_BUY_FIGHTER', { itemId: f2, x: 4, y: 2 });
		await sync1.dispatch('LTD_ALTAR_SET', { slotIdx: 2, shiftKey: true });

		for (let t = 0; t < 20; t++) {
			sync1.flushTick(sim1.tick);
			sync2.flushTick(sim2.tick);
			sim1.step(0.1);
			sim2.step(0.1);
		}

		expect(desynced).toBe(false);
		expect(computeLtdSimChecksum(sim1)).toBe(computeLtdSimChecksum(sim2));
		expect(sim1.getPlayerBySlot(1)!.fighters.length).toBe(1);
		expect(sim2.getPlayerBySlot(2)!.fighters.length).toBe(1);
		expect(sim2.getPlayerBySlot(1)!.altar.nextBoostPct).toBe(20);

		await sync1.broadcastChecksum();
		expect(desynced).toBe(false);

		sync1.dispose();
		sync2.dispose();
	});

	it('recovers automatically from transient desync upon CHECKSUM mismatch via snapshot rollback & replay', async () => {
		const info: RoomInfo = {
			gameId: 'castlefight',
			rulesVersion: 1,
			seed: 9001,
			status: 'playing',
			hostUid: 'u1',
			createdAt: 1000,
			config: {
				modeId: 'legionTd',
				teamSize: 1,
				targetWins: 1,
				ltdPickMode: 'ap',
				ltdModifiers: ''
			}
		};
		const members: Member[] = [
			{ uid: 'u1', name: 'Alice', role: 'player', team: 'west', slot: 1, order: 1 },
			{ uid: 'u2', name: 'Bob', role: 'player', team: 'east', slot: 2, order: 2 }
		];
		const room = new LocalRoom(info, members);
		const mkSim = () =>
			new LtdSimulation({
				seed: info.seed,
				pickMode: 'ap',
				modifiers: { cc: false, hg: false, gg: false },
				slots: [
					{ slot: 1, team: 'west', name: 'Alice', isBot: false },
					{ slot: 2, team: 'east', name: 'Bob', isBot: false }
				]
			});

		const sim1 = mkSim();
		const sim2 = mkSim();
		const uidToSlot = { u1: 1, u2: 2 };
		const desyncEvents: number[] = [];
		const resyncEvents: number[] = [];

		const sync1 = new LtdMatchSync({
			sim: sim1,
			transport: room.transport({ as: 'u1' }),
			localUid: 'u1',
			localSlot: 1,
			uidToSlot,
			commandLeadTicks: 1,
			stepDt: 0.1
		});
		const sync2 = new LtdMatchSync({
			sim: sim2,
			transport: room.transport({ as: 'u2' }),
			localUid: 'u2',
			localSlot: 2,
			uidToSlot,
			commandLeadTicks: 1,
			stepDt: 0.1,
			onDesync: (ev) => desyncEvents.push(ev.tick),
			onResync: (ev) => resyncEvents.push(ev.toTick)
		});

		const f1 = sim1.getAvailableFightersForPlayer(sim1.getPlayerBySlot(1)!)[0];
		await sync1.dispatch('LTD_BUY_FIGHTER', { itemId: f1, x: 3, y: 2 });

		for (let t = 0; t < 15; t++) {
			sync1.flushTick(sim1.tick);
			sync2.flushTick(sim2.tick);
			sim1.step(0.1);
			sim2.step(0.1);
		}

		// Inject transient state divergence on sim2 before checkpoint comparison
		sim2.kings.west.hp -= 50;
		expect(computeLtdSimChecksum(sim1)).not.toBe(computeLtdSimChecksum(sim2));

		sync2.recordCheckpointChecksum();
		await sync1.broadcastChecksum();

		expect(desyncEvents.length).toBe(1);
		expect(resyncEvents.length).toBe(1);
		expect(computeLtdSimChecksum(sim2)).toBe(computeLtdSimChecksum(sim1));

		sync1.dispose();
		sync2.dispose();
	});
});
