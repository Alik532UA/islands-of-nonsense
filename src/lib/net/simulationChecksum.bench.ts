import { bench, describe } from 'vitest';
import { Simulation } from '$lib/engine/simulation';
import { computeSimStateChecksum } from './simulationChecksum';

function createSimulation(unitCount: number): Simulation {
	const sim = new Simulation({ botDifficulty: 0, startGold: 2000, seed: 456 });
	for (let index = 0; index < unitCount; index++) {
		sim.spawnUnitDirectly({
			team: index % 2 === 0 ? 'west' : 'east',
			lane: index % 3 === 0 ? 'top' : 'bottom',
			x: index,
			y: index % 600
		});
	}
	return sim;
}

describe('simulation checksum performance', () => {
	const sim300 = createSimulation(300);
	const sim1000 = createSimulation(1000);

	bench('300 units', () => {
		computeSimStateChecksum(sim300);
	});
	bench('1000 units', () => {
		computeSimStateChecksum(sim1000);
	});
});
