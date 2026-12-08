import { describe, it, expect } from 'vitest';
import { Simulation } from './simulation';
import { computeSimStateChecksum } from '$lib/net/simulationChecksum';

describe('Simulation Snapshot & SpatialHashGrid Parity', () => {
	it('restores mid-battle simulation state with bit-identical determinism over subsequent ticks', () => {
		const continuous = new Simulation({
			botDifficulty: 30,
			startGold: 1200,
			seed: 4242,
			teamSize: 2,
			autoStepBots: true,
			isRunning: true
		});
		const restored = new Simulation({
			botDifficulty: 30,
			startGold: 1200,
			seed: 4242,
			teamSize: 2,
			autoStepBots: true,
			isRunning: true
		});

		continuous.build('west', 'h000', 25, 20, undefined, continuous.players.west);
		continuous.build('east', 'h029', 25, 20, undefined, continuous.players.east);

		for (let i = 0; i < 1800; i++) {
			continuous.step(1 / 60);
		}
		expect(continuous.tick).toBe(1800);
		expect(continuous.units.length).toBeGreaterThan(0);

		const snap = continuous.exportSnapshot();
		restored.restoreSnapshot(snap);
		expect(computeSimStateChecksum(restored)).toBe(computeSimStateChecksum(continuous));

		// Mutate continuous further; snapshot must stay isolated and deterministic from tick 1800
		continuous.upgradeForge('west', 'attack', continuous.players.west);
		restored.upgradeForge('west', 'attack', restored.players.west);
		continuous.fireCastleCannon('west', 'long', continuous.players.west);
		restored.fireCastleCannon('west', 'long', restored.players.west);

		for (let i = 0; i < 600; i++) {
			continuous.step(1 / 60);
			restored.step(1 / 60);
		}

		expect(restored.tick).toBe(2400);
		expect(computeSimStateChecksum(restored)).toBe(computeSimStateChecksum(continuous));
	});

	it('covers every Simulation own property in SimulationSnapshot or explicit non-snapshot allowlist and preserves BotAI cannon cooldown', () => {
		const sim = new Simulation({
			botDifficulty: 30,
			startGold: 1200,
			seed: 99,
			autoStepBots: true,
			isRunning: true
		});
		const snap = sim.exportSnapshot();
		const snapKeys = new Set([
			...Object.keys(snap),
			...Object.keys(snap.privateState),
			'castleCooldowns',
			'incomeCarry'
		]);
		const nonSnapshotAllowlist = new Set([
			'config',
			'stateVersion',
			'arenaWidth',
			'arenaHeight',
			'topLaneY',
			'midLaneY',
			'bottomLaneY',
			'players',
			'teamMembers',
			'spatialGrid',
			'workerSystem',
			'buildingSystem',
			'combatSystem',
			'economySystem'
		]);

		for (const key of Object.keys(sim)) {
			if (key.startsWith('on')) continue; // event callbacks
			const covered = snapKeys.has(key) || nonSnapshotAllowlist.has(key);
			expect(covered, `Missing Simulation property "${key}" in SimulationSnapshot`).toBe(true);
		}

		// Verify BotAI lastBotCannonFireTime is captured and restored identically
		const bot = sim.bots[0];
		expect(bot).toBeDefined();
		(bot as unknown as { lastBotCannonFireTime: number }).lastBotCannonFireTime = 123.45;
		const withCannonSnap = sim.exportSnapshot();
		expect(withCannonSnap.bots[0].lastBotCannonFireTime).toBe(123.45);

		const restored = new Simulation({
			botDifficulty: 30,
			startGold: 1200,
			seed: 99,
			autoStepBots: true,
			isRunning: true
		});
		restored.restoreSnapshot(withCannonSnap);
		expect(restored.bots[0].getChecksumState().lastBotCannonFireTime).toBe(123.45);
	});

	it('respects lane isolation, air filtering, and nearest-distance tie-breaking in SpatialHashGrid.findClosestEnemy', () => {
		const sim = new Simulation({
			botDifficulty: 0,
			startGold: 500,
			seed: 777,
			isRunning: true
		});
		const grid = sim.spatialGrid;
		grid.clear();

		const mkUnit = (
			id: string,
			team: 'west' | 'east',
			lane: 'top' | 'mid' | 'bottom',
			x: number,
			y: number,
			flying = false
		) =>
			({
				instanceId: id,
				defId: 'hfoo',
				name: id,
				team,
				lane,
				x,
				y,
				hp: 100,
				maxHp: 100,
				armor: 0,
				armorType: 'heavy',
				damage: 10,
				attackType: 'normal',
				attackSpeed: 1,
				attackCooldown: 0,
				range: 50,
				moveSpeed: 200,
				state: 'MOVING',
				flying,
				targetId: null
			}) as unknown as import('./types').Unit;

		grid.insert(mkUnit('same_team', 'west', 'top', 1010, 600));
		grid.insert(mkUnit('other_lane', 'east', 'bottom', 1005, 600));
		grid.insert(mkUnit('air_unit', 'east', 'top', 1020, 600, true));
		grid.insert(mkUnit('ground_far', 'east', 'top', 1120, 600, false));
		grid.insert(mkUnit('ground_near', 'east', 'top', 1060, 600, false));

		expect(grid.findClosestEnemy(1000, 600, 300, 'west', 'top', false)?.instanceId).toBe(
			'ground_near'
		);
		expect(grid.findClosestEnemy(1000, 600, 300, 'west', 'top', true)?.instanceId).toBe('air_unit');
		expect(grid.findClosestEnemy(1000, 600, 300, 'west', 'mid', true)).toBeNull();
	});

	it('isolates nested unit, worker, inventory, and cooldown collections across export and restore', () => {
		const sim = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 313,
			isRunning: true
		});
		sim.build('west', 'h000', 25, 20, undefined, sim.players.west);
		for (let i = 0; i < 1800; i++) sim.step(1 / 60);

		const unit = sim.units[0];
		expect(unit).toBeDefined();
		unit.buffs = [{ type: 'bloodlust', timer: 5, value: 0.25 }];
		unit.path = [{ x: 100, y: 200 }];
		sim.itemCooldowns.west.scroll = 12;
		sim.players.west.stats.damageByAttackType = { normal: 42 };
		if (sim.players.west.worker) {
			sim.players.west.worker.inventory = [
				{
					id: 'test_item',
					name: 'Test',
					description: 'Test',
					autoAttack: { damage: 10, range: 100, interval: 1, timer: 0.5 }
				}
			];
		}

		const snap = sim.exportSnapshot();
		const expectedChecksum = computeSimStateChecksum(sim);

		// Mutate live sim nested structures after export
		unit.buffs[0].timer = 999;
		unit.path[0].x = 9999;
		sim.itemCooldowns.west.scroll = 0;
		sim.players.west.stats.damageByAttackType.normal = 9999;
		if (sim.players.west.worker?.inventory?.[0]?.autoAttack) {
			sim.players.west.worker.inventory[0].autoAttack.timer = 99;
		}

		const restored = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 313,
			isRunning: true
		});
		restored.restoreSnapshot(snap);
		expect(computeSimStateChecksum(restored)).toBe(expectedChecksum);

		// Mutating restored sim must not corrupt the stored snapshot either
		restored.units[0].buffs![0].timer = 777;
		const restoredAgain = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 313,
			isRunning: true
		});
		restoredAgain.restoreSnapshot(snap);
		expect(restoredAgain.units[0].buffs?.[0].timer).toBe(5);
	});
});
