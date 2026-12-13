// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { pickClickedArenaEntity } from './arenaSelectionHitTest';
import { Simulation } from '../engine/simulation';

describe('arenaSelectionHitTest', () => {
	it('prioritizes fog checks and entity picking (worker > unit > castle > null)', () => {
		const sim = new Simulation({ botDifficulty: 0, startGold: 500, isRunning: true });
		const westWorker = sim.players.west.worker;
		const eastWorker = sim.players.east.worker;
		if (!westWorker || !eastWorker) throw new Error('missing workers');

		expect(
			pickClickedArenaEntity({
				world: { x: westWorker.x, y: westWorker.y },
				activeTeam: 'west',
				enableFog: true,
				isPointRevealed: () => false,
				players: sim.allPlayers,
				units: sim.units,
				buildings: sim.buildings,
				castles: sim.castles
			})
		).toEqual({ type: 'worker', playerSlot: sim.players.west.slot });

		// Enemy worker hidden by fog should not be picked
		expect(
			pickClickedArenaEntity({
				world: { x: eastWorker.x, y: eastWorker.y },
				activeTeam: 'west',
				enableFog: true,
				isPointRevealed: () => false,
				players: sim.allPlayers,
				units: sim.units,
				buildings: sim.buildings,
				castles: sim.castles
			})
		).toBeNull();

		// Clicking own castle selects it
		expect(
			pickClickedArenaEntity({
				world: { x: sim.castles.west.x, y: sim.castles.west.y },
				activeTeam: 'west',
				enableFog: false,
				isPointRevealed: () => true,
				players: sim.allPlayers,
				units: sim.units,
				buildings: sim.buildings,
				castles: sim.castles
			})
		).toEqual({ type: 'castle', team: 'west' });
	});
});
