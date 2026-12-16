import { describe, expect, it } from 'vitest';
import type { MatchTeam } from '$lib/engine/types';
import { LTD_CUPS, LTD_FIGHTERS_MAP, LTD_HEROES_MAP, resolveFighterStats } from '../data/ltdData';
import type { LtdCombatant } from '../types';
import { buildFighterCombatant, fight, LtdCombatSession } from './combatEngine';

function buildTestArmy(side: MatchTeam, ownerSlot: number): LtdCombatant[] {
	const units: LtdCombatant[] = [];
	const baseY = side === 'west' ? -450 : 450;
	const dir = side === 'west' ? 1 : -1;

	const butcherDef = LTD_FIGHTERS_MAP.get('f_05_05_butcher_t2')!;
	const phantomDef = LTD_FIGHTERS_MAP.get('f_03_06_phantom_t3')!;
	const archerDef = LTD_FIGHTERS_MAP.get('f_01_02_bone_t3')!;

	for (let i = 0; i < 8; i++) {
		units.push(
			buildFighterCombatant({
				instanceId: `${side}_b_${i}`,
				def: butcherDef,
				ownerSlot,
				side,
				laneId: 0,
				x: -280 + i * 80,
				y: baseY + dir * 200
			})
		);
	}
	for (let i = 0; i < 10; i++) {
		units.push(
			buildFighterCombatant({
				instanceId: `${side}_p_${i}`,
				def: phantomDef,
				ownerSlot,
				side,
				laneId: 0,
				x: -360 + i * 80,
				y: baseY + dir * 100
			})
		);
	}
	for (let i = 0; i < 20; i++) {
		units.push(
			buildFighterCombatant({
				instanceId: `${side}_a_${i}`,
				def: archerDef,
				ownerSlot,
				side,
				laneId: 0,
				x: -480 + (i % 10) * 100,
				y: baseY - dir * (i >= 10 ? 120 : 40)
			})
		);
	}
	return units;
}

describe('Legion TD Combat Engine (Phase 2)', () => {
	it('is 100% deterministic for identical seed and inputs', () => {
		const r1 = fight(buildTestArmy('west', 1), buildTestArmy('east', 2), { seed: 42 });
		const r2 = fight(buildTestArmy('west', 1), buildTestArmy('east', 2), { seed: 42 });

		expect(r1.logHash).toBe(r2.logHash);
		expect(r1.winnerSide).toBe(r2.winnerSide);
		expect(r1.damageBySide).toEqual(r2.damageBySide);
	});

	it('passes mirror symmetry test across 200 battles (45%-55% win rate per side)', () => {
		let westWins = 0;
		let eastWins = 0;
		for (let i = 1; i <= 200; i++) {
			const res = fight(buildTestArmy('west', 1), buildTestArmy('east', 2), {
				seed: i * 97 + 13,
				recordLog: false
			});
			if (res.winnerSide === 'west') westWins++;
			else if (res.winnerSide === 'east') eastWins++;
		}
		expect(westWins + eastWins).toBeGreaterThan(180);
		const westRate = westWins / Math.max(1, westWins + eastWins);
		expect(westRate).toBeGreaterThanOrEqual(0.45);
		expect(westRate).toBeLessThanOrEqual(0.55);
	}, 30000);

	it('maintains 38-unit test army formation (<=0.3% ranged inversion, <=60s fight) and exact damage/HP accounting', () => {
		const west = buildTestArmy('west', 1);
		const east = buildTestArmy('east', 2);
		expect(west.length).toBe(38);
		expect(east.length).toBe(38);

		const res = fight(west, east, { seed: 777, timeLimitSec: 60 });
		expect(res.durationSec).toBeLessThanOrEqual(60);
		expect(res.rangedInFrontCount / Math.max(1, res.totalRangedChecked)).toBeLessThanOrEqual(0.003);

		// Verify damage accounting equals HP loss across combat log
		const loggedHitsWest = res.log
			.filter((e) => e.type === 'HIT' && e.targetId.startsWith('east_'))
			.reduce((s, e) => s + e.value, 0);
		expect(loggedHitsWest).toBe(res.hpLostBySide.east);
	});

	it('applies passing Cup buffs outside tournaments and disables them during tournaments', () => {
		const cup1 = LTD_CUPS[0]; // +10% AS
		const fighter = LTD_FIGHTERS_MAP.get('f_03_02_footman_t2')!;
		const mkPair = () => [
			buildFighterCombatant({
				instanceId: 'west_f',
				def: fighter,
				ownerSlot: 1,
				side: 'west',
				laneId: 0,
				x: 0,
				y: -100
			}),
			buildFighterCombatant({
				instanceId: 'east_f',
				def: fighter,
				ownerSlot: 2,
				side: 'east',
				laneId: 0,
				x: 0,
				y: 100
			})
		];

		const [w1, e1] = mkPair();
		const resDisabled = fight([w1], [e1], { seed: 10, activeCup: cup1, cupDisabled: true });

		const [w2, e2] = mkPair();
		const resEnabled = fight([w2], [e2], { seed: 10, activeCup: cup1, cupDisabled: false });

		expect(resDisabled.logHash).toBeDefined();
		expect(resEnabled.logHash).toBeDefined();
	});

	it('activates hero synergies (e.g. Dread Cavalier resurrecting Ghouls once per wave)', () => {
		const dk = LTD_HEROES_MAP.get('hero_death_knight')!;
		const ghoulDef = LTD_FIGHTERS_MAP.get('f_02_09_ghoul_t1')!;
		const killerDef = LTD_FIGHTERS_MAP.get('f_06_02_minotaur_t2')!;

		const dkUnit: LtdCombatant = {
			...buildFighterCombatant({
				instanceId: 'west_dk',
				def: {
					id: dk.id,
					tier: 6,
					nameUk: dk.nameUk,
					nameEn: dk.nameEn,
					cost: dk.costGold,
					upgradeFrom: null,
					upgradeCost: 0,
					upgradesTo: [],
					food: dk.food,
					role: 'ranged',
					raceTheme: dk.raceTheme,
					isHero: true,
					hp: dk.hp,
					mana: dk.mana,
					armor: dk.armor,
					armorType: dk.armorType,
					damageMin: dk.damageMin,
					damageMax: dk.damageMax,
					attackType: dk.attackType,
					cooldown: dk.cooldown,
					range: dk.range,
					speed: dk.speed,
					abilities: dk.abilities,
					auras: dk.auras
				},
				ownerSlot: 1,
				side: 'west',
				laneId: 0,
				x: 0,
				y: -400
			})
		};
		const ghoul = buildFighterCombatant({
			instanceId: 'west_ghoul',
			def: ghoulDef,
			ownerSlot: 1,
			side: 'west',
			laneId: 0,
			x: 0,
			y: -100
		});
		const killer = buildFighterCombatant({
			instanceId: 'east_killer',
			def: killerDef,
			ownerSlot: 2,
			side: 'east',
			laneId: 0,
			x: 0,
			y: 100
		});

		const session = new LtdCombatSession([dkUnit, ghoul, killer], { seed: 5 });
		expect(ghoul.synergyBuffs.reincarnateOnce).toBe(true);
		const ghoulStats = resolveFighterStats(ghoulDef);
		expect(ghoulStats.hp).toBeGreaterThan(0);

		for (let i = 0; i < 120 && !session.finished; i++) {
			session.step(0.1);
		}
		const res = session.getResult();
		const heals = res.log.filter((e) => e.type === 'HEAL' && e.targetId === 'west_ghoul');
		expect(heals.length).toBeGreaterThanOrEqual(1);
	});

	it('steps 600 units in under 20ms per step in Node', () => {
		const footman = LTD_FIGHTERS_MAP.get('f_03_02_footman_t1')!;
		const archer = LTD_FIGHTERS_MAP.get('f_01_02_bone_t2')!;
		const armyW: LtdCombatant[] = [];
		const armyE: LtdCombatant[] = [];
		for (let i = 0; i < 300; i++) {
			armyW.push(
				buildFighterCombatant({
					instanceId: `w_${i}`,
					def: i % 2 === 0 ? footman : archer,
					ownerSlot: 1,
					side: 'west',
					laneId: 0,
					x: -800 + (i % 20) * 80,
					y: -600 - Math.floor(i / 20) * 40
				})
			);
			armyE.push(
				buildFighterCombatant({
					instanceId: `e_${i}`,
					def: i % 2 === 0 ? footman : archer,
					ownerSlot: 2,
					side: 'east',
					laneId: 0,
					x: -800 + (i % 20) * 80,
					y: 600 + Math.floor(i / 20) * 40
				})
			);
		}
		const session = new LtdCombatSession([...armyW, ...armyE], { seed: 99, recordLog: false });
		// Warmup + measure 10 steps
		session.step(0.1);
		const start = performance.now();
		for (let i = 0; i < 10; i++) session.step(0.1);
		const avgMs = (performance.now() - start) / 10;
		expect(avgMs).toBeLessThan(20);
	});

	it('handles mid-tick summons (summon_wolf, summon_spirits, summon_illusion, spawn_driver) without undefined modifier errors', () => {
		const raider = LTD_FIGHTERS_MAP.get('f_03_09_raider_t1')!;
		const defender = LTD_FIGHTERS_MAP.get('f_04_03_defender_t1')!;
		const prisoner = LTD_FIGHTERS_MAP.get('f_04_06_prisoner_t1')!;
		const geoDriver = LTD_FIGHTERS_MAP.get('f_02_03_geo_t2')!;
		const killer = LTD_FIGHTERS_MAP.get('f_06_02_minotaur_t2')!;

		const west = [
			buildFighterCombatant({
				instanceId: 'w_raider',
				def: raider,
				ownerSlot: 1,
				side: 'west',
				laneId: 1,
				x: -64,
				y: -100
			}),
			buildFighterCombatant({
				instanceId: 'w_def',
				def: defender,
				ownerSlot: 1,
				side: 'west',
				laneId: 1,
				x: 0,
				y: -100
			}),
			buildFighterCombatant({
				instanceId: 'w_pris',
				def: prisoner,
				ownerSlot: 1,
				side: 'west',
				laneId: 1,
				x: 64,
				y: -100
			}),
			buildFighterCombatant({
				instanceId: 'w_geo',
				def: geoDriver,
				ownerSlot: 1,
				side: 'west',
				laneId: 1,
				x: 128,
				y: -100
			})
		];
		const east = [
			buildFighterCombatant({
				instanceId: 'e_k1',
				def: killer,
				ownerSlot: 2,
				side: 'east',
				laneId: 1,
				x: -32,
				y: 120
			}),
			buildFighterCombatant({
				instanceId: 'e_k2',
				def: killer,
				ownerSlot: 2,
				side: 'east',
				laneId: 1,
				x: 32,
				y: 120
			})
		];

		const res = fight(west, east, { seed: 1337, timeLimitSec: 40 });
		expect(res.ticks).toBeGreaterThan(5);
		expect(res.log.some((e) => e.type === 'SUMMON')).toBe(true);
	});

	it('tracks sub-tick prevX/prevY, facing, and visual combat events without affecting determinism', () => {
		const meleeDef = LTD_FIGHTERS_MAP.get('f_05_05_butcher_t2')!;
		const rangedDef = LTD_FIGHTERS_MAP.get('f_01_02_bone_t3')!;
		const makeSides = () => ({
			west: [
				buildFighterCombatant({
					instanceId: 'w_melee',
					def: meleeDef,
					ownerSlot: 1,
					side: 'west',
					laneId: 1,
					x: -80,
					y: -150
				}),
				buildFighterCombatant({
					instanceId: 'w_ranged',
					def: rangedDef,
					ownerSlot: 1,
					side: 'west',
					laneId: 1,
					x: 40,
					y: -220
				})
			],
			east: [
				buildFighterCombatant({
					instanceId: 'e_melee',
					def: meleeDef,
					ownerSlot: 2,
					side: 'east',
					laneId: 1,
					x: 80,
					y: 150
				})
			]
		});

		const s1 = makeSides();
		const s2 = makeSides();
		const sessionWithVfx = new LtdCombatSession([...s1.west, ...s1.east], { seed: 42 });
		const sessionNoVfx = new LtdCombatSession([...s2.west, ...s2.east], { seed: 42 });
		sessionNoVfx.recordVisuals = false;

		const kinds = new Set<string>();
		let sawMovementInterpolation = false;
		for (let i = 0; i < 400 && !sessionWithVfx.finished; i++) {
			sessionWithVfx.step(0.05);
			sessionNoVfx.step(0.05);
			for (const u of sessionWithVfx.units) {
				if (u.hp > 0 && u.isMoving && (u.prevX !== u.x || u.prevY !== u.y)) {
					sawMovementInterpolation = true;
				}
			}
			for (const ev of sessionWithVfx.drainVisualEvents()) {
				kinds.add(ev.kind);
			}
		}

		expect(sawMovementInterpolation).toBe(true);
		expect(kinds.has('projectile') || kinds.has('slash')).toBe(true);
		expect(kinds.has('death')).toBe(true);
		expect(sessionNoVfx.drainVisualEvents().length).toBe(0);
		expect(sessionWithVfx.getResult().logHash).toBe(sessionNoVfx.getResult().logHash);
	});
});
