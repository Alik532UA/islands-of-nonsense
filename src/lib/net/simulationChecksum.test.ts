import { describe, expect, it } from 'vitest';
import { Simulation } from '$lib/engine/simulation';
import { computeSimStateChecksum } from './simulationChecksum';

describe('simulation checksum', () => {
	it('detects compensating building HP changes and worker state changes', () => {
		const makeSim = () => {
			const sim = new Simulation({ botDifficulty: 0, startGold: 2000, seed: 123 });
			sim.decorations = [];
			expect(sim.build('west', 'cg11_forge', 25, 20)).toBeTruthy();
			expect(sim.build('east', 'cg11_forge', 25, 20)).toBeTruthy();
			return sim;
		};
		const first = makeSim();
		const second = makeSim();
		expect(computeSimStateChecksum(first)).toBe(computeSimStateChecksum(second));
		second.buildings[0].hp += 10;
		second.buildings[1].hp -= 10;
		expect(computeSimStateChecksum(first)).not.toBe(computeSimStateChecksum(second));
		second.buildings[0].hp -= 10;
		second.buildings[1].hp += 10;
		second.players.west.worker!.targetX += 1;
		expect(computeSimStateChecksum(first)).not.toBe(computeSimStateChecksum(second));
	});

	it('ignores object insertion order but preserves entity order', () => {
		const first = new Simulation({ botDifficulty: 0, startGold: 2000, seed: 123 });
		const second = new Simulation({ botDifficulty: 0, startGold: 2000, seed: 123 });
		first.castleCannonUpgraded = { west: true, east: false };
		second.castleCannonUpgraded = { east: false, west: true };
		expect(computeSimStateChecksum(first)).toBe(computeSimStateChecksum(second));

		first.spawnUnitDirectly({ team: 'west', lane: 'top', x: 300, y: 220 });
		second.spawnUnitDirectly({ team: 'west', lane: 'top', x: 300, y: 220 });
		first.spawnUnitDirectly({ team: 'east', lane: 'top', x: 900, y: 220 });
		second.spawnUnitDirectly({ team: 'east', lane: 'top', x: 900, y: 220 });
		expect(computeSimStateChecksum(first)).toBe(computeSimStateChecksum(second));
		[first.units[0], first.units[1]] = [first.units[1], first.units[0]];
		expect(computeSimStateChecksum(first)).not.toBe(computeSimStateChecksum(second));
	});

	it('checksums a large entity set and detects a single-entity divergence', () => {
		const sim = new Simulation({ botDifficulty: 0, startGold: 2000, seed: 456 });
		for (let index = 0; index < 1000; index++) {
			sim.spawnUnitDirectly({
				team: index % 2 === 0 ? 'west' : 'east',
				lane: index % 3 === 0 ? 'top' : 'bottom',
				x: index,
				y: index % 600
			});
		}

		const before = computeSimStateChecksum(sim);
		expect(before).toMatch(/^[a-f0-9]{16}$/);
		sim.units[500].hp -= 1;
		expect(computeSimStateChecksum(sim)).not.toBe(before);
	});
});
