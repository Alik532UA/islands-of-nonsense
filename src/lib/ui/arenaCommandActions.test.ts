import { describe, it, expect } from 'vitest';
import { Simulation } from '$lib/engine/simulation';
import {
	computeControllableSlots,
	getControllablePlayerBySlot,
	resolveBuildingOwner,
	resolveControlledPlayer,
	resolveEntityLogAnchor,
	resolveEntitySelection
} from './arenaCommandActions';

describe('arenaCommandActions', () => {
	it('enforces online, offline, and spectator controllability scopes', () => {
		const sim = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			teamSize: 2,
			seed: 42,
			isRunning: true
		});

		const onlineScope = {
			localTeam: 'west' as const,
			onlineLocalSlot: 3,
			isOnline: true,
			isOnlineSpectator: false,
			isBotVsBot: false,
			isSpectatorView: false
		};

		expect(getControllablePlayerBySlot(sim, 1, onlineScope)).toBeNull();
		expect(getControllablePlayerBySlot(sim, 3, onlineScope)?.slot).toBe(3);
		expect(computeControllableSlots(sim, onlineScope)).toEqual(new Set([3]));
		expect(resolveControlledPlayer(sim, null, 1, onlineScope).slot).toBe(3);

		const offlineScope = {
			...onlineScope,
			isOnline: false
		};
		expect(getControllablePlayerBySlot(sim, 3, offlineScope)?.slot).toBe(3);
		expect(getControllablePlayerBySlot(sim, 2, offlineScope)).toBeNull();
		expect(computeControllableSlots(sim, offlineScope)).toEqual(new Set([1, 3]));
		expect(
			resolveControlledPlayer(sim, { type: 'worker', playerSlot: 3 }, 1, offlineScope).slot
		).toBe(3);

		const spectatorScope = {
			...onlineScope,
			isOnlineSpectator: true,
			isSpectatorView: true
		};
		expect(computeControllableSlots(sim, spectatorScope)).toBeNull();
		expect(getControllablePlayerBySlot(sim, 2, spectatorScope)?.slot).toBe(2);
	});

	it('resolves building owners, entity selection side effects, and diagnostic anchors', () => {
		const sim = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			teamSize: 2,
			seed: 77,
			isRunning: true
		});
		const p3 = sim.allPlayers.find((p) => p.slot === 3)!;
		sim.build('west', 'h000', 25, 20, undefined, p3);
		const bld = sim.buildings[0];
		expect(bld).toBeDefined();

		const offlineScope = {
			localTeam: 'west' as const,
			onlineLocalSlot: 1,
			isOnline: false,
			isBotVsBot: false,
			isSpectatorView: false
		};

		const resolvedOwner = resolveBuildingOwner(sim, bld.instanceId, sim.players.west, offlineScope);
		expect(resolvedOwner.team).toBe('west');
		expect(resolvedOwner.owner.slot).toBe(3);

		const bldSel = resolveEntitySelection(
			{ type: 'building', instanceId: bld.instanceId },
			sim,
			sim.players.west,
			{ ...offlineScope, isSpectatorView: true }
		);
		expect(bldSel.selectedPlacedBuildingId).toBe(bld.instanceId);
		expect(bldSel.clearSelectedBuildingId).toBe(true);
		expect(bldSel.nextControlledPlayerSlot).toBe(3);

		const anchor = resolveEntityLogAnchor(
			sim,
			{ type: 'building', instanceId: bld.instanceId },
			bld.instanceId,
			null,
			100,
			200,
			sim.players.west,
			offlineScope
		);
		expect(anchor).toEqual({ x: bld.x + 32, y: bld.y - 20 });

		const castleAnchor = resolveEntityLogAnchor(
			sim,
			{ type: 'castle', team: 'east' },
			null,
			null,
			100,
			200,
			sim.players.west,
			offlineScope
		);
		expect(castleAnchor).toEqual({
			x: sim.castles.east.x,
			y: sim.castles.east.y - 80
		});
	});
});
