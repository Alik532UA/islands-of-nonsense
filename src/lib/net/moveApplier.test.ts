import { describe, it, expect, vi } from 'vitest';
import { Simulation } from '$lib/engine/simulation';
import { applySimulationMove, resolveMoveActor } from './moveApplier';
import type { Move } from './roomTypes';

describe('moveApplier', () => {
	it('enforces slot ownership on gameplay moves while allowing coordinator AFK random SET_RACE', () => {
		const sim = new Simulation({
			botDifficulty: 0,
			startGold: 500,
			seed: 100,
			teamSize: 1,
			westRace: 'in_game',
			eastRace: 'in_game',
			customSlots: [
				{ slot: 1, team: 'west', isBot: false, race: 'in_game' },
				{ slot: 2, team: 'east', isBot: false, race: 'in_game' }
			]
		});
		const uidToSlot = new Map<string, number>([
			['u_host', 1],
			['u_guest', 2]
		]);

		// Guest cannot spoof slot 1 on BUILD
		const spoofedBuild: Move = {
			seq: 1,
			by: 'u_guest',
			type: 'BUILD',
			payload: { tick: 10, team: 'west', playerSlot: 1, buildingType: 'h000', x: 25, y: 20 }
		};
		const resolvedBuild = resolveMoveActor(spoofedBuild, sim, 'west', uidToSlot, () => 'u_host');
		expect(resolvedBuild.player.slot).toBe(2);
		expect(resolvedBuild.team).toBe('east');

		// Non-coordinator cannot assign random race to another slot
		const nonCoordSetRace: Move = {
			seq: 2,
			by: 'u_guest',
			type: 'SET_RACE',
			payload: { tick: 0, team: 'west', playerSlot: 1, race: 'random' }
		};
		expect(
			resolveMoveActor(nonCoordSetRace, sim, 'east', uidToSlot, () => 'u_host').player.slot
		).toBe(2);

		// Coordinator CAN assign random race to slot 2 on countdown expiration
		const coordSetRace: Move = {
			seq: 3,
			by: 'u_host',
			type: 'SET_RACE',
			payload: { tick: 0, team: 'east', playerSlot: 2, race: 'random' }
		};
		const resolvedCoord = resolveMoveActor(coordSetRace, sim, 'west', uidToSlot, () => 'u_host');
		expect(resolvedCoord.player.slot).toBe(2);
		expect(resolvedCoord.team).toBe('east');
	});

	it('triggers round reset callback and advances round on NEXT_ROUND', () => {
		const sim = new Simulation({
			botDifficulty: 0,
			startGold: 500,
			seed: 101,
			isRunning: true
		});
		const onRoundOrMatchReset = vi.fn();
		applySimulationMove(
			{
				seq: 10,
				by: 'u_host',
				type: 'NEXT_ROUND',
				payload: { tick: 50, round: 1 }
			},
			{
				sim,
				localTeam: 'west',
				uidToSlot: new Map([['u_host', 1]]),
				onRoundOrMatchReset
			}
		);

		expect(onRoundOrMatchReset).toHaveBeenCalledTimes(1);
		expect(sim.round).toBe(2);
		expect(sim.tick).toBe(0);
		expect(sim.isRunning).toBe(true);
	});
});
