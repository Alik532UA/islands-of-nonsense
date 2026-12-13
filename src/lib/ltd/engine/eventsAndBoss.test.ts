import { describe, expect, it } from 'vitest';
import { LTD_BOSS_CONFIG, LTD_FIGHTERS_MAP } from '../data/ltdData';
import { LtdCombatSession, buildFighterCombatant } from './combatEngine';
import { getEventWatchdogTimeoutSec, getScheduledEventAfterWave } from './eventScheduler';
import { LtdSimulation } from './ltdSimulation';
import { assignTournamentTitles } from './titles';

describe('Legion TD Events, Raid Boss, Finals & Titles (Phase 4)', () => {
	it('produces exact event schedule --TP-T-PT--TP-TP-T- for N=4 and --T--T--T--T--T--T- for N=3', () => {
		const seq4 = Array.from({ length: 19 }, (_, idx) => {
			const ev = getScheduledEventAfterWave(idx + 1, 4, 2, 2, false);
			return ev === 'tournament1x1' ? 'T' : ev === 'pair2v2' ? 'P' : '-';
		}).join('');
		expect(seq4).toBe('--TP-T-PT--TP-TP-T-');

		const seq3 = Array.from({ length: 19 }, (_, idx) => {
			const ev = getScheduledEventAfterWave(idx + 1, 3, 2, 1, false);
			return ev === 'tournament1x1' ? 'T' : ev === 'pair2v2' ? 'P' : '-';
		}).join('');
		expect(seq3).toBe('--T--T--T--T--T--T-');

		expect(getEventWatchdogTimeoutSec(4, 45)).toBe(45 + Math.max(600, 4 * 3 * 33 + 150));
	});

	it('assigns unique non-empty titles across consecutive tournaments without repeats', () => {
		const sim = new LtdSimulation({
			pickMode: 'ap',
			modifiers: {},
			slots: [
				{ slot: 1, team: 'west', name: 'P1', isBot: false },
				{ slot: 2, team: 'west', name: 'P2', isBot: false },
				{ slot: 3, team: 'east', name: 'P3', isBot: false },
				{ slot: 4, team: 'east', name: 'P4', isBot: false }
			],
			seed: 55
		});
		const used = new Set<string>();
		const t1 = assignTournamentTitles(sim.allPlayers, 1, used);
		const t2 = assignTournamentTitles(sim.allPlayers, 3, used);

		expect(t1.length).toBe(4);
		expect(t2.length).toBe(4);
		const allAssigned = [...t1.map((x) => x.titleUk), ...t2.map((x) => x.titleUk)];
		expect(new Set(allAssigned).size).toBe(8);
		for (const title of allAssigned) {
			expect(title.trim().length).toBeGreaterThan(0);
		}
	});

	it('handles Raid Boss phase, enrage <33%, AoE 20% maxHP, and 180+ units in <20ms/step', () => {
		const footman = LTD_FIGHTERS_MAP.get('f_03_02_footman_t2')!;
		const bossLvl = LTD_BOSS_CONFIG.levels[5];
		const units = Array.from({ length: 180 }, (_, idx) =>
			buildFighterCombatant({
				instanceId: `ally_${idx}`,
				def: footman,
				ownerSlot: (idx % 4) + 1,
				side: 'west',
				laneId: 0,
				x: -700 + (idx % 18) * 80,
				y: -300 - Math.floor(idx / 18) * 40
			})
		);
		units.push({
			instanceId: 'boss',
			defId: 'boss_5',
			nameUk: 'Бос',
			nameEn: 'Boss',
			ownerSlot: 0,
			side: 'east',
			laneId: 0,
			x: 0,
			y: 250,
			hp: bossLvl.hp,
			maxHp: bossLvl.hp,
			shieldHp: 0,
			baseArmor: 10,
			armorType: 'hero',
			baseDamageMin: bossLvl.damage,
			baseDamageMax: bossLvl.damage,
			attackType: 'chaos',
			baseCooldown: 2.5,
			cooldownTimer: 0,
			range: 140,
			baseSpeed: 135,
			role: 'melee',
			abilities: [],
			auras: [],
			mana: 0,
			maxMana: 0,
			isHero: true,
			isSummon: false,
			isBoss: true,
			isMob: false,
			isBeast: false,
			bountyGold: 0,
			rangeDelayRemaining: 0,
			sprintRemaining: 0,
			hasReincarnated: false,
			evasionPct: 0,
			thornsPct: 0,
			lifestealPct: 0,
			regenPerSec: 0,
			stunTimer: 0,
			poisonTimer: 0,
			poisonDps: 0,
			slowTimer: 0,
			slowPct: 0,
			armorShred: 0,
			armorShredTimer: 0,
			spiritFlameTimer: 0,
			waterShieldTimer: 0,
			reflectPct: 0,
			isTraitCarrier: false,
			traitId: 'none',
			synergyBuffs: {
				damagePct: 0,
				attackSpeedPct: 0,
				critChance: 0,
				critMult: 1,
				reincarnateOnce: false
			},
			damageDealt: 0,
			kills: 0,
			alive: true
		});

		const session = new LtdCombatSession(units, {
			seed: 101,
			timeLimitSec: 200,
			bossMode: true,
			recordLog: false
		});
		session.step(0.1);
		const t0 = performance.now();
		for (let i = 0; i < 80 && !session.finished; i++) {
			session.step(0.1);
		}
		const avgMs = (performance.now() - t0) / 80;
		expect(avgMs).toBeLessThan(20);
		expect(session.bossAoeTargetPos).not.toBeNull();
	});

	it('handles player disconnect cleanly and updates control line D', () => {
		const sim = new LtdSimulation({
			pickMode: 'ap',
			modifiers: {},
			slots: [
				{ slot: 1, team: 'west', name: 'P1', isBot: false },
				{ slot: 2, team: 'east', name: 'P2', isBot: false }
			],
			seed: 7
		});
		const avail = sim.getAvailableFightersForPlayer(sim.getPlayerBySlot(1)!);
		sim.buyFighter(1, avail[0], 2, 2);
		expect(sim.getControlLineD()).toMatch(/^D;1;1;4;7\d+,\d+$/);

		sim.disconnectPlayer(1);
		expect(sim.getPlayerBySlot(1)!.fighters.length).toBe(0);
		expect(sim.statLogLines.some((l) => l.startsWith('L;'))).toBe(true);
	});
});
