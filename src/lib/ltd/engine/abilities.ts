import type { LtdAbilitySpec, LtdCombatant, LtdCupDef, LtdHeroDef } from '../types';
import { LTD_FIGHTERS_MAP, LTD_HEROES_MAP, resolveFighterStats } from '../data/ltdData';

export interface ComputedCombatModifiers {
	damageMult: number;
	attackSpeedMult: number;
	moveSpeedMult: number;
	armorBonus: number;
	regenPerSec: number;
	lifestealPct: number;
	thornsPct: number;
	evasionPct: number;
	manaRegenPctPerSec: number;
}

const PALADIN_INFANTRY_IDS = new Set([
	'f_01_04_militia_t1',
	'f_01_04_militia_t2',
	'f_01_05_recruit_t1',
	'f_01_05_recruit_t2',
	'f_03_02_footman_t1',
	'f_03_02_footman_t2',
	'f_03_15_captain_t1',
	'f_03_15_captain_t2',
	'f_05_06_knight_t1',
	'f_05_06_knight_t2'
]);

const SEA_THEME = 'Наги';

/**
 * Computes layered combat modifiers for a unit from auras, active buffs,
 * hero synergies, and active passing Cup (disabled in 1v1 tournaments).
 */
export function computeUnitModifiers(
	unit: LtdCombatant,
	auraSources: readonly LtdCombatant[],
	activeCup: LtdCupDef | null,
	cupDisabled: boolean,
	bossCrowdedSlow = 0,
	bossDamageCompensationMult = 1
): ComputedCombatModifiers {
	let dmgPct = unit.synergyBuffs.damagePct;
	let asPct = unit.synergyBuffs.attackSpeedPct;
	let msPct = 0;
	let armorBonus = -unit.armorShred;
	let regenPerSec = unit.regenPerSec;
	let lifestealPct = unit.lifestealPct;
	let thornsPct = unit.thornsPct;
	let evasionPct = unit.evasionPct;
	let manaRegenPctPerSec = 0;

	if (unit.spiritFlameTimer > 0) {
		dmgPct += 0.3;
		armorBonus += 3;
	}
	if (unit.waterShieldTimer > 0) {
		armorBonus += 8;
	}
	if (unit.sprintRemaining > 0) {
		msPct += 0.5;
	}
	if (unit.slowTimer > 0) {
		msPct -= unit.slowPct;
		asPct -= unit.slowPct * 0.6;
	}

	for (const ab of unit.abilities) {
		if (ab.id === 'berserk' && ab.value) {
			const missingPct = 1 - Math.max(0, unit.hp) / Math.max(1, unit.maxHp);
			asPct += ab.value * (0.4 + 0.6 * missingPct);
		} else if (ab.id === 'regen' && ab.value) {
			regenPerSec += unit.maxHp * ab.value;
		} else if (ab.id === 'evasion' && ab.value) {
			evasionPct = Math.max(evasionPct, ab.value);
		} else if (ab.id === 'lifesteal' && ab.value) {
			lifestealPct += ab.value;
		} else if (ab.id === 'thorns' && ab.value) {
			thornsPct += ab.value;
		}
	}

	// Wave trait intrinsic bonuses
	if (unit.isMob) {
		if (unit.traitId === 'haste') msPct += 0.15;
		else if (unit.traitId === 'swift_attack') asPct += 0.1;
		else if (unit.traitId === 'vampiric') lifestealPct += 0.2;
		else if (unit.traitId === 'regeneration' && unit.hp < unit.maxHp) {
			regenPerSec += unit.maxHp * 0.01;
		} else if (unit.traitId === 'armored') armorBonus += 4;
		else if (unit.traitId === 'evasion' && unit.isTraitCarrier) {
			evasionPct = Math.max(evasionPct, 0.15);
		}
	}

	// Passing Cup effects (outside tournament 1v1)
	if (activeCup && !cupDisabled && !unit.isMob && !unit.isBoss) {
		asPct += activeCup.attackSpeedBonus;
		dmgPct += activeCup.damagePctBonus;
		armorBonus += activeCup.armorBonus;
		regenPerSec += unit.maxHp * activeCup.regenPctPerSec;
		lifestealPct += activeCup.lifestealPct;
	}

	// Boss fight copy speed adjustment & damage compensation
	if (bossCrowdedSlow > 0 && !unit.isBoss && !unit.isMob) {
		asPct -= bossCrowdedSlow;
	}

	// Scan auras from pre-filtered alive aura sources in same lane
	const seenUniqueAuras = new Set<string>();
	for (let i = 0; i < auraSources.length; i++) {
		const other = auraSources[i];
		if (!other.alive || other.laneId !== unit.laneId) continue;

		// Wave 7/10/19 Defender Aura on carrier mobs
		if (
			other.isMob &&
			other.side === unit.side &&
			other.traitId === 'defender_aura' &&
			other.isTraitCarrier
		) {
			const dx = other.x - unit.x;
			const dy = other.y - unit.y;
			if (dx * dx + dy * dy <= 700 * 700) {
				const auraVal = unit.maxHp > 5000 ? 5 : 4;
				const key = `mob_def_${other.side}`;
				if (!seenUniqueAuras.has(key)) {
					seenUniqueAuras.add(key);
					armorBonus += auraVal;
				}
			}
		}

		if (other.auras.length === 0) continue;
		const dx = other.x - unit.x;
		const dy = other.y - unit.y;
		const distSq = dx * dx + dy * dy;

		for (let a = 0; a < other.auras.length; a++) {
			const aura = other.auras[a];
			if (distSq > aura.radius * aura.radius) continue;
			const sameSide = other.side === unit.side;
			if (aura.targetSelfTeam && !sameSide) continue;
			if (!aura.targetSelfTeam && sameSide) continue;
			if (aura.meleeOnly && unit.role !== 'melee') continue;
			if (aura.rangedOnly && unit.role !== 'ranged') continue;

			const stackKey = `${aura.id}_${other.side}`;
			if (seenUniqueAuras.has(stackKey)) continue;
			seenUniqueAuras.add(stackKey);

			switch (aura.id) {
				case 'aura_dmg_pct':
				case 'aura_ranged_dmg_pct':
					dmgPct += aura.value;
					break;
				case 'aura_armor':
					armorBonus += aura.value;
					break;
				case 'aura_as_pct':
					asPct += aura.value;
					break;
				case 'aura_ms_pct':
					msPct += aura.value;
					break;
				case 'aura_regen':
					regenPerSec += aura.value;
					break;
				case 'aura_mana_regen':
					manaRegenPctPerSec += aura.value;
					break;
				case 'aura_lifesteal':
					lifestealPct += aura.value;
					break;
				case 'aura_thorns':
					thornsPct += aura.value;
					break;
				case 'aura_enemy_dmg_pct':
					dmgPct -= aura.value;
					break;
				case 'aura_enemy_armor':
					armorBonus -= aura.value;
					break;
				case 'aura_enemy_slow_pct':
					msPct -= aura.value;
					break;
				case 'aura_water_boost': {
					const def = LTD_FIGHTERS_MAP.get(unit.defId);
					if (def?.raceTheme === SEA_THEME) {
						dmgPct += aura.value;
					}
					break;
				}
				case 'aura_paladin_infantry':
					if (PALADIN_INFANTRY_IDS.has(unit.defId)) {
						armorBonus += aura.value;
					}
					break;
			}
		}
	}

	const rawDmgMult = Math.max(0.15, 1 + dmgPct) * bossDamageCompensationMult;
	const rawAsMult = Math.max(0.2, 1 + asPct);
	const rawMsMult = Math.max(0.2, 1 + msPct);

	return {
		damageMult: rawDmgMult,
		attackSpeedMult: rawAsMult,
		moveSpeedMult: rawMsMult,
		armorBonus,
		regenPerSec,
		lifestealPct: Math.min(0.85, Math.max(0, lifestealPct)),
		thornsPct: Math.min(0.6, Math.max(0, thornsPct)),
		evasionPct: Math.min(0.6, Math.max(0, evasionPct)),
		manaRegenPctPerSec
	};
}

/**
 * Applies hero-specific "own fighter" synergies (Ky*) when an ally hero is present on the same lane/army.
 */
export function applyHeroSynergies(combatants: LtdCombatant[]): void {
	const heroesByTeamLane = new Map<string, LtdHeroDef[]>();
	for (const c of combatants) {
		if (!c.isHero) continue;
		const hero = LTD_HEROES_MAP.get(c.defId);
		if (!hero) continue;
		const key = `${c.side}_${c.laneId}`;
		const list = heroesByTeamLane.get(key) ?? [];
		list.push(hero);
		heroesByTeamLane.set(key, list);
	}

	for (const c of combatants) {
		if (c.isHero || c.isMob || c.isBoss) continue;
		const heroes = heroesByTeamLane.get(`${c.side}_${c.laneId}`);
		if (!heroes) continue;
		for (const hero of heroes) {
			if (!hero.synergyTargetIds.includes(c.defId)) continue;
			const eff = hero.synergyEffects;
			if (eff.damagePct) c.synergyBuffs.damagePct += eff.damagePct;
			if (eff.attackSpeedPct) c.synergyBuffs.attackSpeedPct += eff.attackSpeedPct;
			if (eff.hpPct) {
				const add = Math.round(c.maxHp * eff.hpPct);
				c.maxHp += add;
				c.hp += add;
			}
			if (eff.armorBonus) c.baseArmor += eff.armorBonus;
			if (eff.evasionPct) c.evasionPct = Math.max(c.evasionPct, eff.evasionPct);
			if (eff.critChance) {
				c.synergyBuffs.critChance = Math.max(c.synergyBuffs.critChance, eff.critChance);
				c.synergyBuffs.critMult = Math.max(c.synergyBuffs.critMult, eff.critMult ?? 2.0);
			}
			if (eff.reincarnateOnce) c.synergyBuffs.reincarnateOnce = true;
		}
	}
}

export function createSummonCombatant(
	summoner: LtdCombatant,
	ab: LtdAbilitySpec,
	seq: number
): LtdCombatant | null {
	if (!ab.summonId) return null;
	const def = LTD_FIGHTERS_MAP.get(ab.summonId);
	if (!def) return null;
	const stats = resolveFighterStats(def);
	return {
		instanceId: `${summoner.instanceId}_sum_${seq}`,
		defId: def.id,
		nameUk: def.nameUk,
		nameEn: def.nameEn,
		ownerSlot: summoner.ownerSlot,
		side: summoner.side,
		laneId: summoner.laneId,
		x: summoner.x + (summoner.side === 'west' ? 24 : -24),
		y: summoner.y,
		hp: stats.hp,
		maxHp: stats.hp,
		shieldHp: 0,
		baseArmor: stats.armor,
		armorType: def.armorType ?? 'medium',
		baseDamageMin: stats.damageMin,
		baseDamageMax: stats.damageMax,
		attackType: def.attackType ?? 'normal',
		baseCooldown: stats.cooldown,
		cooldownTimer: 0.3,
		range: stats.range,
		baseSpeed: stats.speed,
		role: def.role,
		abilities: def.abilities,
		auras: def.auras,
		mana: def.mana ?? 0,
		maxMana: def.mana ?? 0,
		isHero: false,
		isSummon: true,
		isBoss: false,
		isMob: false,
		isBeast: false,
		bountyGold: 1,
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
	};
}
