import { describe, it, expect, beforeEach } from 'vitest';
import { Simulation } from './simulation';
import { TOP_LANE_Y } from './constants';

describe('Point 7: Authentic Spell & Projectile VFX', () => {
	let sim: Simulation;

	beforeEach(() => {
		sim = new Simulation({ botDifficulty: 0, startGold: 1000 });
	});

	it('створює процедурні ефекти блискавок (lightningEffects) при спрацьовуванні Chain Lightning', () => {
		// Spawn Shaman / Far Seer with Chain Lightning
		sim.spawnUnitDirectly({
			team: 'west',
			lane: 'top',
			x: 1000,
			y: TOP_LANE_Y,
			abilityType: 'chain_lightning'
		});

		// Spawn 3 enemy targets in range
		sim.spawnUnitDirectly({ team: 'east', lane: 'top', x: 1100, y: TOP_LANE_Y });
		sim.spawnUnitDirectly({ team: 'east', lane: 'top', x: 1150, y: TOP_LANE_Y });
		sim.spawnUnitDirectly({ team: 'east', lane: 'top', x: 1200, y: TOP_LANE_Y });

		expect(sim.lightningEffects.length).toBe(0);

		// Step simulation to trigger ability
		sim.combatSystem.updateUnits(0.1);

		expect(sim.lightningEffects.length).toBeGreaterThanOrEqual(3);
		const firstArc = sim.lightningEffects[0];
		expect(firstArc.timer).toBeGreaterThan(0);
		expect(firstArc.color).toBe(0x67e8f9); // Electric cyan

		// Step simulation past timer to verify cleanup
		sim.step(0.4);
		expect(sim.lightningEffects.length).toBe(0);
	});

	it('створює ефект громового удару (Thunderbolt) з електричним розрядом', () => {
		sim.spawnUnitDirectly({
			team: 'west',
			lane: 'top',
			x: 1000,
			y: TOP_LANE_Y,
			abilityType: 'thunderbolt'
		});

		sim.spawnUnitDirectly({ team: 'east', lane: 'top', x: 1150, y: TOP_LANE_Y });

		expect(sim.lightningEffects.length).toBe(0);

		sim.combatSystem.updateUnits(0.1);

		expect(sim.lightningEffects.length).toBe(1);
		expect(sim.lightningEffects[0].color).toBe(0x38bdf8);
	});

	it('снаряди облоги мають балістичну дугу (arcHeight >= 65)', () => {
		const siegeUnit = sim.spawnUnitDirectly({
			team: 'west',
			lane: 'top',
			x: 1000,
			y: TOP_LANE_Y,
			range: 450
		});
		siegeUnit.attackType = 'siege';

		const enemy = sim.spawnUnitDirectly({
			team: 'east',
			lane: 'top',
			x: 1300,
			y: TOP_LANE_Y
		});

		sim.combatSystem.performAttack(siegeUnit, enemy);

		expect(sim.projectiles.length).toBe(1);
		const proj = sim.projectiles[0];
		expect(proj.attackType).toBe('siege');
		expect(proj.arcHeight).toBeGreaterThanOrEqual(65);
	});

	it('снаряди крижаних юнітів позначаються прапорцем hasFrost', () => {
		const frostArcher = sim.spawnUnitDirectly({
			team: 'west',
			lane: 'top',
			x: 1000,
			y: TOP_LANE_Y,
			range: 400,
			frostOnHit: true
		});

		const enemy = sim.spawnUnitDirectly({
			team: 'east',
			lane: 'top',
			x: 1300,
			y: TOP_LANE_Y
		});

		sim.combatSystem.performAttack(frostArcher, enemy);

		expect(sim.projectiles.length).toBe(1);
		expect(sim.projectiles[0].hasFrost).toBe(true);
	});

	it('бліжній бій встановлює attackAnimTimer та створює melee_slash ефект', () => {
		const melee = sim.spawnUnitDirectly({
			team: 'west',
			lane: 'top',
			x: 1000,
			y: TOP_LANE_Y,
			range: 60
		});
		const enemy = sim.spawnUnitDirectly({
			team: 'east',
			lane: 'top',
			x: 1040,
			y: TOP_LANE_Y
		});

		sim.combatSystem.performAttack(melee, enemy);

		expect(melee.attackAnimTimer).toBeGreaterThan(0);
		const firstSlash = sim.combatVfx.find((v) => v.kind === 'melee_slash');
		expect(firstSlash).toBeDefined();

		sim.step(0.4);
		expect(sim.combatVfx.some((v) => v.id === firstSlash!.id)).toBe(false);
	});

	it('дальній бій створює ranged_release при пострілі та projectile_hit при влучанні', () => {
		const archer = sim.spawnUnitDirectly({
			team: 'west',
			lane: 'top',
			x: 1000,
			y: TOP_LANE_Y,
			range: 400
		});
		const enemy = sim.spawnUnitDirectly({
			team: 'east',
			lane: 'top',
			x: 1120,
			y: TOP_LANE_Y
		});

		sim.combatSystem.performAttack(archer, enemy);
		expect(archer.attackAnimTimer).toBeGreaterThan(0);
		expect(sim.combatVfx.some((v) => v.kind === 'ranged_release')).toBe(true);

		// Step simulation until projectile reaches target
		sim.step(0.35);
		expect(sim.combatVfx.some((v) => v.kind === 'projectile_hit')).toBe(true);
	});

	it('застосування магії встановлює spellAnimTimer і створює spell_cast / spell_aoe', () => {
		const priest = sim.spawnUnitDirectly({
			team: 'west',
			lane: 'top',
			x: 1000,
			y: TOP_LANE_Y,
			abilityType: 'heal'
		});
		const wounded = sim.spawnUnitDirectly({
			team: 'west',
			lane: 'top',
			x: 1050,
			y: TOP_LANE_Y,
			hp: 200
		});
		wounded.hp = 50;

		sim.combatSystem.updateUnits(0.1);
		expect(priest.spellAnimTimer).toBeGreaterThan(0);
		expect(sim.combatVfx.some((v) => v.kind === 'spell_cast')).toBe(true);
	});

	it('смерть юніта створює death_burst ефект', () => {
		const attacker = sim.spawnUnitDirectly({
			team: 'west',
			lane: 'top',
			x: 1000,
			y: TOP_LANE_Y,
			range: 60,
			damage: 500
		});
		const victim = sim.spawnUnitDirectly({
			team: 'east',
			lane: 'top',
			x: 1030,
			y: TOP_LANE_Y,
			hp: 50
		});

		sim.combatSystem.performAttack(attacker, victim);
		expect(victim.state).toBe('DEAD');
		expect(sim.combatVfx.some((v) => v.kind === 'death_burst')).toBe(true);
	});

	it('черга combat VFX обмежена і не перевищує захищений ліміт 220', () => {
		for (let i = 0; i < 225; i++) {
			sim.addCombatVfx({
				kind: 'spell_cast',
				x: i,
				y: i,
				radius: 10,
				color: 0xffffff,
				timer: 1,
				maxTimer: 1
			});
		}

		expect(sim.combatVfx).toHaveLength(220);
		expect(sim.combatVfx[0].id).toBe('cvfx_6');
		expect(new Set(sim.combatVfx.map((vfx) => vfx.id)).size).toBe(220);
	});

	it('завершені combat VFX видаляються після таймера без витоку памʼяті', () => {
		sim.addCombatVfx({
			kind: 'projectile_hit',
			x: 100,
			y: 100,
			radius: 12,
			color: 0xf59e0b,
			timer: 0.05,
			maxTimer: 0.05
		});

		sim.step(0.1);

		expect(sim.combatVfx).toHaveLength(0);
	});
});
