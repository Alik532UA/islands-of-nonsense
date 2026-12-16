import { calculateDamage } from '$lib/engine/damageMatrix';
import type { MatchTeam } from '$lib/engine/types';
import {
	LTD_BOSS_AOE_MAX_HP_PCT,
	LTD_BOSS_AOE_RADIUS,
	LTD_BOSS_CROWDED_THRESHOLD,
	LTD_BOSS_COPY_SLOW_CROWDED,
	LTD_BOSS_COPY_SLOW_NORMAL,
	LTD_BOSS_ENRAGE_AS_BONUS,
	LTD_BOSS_ENRAGE_HP_PCT,
	LTD_EVENT_FIGHT_LIMIT_SEC,
	LTD_RANGED_MARCH_DELAY_SEC,
	LTD_SIM_TICK_DT
} from '../constants';
import { LTD_BOSS_CONFIG, resolveFighterStats } from '../data/ltdData';
import type {
	LtdAbilitySpec,
	LtdCombatLogEntry,
	LtdCombatVisualEvent,
	LtdCombatant,
	LtdCupDef,
	LtdFighterDef
} from '../types';
import { applyHeroSynergies, computeUnitModifiers, createSummonCombatant } from './abilities';
import { DeterministicRng } from './prng';

export interface LtdFightOptions {
	seed: number;
	timeLimitSec?: number;
	activeCup?: LtdCupDef | null;
	cupDisabled?: boolean;
	bossMode?: boolean;
	applyRangedDelay?: boolean;
	laneId?: number;
	recordLog?: boolean;
	recordVisuals?: boolean;
}

export interface LtdFightResult {
	winnerSide: MatchTeam | 'draw';
	durationSec: number;
	ticks: number;
	damageBySide: Record<MatchTeam, number>;
	damageBySlot: Record<number, number>;
	remainingHpBySide: Record<MatchTeam, number>;
	remainingCountBySide: Record<MatchTeam, number>;
	hpLostBySide: Record<MatchTeam, number>;
	rangedInFrontCount: number;
	totalRangedChecked: number;
	log: LtdCombatLogEntry[];
	logHash: string;
}

export interface LtdCombatantFactoryInput {
	instanceId: string;
	def: LtdFighterDef;
	ownerSlot: number;
	side: MatchTeam;
	laneId: number;
	x: number;
	y: number;
	temperLevel?: number;
	applyRangedDelay?: boolean;
}

export function buildFighterCombatant(input: LtdCombatantFactoryInput): LtdCombatant {
	const stats = resolveFighterStats(input.def);
	const temper = Math.max(0, input.temperLevel ?? 0);
	const hp = Math.round(stats.hp * (1 + temper * 0.08));
	const armor = stats.armor + temper;
	const isRanged = input.def.role === 'ranged' || stats.range > 150;

	return {
		instanceId: input.instanceId,
		defId: input.def.id,
		nameUk: input.def.nameUk,
		nameEn: input.def.nameEn,
		ownerSlot: input.ownerSlot,
		side: input.side,
		laneId: input.laneId,
		x: input.x,
		y: input.y,
		prevX: input.x,
		prevY: input.y,
		facing: input.side === 'west' ? 1 : -1,
		isMoving: false,
		attackAnimTimer: 0,
		hp,
		maxHp: hp,
		shieldHp: 0,
		baseArmor: armor,
		armorType: input.def.armorType ?? 'medium',
		baseDamageMin: stats.damageMin,
		baseDamageMax: stats.damageMax,
		attackType: input.def.attackType ?? 'normal',
		baseCooldown: stats.cooldown,
		cooldownTimer: 0,
		range: stats.range,
		baseSpeed: stats.speed,
		role: input.def.role,
		abilities: input.def.abilities,
		auras: input.def.auras,
		mana: input.def.mana ?? 0,
		maxMana: input.def.mana ?? 0,
		isHero: Boolean(input.def.isHero),
		isSummon: Boolean(input.def.isSummon),
		isBoss: false,
		isMob: false,
		isBeast: false,
		bountyGold: 0,
		rangeDelayRemaining:
			input.applyRangedDelay !== false && isRanged ? LTD_RANGED_MARCH_DELAY_SEC : 0,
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

function hashCombatLog(
	log: readonly LtdCombatLogEntry[],
	damageBySide: Record<MatchTeam, number>
): string {
	let h = 0x811c9dc5;
	const mix = (n: number) => {
		h = Math.imul(h ^ (n | 0), 0x01000193);
	};
	mix(Math.round(damageBySide.west));
	mix(Math.round(damageBySide.east));
	for (let i = 0; i < log.length; i++) {
		const e = log[i];
		mix(e.tick);
		mix(Math.round(e.value));
		mix(e.type.charCodeAt(0));
		for (let c = 0; c < e.sourceId.length; c++) mix(e.sourceId.charCodeAt(c));
		for (let c = 0; c < e.targetId.length; c++) mix(e.targetId.charCodeAt(c));
	}
	return (h >>> 0).toString(16).padStart(8, '0');
}

interface GridBucketMap {
	cellSize: number;
	buckets: Map<number, LtdCombatant[]>;
}

function buildSpatialBuckets(units: readonly LtdCombatant[], cellSize = 180): GridBucketMap {
	const buckets = new Map<number, LtdCombatant[]>();
	for (let i = 0; i < units.length; i++) {
		const u = units[i];
		if (!u.alive) continue;
		const cx = Math.floor(u.x / cellSize) + 512;
		const cy = Math.floor(u.y / cellSize) + 512;
		const key = (cx << 12) | (cy & 0xfff);
		let list = buckets.get(key);
		if (!list) {
			list = [];
			buckets.set(key, list);
		}
		list.push(u);
	}
	return { cellSize, buckets };
}

function findClosestEnemy(
	attacker: LtdCombatant,
	allUnits: readonly LtdCombatant[],
	grid: GridBucketMap,
	preferReverseTie = false
): { target: LtdCombatant; distSq: number } | null {
	const cs = grid.cellSize;
	const acx = Math.floor(attacker.x / cs) + 512;
	const acy = Math.floor(attacker.y / cs) + 512;
	let best: LtdCombatant | null = null;
	let bestDistSq = Infinity;

	const consider = (cand: LtdCombatant) => {
		if (!cand.alive || cand.side === attacker.side || cand.laneId !== attacker.laneId) return;
		const dx = cand.x - attacker.x;
		const dy = cand.y - attacker.y;
		const d2 = dx * dx + dy * dy;
		if (d2 < bestDistSq || (d2 === bestDistSq && preferReverseTie)) {
			bestDistSq = d2;
			best = cand;
		}
	};

	// Search local 5x5 neighborhood first
	for (let ox = -2; ox <= 2; ox++) {
		for (let oy = -2; oy <= 2; oy++) {
			const list = grid.buckets.get(((acx + ox) << 12) | ((acy + oy) & 0xfff));
			if (!list) continue;
			for (let i = 0; i < list.length; i++) {
				consider(list[i]);
			}
		}
	}
	if (best) return { target: best, distSq: bestDistSq };

	// Fallback full scan in same lane
	for (let i = 0; i < allUnits.length; i++) {
		consider(allUnits[i]);
	}
	return best ? { target: best, distSq: bestDistSq } : null;
}

/**
 * Deterministic tick-by-tick combat simulator for Legion TD arenas and waves.
 */
export class LtdCombatSession {
	public rng: DeterministicRng;
	public units: LtdCombatant[];
	public tick = 0;
	public elapsedSec = 0;
	public finished = false;
	public timeLimitSec: number;
	public activeCup: LtdCupDef | null;
	public cupDisabled: boolean;
	public bossMode: boolean;
	public recordLog: boolean;
	public recordVisuals: boolean;

	public damageBySide: Record<MatchTeam, number> = { west: 0, east: 0 };
	public damageBySlot: Record<number, number> = {};
	public initialHpBySide: Record<MatchTeam, number> = { west: 0, east: 0 };
	public totalHealingBySide: Record<MatchTeam, number> = { west: 0, east: 0 };
	public rangedInFrontCount = 0;
	public totalRangedChecked = 0;
	public log: LtdCombatLogEntry[] = [];
	public visualEvents: LtdCombatVisualEvent[] = [];

	private abilityCooldowns = new Map<string, number>();
	private summonSeq = 1;
	private visualSeq = 1;
	private bossAoeTimer = LTD_BOSS_CONFIG.aoePauseByPhaseSec.above66;
	private bossEnraged = false;
	public bossAoeTargetPos: { x: number; y: number } | null = null;

	constructor(units: LtdCombatant[], options: LtdFightOptions) {
		this.rng = new DeterministicRng(options.seed);
		this.units = units;
		this.timeLimitSec = options.timeLimitSec ?? LTD_EVENT_FIGHT_LIMIT_SEC;
		this.activeCup = options.activeCup ?? null;
		this.cupDisabled = Boolean(options.cupDisabled);
		this.bossMode = Boolean(options.bossMode);
		this.recordLog = options.recordLog !== false;
		this.recordVisuals = options.recordVisuals !== false;

		applyHeroSynergies(this.units);
		for (const u of this.units) {
			if (u.prevX === undefined) u.prevX = u.x;
			if (u.prevY === undefined) u.prevY = u.y;
			if (u.facing === undefined) u.facing = u.side === 'west' ? 1 : -1;
			if (u.side === 'west' || u.side === 'east') {
				this.initialHpBySide[u.side] += u.hp;
			}
			if (options.applyRangedDelay !== false && (u.role === 'ranged' || u.range > 150)) {
				u.rangeDelayRemaining = Math.max(u.rangeDelayRemaining, LTD_RANGED_MARCH_DELAY_SEC);
			}
		}
		this.measureInitialFormationInversions();
	}

	private measureInitialFormationInversions(): void {
		for (const side of ['west', 'east'] as const) {
			const meleeYs = this.units
				.filter((u) => u.side === side && u.role === 'melee')
				.map((u) => u.y);
			if (meleeYs.length === 0) continue;
			const frontMeleeY = side === 'west' ? Math.max(...meleeYs) : Math.min(...meleeYs);
			for (const u of this.units) {
				if (u.side !== side || u.role !== 'ranged') continue;
				this.totalRangedChecked++;
				const inFront = side === 'west' ? u.y > frontMeleeY + 8 : u.y < frontMeleeY - 8;
				if (inFront) this.rangedInFrontCount++;
			}
		}
	}

	public drainVisualEvents(): LtdCombatVisualEvent[] {
		if (this.visualEvents.length === 0) return [];
		return this.visualEvents.splice(0, this.visualEvents.length);
	}

	private pushVisual(ev: Omit<LtdCombatVisualEvent, 'id'>): void {
		if (!this.recordVisuals || this.visualEvents.length >= 120) return;
		this.visualEvents.push({ id: this.visualSeq++, ...ev });
	}

	private recordEvent(
		type: LtdCombatLogEntry['type'],
		sourceId: string,
		targetId: string,
		value: number,
		ownerSlot?: number
	): void {
		if (!this.recordLog) return;
		this.log.push({
			tick: this.tick,
			timeSec: Math.round(this.elapsedSec * 100) / 100,
			type,
			sourceId,
			targetId,
			value,
			...(ownerSlot !== undefined ? { ownerSlot } : {})
		});
	}

	private applyDamageToTarget(
		attacker: LtdCombatant | null,
		target: LtdCombatant,
		rawDamage: number,
		attackType: LtdCombatant['attackType'],
		armorBonusOnTarget: number,
		isSpell = false
	): number {
		if (!target.alive || this.finished) return 0;

		if (!isSpell && attacker && target.evasionPct > 0) {
			// Check effective evasion handled by caller via mod, plus fallback
		}

		const effectiveArmor = target.baseArmor + armorBonusOnTarget;
		const postMitigation = isSpell
			? Math.max(1, Math.round(rawDamage))
			: calculateDamage(attackType, target.armorType, rawDamage, effectiveArmor);

		let remaining = postMitigation;
		let shieldAbsorbed = 0;
		if (target.shieldHp > 0) {
			const absorb = Math.min(target.shieldHp, remaining);
			target.shieldHp -= absorb;
			remaining -= absorb;
			shieldAbsorbed = absorb;
		}

		// Mana shield ability absorbs 35% of post-mitigation if unit has mana
		if (remaining > 0 && target.mana > 0 && target.abilities.some((a) => a.id === 'mana_shield')) {
			const absorb = Math.min(remaining * 0.35, target.mana * 2);
			target.mana = Math.max(0, target.mana - absorb * 0.5);
			remaining = Math.max(1, Math.round(remaining - absorb));
		}

		const prevHp = target.hp;
		const hpLoss = Math.min(prevHp, remaining);
		target.hp = prevHp - hpLoss;

		const totalEffective = hpLoss + shieldAbsorbed;
		if (attacker && (attacker.side === 'west' || attacker.side === 'east')) {
			attacker.damageDealt += totalEffective;
			this.damageBySide[attacker.side] += totalEffective;
			this.damageBySlot[attacker.ownerSlot] =
				(this.damageBySlot[attacker.ownerSlot] ?? 0) + totalEffective;
		}
		if (hpLoss > 0) {
			this.recordEvent(
				'HIT',
				attacker?.instanceId ?? 'env',
				target.instanceId,
				hpLoss,
				attacker?.ownerSlot
			);
		}

		if (target.hp <= 0) {
			this.handleUnitDeath(target, attacker);
		}
		return hpLoss;
	}

	private handleUnitDeath(unit: LtdCombatant, killer: LtdCombatant | null): void {
		if (!unit.alive) return;
		const canReincarnate =
			!unit.hasReincarnated &&
			(unit.synergyBuffs.reincarnateOnce || unit.abilities.some((a) => a.id === 'reincarnate'));
		if (canReincarnate) {
			unit.hasReincarnated = true;
			const healAmt = unit.maxHp;
			unit.hp = healAmt;
			if (unit.side === 'west' || unit.side === 'east') {
				this.totalHealingBySide[unit.side] += healAmt;
			}
			this.recordEvent('HEAL', unit.instanceId, unit.instanceId, healAmt, unit.ownerSlot);
			return;
		}

		unit.alive = false;
		unit.hp = 0;
		if (killer) killer.kills++;
		this.recordEvent('DEATH', killer?.instanceId ?? 'env', unit.instanceId, 0, unit.ownerSlot);
		this.pushVisual({
			kind: 'death',
			fromX: unit.x,
			fromY: unit.y,
			toX: unit.x,
			toY: unit.y,
			side: unit.side,
			bountyGold: unit.side === 'east' ? unit.bountyGold : 0
		});

		// Death summon (e.g. Armored Clockwork spawns pilot)
		for (const ab of unit.abilities) {
			if (ab.id === 'spawn_driver') {
				const sum = createSummonCombatant(unit, ab, this.summonSeq++);
				if (sum) {
					this.units.push(sum);
					if (sum.side === 'west' || sum.side === 'east') {
						this.initialHpBySide[sum.side] += sum.hp;
					}
					this.recordEvent('SUMMON', unit.instanceId, sum.instanceId, sum.hp, unit.ownerSlot);
				}
			}
		}
	}

	public step(dt = LTD_SIM_TICK_DT): void {
		if (this.finished) return;

		this.tick++;
		this.elapsedSec += dt;

		// Check end condition at start of tick
		const aliveWest = this.units.filter((u) => u.alive && u.side === 'west');
		const aliveEast = this.units.filter((u) => u.alive && u.side === 'east');
		if (aliveWest.length === 0 || aliveEast.length === 0 || this.elapsedSec > this.timeLimitSec) {
			this.finished = true;
			return;
		}

		// Boss crowded slow & compensation
		let bossCrowdedSlow = 0;
		let bossDmgMult = 1;
		if (this.bossMode) {
			const copyCount = aliveWest.length + aliveEast.length - 1;
			bossCrowdedSlow =
				copyCount > LTD_BOSS_CROWDED_THRESHOLD
					? LTD_BOSS_COPY_SLOW_CROWDED
					: LTD_BOSS_COPY_SLOW_NORMAL;
			bossDmgMult = 1 / Math.max(0.1, 1 - bossCrowdedSlow);
		}

		// Pre-filter aura sources once per tick for O(N * A) instead of O(N^2)
		const auraSources: LtdCombatant[] = [];
		for (let i = 0; i < this.units.length; i++) {
			const u = this.units[i];
			if (!u.alive) continue;
			if (u.auras.length > 0 || (u.isMob && u.traitId === 'defender_aura' && u.isTraitCarrier)) {
				auraSources.push(u);
			}
		}

		// Precompute modifiers for alive units (and helper for mid-tick summons)
		const modsMap = new Map<string, ReturnType<typeof computeUnitModifiers>>();
		const getMods = (unit: LtdCombatant) => {
			let m = modsMap.get(unit.instanceId);
			if (!m) {
				m = computeUnitModifiers(
					unit,
					auraSources,
					this.activeCup,
					this.cupDisabled,
					bossCrowdedSlow,
					bossDmgMult
				);
				modsMap.set(unit.instanceId, m);
			}
			return m;
		};
		for (let i = 0; i < this.units.length; i++) {
			const u = this.units[i];
			if (!u.alive) continue;
			getMods(u);
		}

		// Process periodic timers, regen, poison, boss AoE, healers
		const timerUnitCount = this.units.length;
		for (let i = 0; i < timerUnitCount; i++) {
			const u = this.units[i];
			if (!u.alive) continue;
			u.prevX = u.x;
			u.prevY = u.y;
			u.isMoving = false;
			if (u.attackAnimTimer && u.attackAnimTimer > 0) {
				u.attackAnimTimer = Math.max(0, u.attackAnimTimer - dt);
			}
			const mods = getMods(u);

			if (u.rangeDelayRemaining > 0)
				u.rangeDelayRemaining = Math.max(0, u.rangeDelayRemaining - dt);
			if (u.sprintRemaining > 0) u.sprintRemaining = Math.max(0, u.sprintRemaining - dt);
			if (u.stunTimer > 0) u.stunTimer = Math.max(0, u.stunTimer - dt);
			if (u.slowTimer > 0) u.slowTimer = Math.max(0, u.slowTimer - dt);
			if (u.armorShredTimer > 0) {
				u.armorShredTimer = Math.max(0, u.armorShredTimer - dt);
				if (u.armorShredTimer <= 0) u.armorShred = 0;
			}
			if (u.spiritFlameTimer > 0) u.spiritFlameTimer = Math.max(0, u.spiritFlameTimer - dt);
			if (u.waterShieldTimer > 0) u.waterShieldTimer = Math.max(0, u.waterShieldTimer - dt);
			if (u.cooldownTimer > 0) u.cooldownTimer = Math.max(0, u.cooldownTimer - dt);

			if (mods.manaRegenPctPerSec > 0 && u.maxMana > 0) {
				u.mana = Math.min(u.maxMana, u.mana + u.maxMana * mods.manaRegenPctPerSec * dt);
			}

			// Regen
			if (mods.regenPerSec > 0 && u.hp < u.maxHp) {
				const heal = Math.min(u.maxHp - u.hp, mods.regenPerSec * dt);
				u.hp += heal;
				if (heal > 0 && (u.side === 'west' || u.side === 'east')) {
					this.totalHealingBySide[u.side] += heal;
				}
			}

			// Poison DoT
			if (u.poisonTimer > 0) {
				u.poisonTimer = Math.max(0, u.poisonTimer - dt);
				const dot = Math.min(u.hp, u.poisonDps * dt);
				if (dot > 0) {
					u.hp -= dot;
					this.recordEvent('HIT', 'poison', u.instanceId, dot);
					if (u.hp <= 0) {
						this.handleUnitDeath(u, null);
						continue;
					}
				}
			}

			// Wave 12/25 Healer trait
			if (u.isMob && u.traitId === 'healers' && u.isTraitCarrier) {
				const cdKey = `${u.instanceId}_mobheal`;
				const rem = (this.abilityCooldowns.get(cdKey) ?? 0) - dt;
				if (rem <= 0) {
					this.abilityCooldowns.set(cdKey, 1.0);
					let healed = 0;
					for (let j = 0; j < this.units.length && healed < 5; j++) {
						const ally = this.units[j];
						if (
							!ally.alive ||
							ally.side !== u.side ||
							ally.laneId !== u.laneId ||
							ally.hp >= ally.maxHp
						) {
							continue;
						}
						const dx = ally.x - u.x;
						const dy = ally.y - u.y;
						if (dx * dx + dy * dy <= 400 * 400) {
							const amt = Math.min(ally.maxHp - ally.hp, ally.maxHp * 0.02);
							ally.hp += amt;
							if (ally.side === 'west' || ally.side === 'east') {
								this.totalHealingBySide[ally.side] += amt;
							}
							healed++;
						}
					}
				} else {
					this.abilityCooldowns.set(cdKey, rem);
				}
			}

			// Boss phase & AoE
			if (u.isBoss) {
				const hpPct = u.hp / Math.max(1, u.maxHp);
				if (!this.bossEnraged && hpPct <= LTD_BOSS_ENRAGE_HP_PCT) {
					this.bossEnraged = true;
				}
				this.bossAoeTimer -= dt;
				if (this.bossAoeTimer <= 0) {
					const phasePause =
						hpPct > 0.66
							? LTD_BOSS_CONFIG.aoePauseByPhaseSec.above66
							: hpPct > 0.33
								? LTD_BOSS_CONFIG.aoePauseByPhaseSec.mid
								: LTD_BOSS_CONFIG.aoePauseByPhaseSec.below33;
					this.bossAoeTimer = phasePause;
					const enemies = this.units.filter((e) => e.alive && e.side !== u.side);
					if (enemies.length > 0) {
						const center = enemies[this.rng.nextInt(0, enemies.length)];
						this.bossAoeTargetPos = { x: center.x, y: center.y };
						for (const e of enemies) {
							const dx = e.x - center.x;
							const dy = e.y - center.y;
							if (dx * dx + dy * dy <= LTD_BOSS_AOE_RADIUS * LTD_BOSS_AOE_RADIUS) {
								const targetMod = modsMap.get(e.instanceId);
								this.applyDamageToTarget(
									u,
									e,
									Math.round(e.maxHp * LTD_BOSS_AOE_MAX_HP_PCT),
									'chaos',
									targetMod?.armorBonus ?? 0,
									true
								);
							}
						}
					}
				}
			}
		}

		// Spatial grid for fast targeting (built on positions before this tick's moves)
		const grid = buildSpatialBuckets(this.units, 180);

		// Phase 1: Determine targets and movement deltas using frozen positions
		const moveUpdates: Array<{ unit: LtdCombatant; dx: number; dy: number }> = [];
		const readyAttackers: Array<{ attacker: LtdCombatant; target: LtdCombatant }> = [];
		const reverseTie = this.tick % 2 === 1;

		const phaseStartCount = this.units.length;
		for (let i = 0; i < phaseStartCount; i++) {
			const u = this.units[i];
			if (!u.alive || u.stunTimer > 0 || u.rangeDelayRemaining > 0) continue;
			const mods = getMods(u);

			// Active cooldown abilities (heals, summons, AoE spells)
			this.processUnitCooldownAbilities(u, modsMap, dt);

			const found = findClosestEnemy(u, this.units, grid, reverseTie);
			if (!found) continue;

			const { target, distSq } = found;
			const effectiveRange = u.range + 16;
			if (distSq > effectiveRange * effectiveRange) {
				const dist = Math.sqrt(distSq);
				const speed = u.baseSpeed * mods.moveSpeedMult;
				const stepDist = Math.min(dist - u.range * 0.9, speed * dt);
				if (stepDist > 0 && dist > 0.001) {
					moveUpdates.push({
						unit: u,
						dx: ((target.x - u.x) / dist) * stepDist,
						dy: ((target.y - u.y) / dist) * stepDist
					});
				}
				continue;
			}

			if (u.cooldownTimer <= 0) {
				readyAttackers.push({ attacker: u, target });
			}
		}

		// Apply movements simultaneously
		for (let i = 0; i < moveUpdates.length; i++) {
			const m = moveUpdates[i];
			m.unit.isMoving = true;
			if (Math.abs(m.dx) > 0.15) {
				m.unit.facing = m.dx >= 0 ? 1 : -1;
			}
			m.unit.x += m.dx;
			m.unit.y += m.dy;
		}

		// Phase 2: Execute attacks in deterministically shuffled order to eliminate index bias
		this.rng.shuffle(readyAttackers);
		for (let i = 0; i < readyAttackers.length; i++) {
			const { attacker, target } = readyAttackers[i];
			if (!attacker.alive || !target.alive) continue;
			const mods = getMods(attacker);
			let effectiveAsMult = mods.attackSpeedMult;
			if (attacker.isBoss && this.bossEnraged) {
				effectiveAsMult += LTD_BOSS_ENRAGE_AS_BONUS;
			}
			attacker.cooldownTimer = attacker.baseCooldown / Math.max(0.2, effectiveAsMult);
			this.executeAttack(attacker, target, mods, modsMap);
		}

		// Re-check end condition after actions
		const remWest = this.units.some((u) => u.alive && u.side === 'west');
		const remEast = this.units.some((u) => u.alive && u.side === 'east');
		if (!remWest || !remEast || this.elapsedSec >= this.timeLimitSec) {
			this.finished = true;
		}
	}

	private processUnitCooldownAbilities(
		u: LtdCombatant,
		modsMap: Map<string, ReturnType<typeof computeUnitModifiers>>,
		dt: number
	): void {
		for (let a = 0; a < u.abilities.length; a++) {
			const ab = u.abilities[a];
			if (!ab.cooldown) continue;
			const key = `${u.instanceId}_${ab.id}_${a}`;
			const left = (this.abilityCooldowns.get(key) ?? 1.0) - dt;
			if (left > 0) {
				this.abilityCooldowns.set(key, left);
				continue;
			}

			let cast = false;
			if (ab.id === 'summon_wolf' || ab.id === 'summon_spirits' || ab.id === 'summon_illusion') {
				const count = ab.summonCount ?? 1;
				for (let k = 0; k < count; k++) {
					const sum = createSummonCombatant(u, ab, this.summonSeq++);
					if (sum) {
						this.units.push(sum);
						if (sum.side === 'west' || sum.side === 'east') {
							this.initialHpBySide[sum.side] += sum.hp;
						}
						this.recordEvent('SUMMON', u.instanceId, sum.instanceId, sum.hp, u.ownerSlot);
						cast = true;
					}
				}
			} else if (ab.id === 'heal_cast') {
				const injured = this.units.find(
					(ally) =>
						ally.alive && ally.side === u.side && ally.laneId === u.laneId && ally.hp < ally.maxHp
				);
				if (injured) {
					const healAmt = Math.min(injured.maxHp - injured.hp, ab.value ?? 200);
					injured.hp += healAmt;
					if (injured.side === 'west' || injured.side === 'east') {
						this.totalHealingBySide[injured.side] += healAmt;
					}
					this.recordEvent('HEAL', u.instanceId, injured.instanceId, healAmt, u.ownerSlot);
					cast = true;
				}
			} else if (ab.id === 'heal_wave') {
				const injuredList = this.units
					.filter(
						(ally) =>
							ally.alive && ally.side === u.side && ally.laneId === u.laneId && ally.hp < ally.maxHp
					)
					.sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp);
				if (injuredList.length > 0) {
					let amt = ab.value ?? 300;
					const jumps = ab.maxTargets ?? 4;
					for (let j = 0; j < Math.min(jumps, injuredList.length); j++) {
						const ally = injuredList[j];
						const heal = Math.min(ally.maxHp - ally.hp, amt);
						ally.hp += heal;
						if (ally.side === 'west' || ally.side === 'east') {
							this.totalHealingBySide[ally.side] += heal;
						}
						this.recordEvent('HEAL', u.instanceId, ally.instanceId, heal, u.ownerSlot);
						amt *= 0.5;
					}
					cast = true;
				}
			} else if (ab.id === 'spirit_flame') {
				const ally = this.units.find(
					(al) =>
						al.alive && al.side === u.side && al.laneId === u.laneId && al.spiritFlameTimer <= 0
				);
				if (ally) {
					ally.spiritFlameTimer = ab.duration ?? 15;
					cast = true;
				}
			} else if (ab.id === 'water_shield') {
				const ally = this.units.find(
					(al) =>
						al.alive && al.side === u.side && al.laneId === u.laneId && al.waterShieldTimer <= 0
				);
				if (ally) {
					ally.waterShieldTimer = ab.duration ?? 15;
					cast = true;
				}
			} else if (ab.id === 'blizzard' || ab.id === 'starfall' || ab.id === 'monsoon') {
				const rad = ab.radius ?? 600;
				const dmg = ab.bonusDamage ?? (ab.value ?? 140) * (ab.duration ?? 1);
				const enemies = this.units.filter(
					(e) =>
						e.alive &&
						e.side !== u.side &&
						e.laneId === u.laneId &&
						(e.x - u.x) ** 2 + (e.y - u.y) ** 2 <= rad * rad
				);
				if (enemies.length > 0) {
					const maxTargets = ab.id === 'monsoon' ? 3 : enemies.length;
					for (let eIdx = 0; eIdx < Math.min(maxTargets, enemies.length); eIdx++) {
						const e = enemies[eIdx];
						this.applyDamageToTarget(
							u,
							e,
							dmg,
							'magic',
							modsMap.get(e.instanceId)?.armorBonus ?? 0,
							true
						);
					}
					cast = true;
				}
			}

			this.abilityCooldowns.set(key, cast ? ab.cooldown : 0.5);
		}
	}

	private executeAttack(
		attacker: LtdCombatant,
		target: LtdCombatant,
		attackerMods: ReturnType<typeof computeUnitModifiers>,
		modsMap: Map<string, ReturnType<typeof computeUnitModifiers>>
	): void {
		attacker.attackAnimTimer = 0.28;
		if (Math.abs(target.x - attacker.x) > 2) {
			attacker.facing = target.x >= attacker.x ? 1 : -1;
		}
		this.pushVisual({
			kind: attacker.range > 150 || attacker.role === 'ranged' ? 'projectile' : 'slash',
			fromX: attacker.x,
			fromY: attacker.y,
			toX: target.x,
			toY: target.y,
			attackType: attacker.attackType,
			side: attacker.side
		});

		const targetMods = modsMap.get(target.instanceId);
		const evasion = targetMods?.evasionPct ?? target.evasionPct;
		if (evasion > 0 && this.rng.chance(evasion)) {
			return; // Missed
		}

		const baseRoll = this.rng.nextRange(attacker.baseDamageMin, attacker.baseDamageMax);
		let rawDmg = baseRoll * attackerMods.damageMult;

		// Synergy crit
		if (attacker.synergyBuffs.critChance > 0 && this.rng.chance(attacker.synergyBuffs.critChance)) {
			rawDmg *= attacker.synergyBuffs.critMult;
		}

		// Wave 4/20 Sharpshooter crit
		if (attacker.isMob && attacker.traitId === 'sharpshooter' && this.rng.chance(0.15)) {
			rawDmg *= 2;
		}

		// Unit abilities on hit
		for (let a = 0; a < attacker.abilities.length; a++) {
			const ab: LtdAbilitySpec = attacker.abilities[a];
			if (ab.id === 'crit' && this.rng.chance(ab.chance ?? 0.2)) {
				rawDmg *= ab.multiplier ?? 2.0;
			} else if (ab.id === 'crit_stunned' && target.stunTimer > 0) {
				rawDmg *= ab.multiplier ?? 2.2;
			} else if (
				ab.id === 'execute_crit' &&
				target.hp / Math.max(1, target.maxHp) < 0.4 &&
				this.rng.chance(ab.chance ?? 0.25)
			) {
				rawDmg *= ab.multiplier ?? 2.4;
			} else if (ab.id === 'bash' && this.rng.chance(ab.chance ?? 0.25)) {
				rawDmg += ab.bonusDamage ?? 30;
				const dur = target.isBoss ? Math.min(2.0, ab.duration ?? 1.0) : (ab.duration ?? 1.0);
				target.stunTimer = Math.max(target.stunTimer, dur);
			} else if (ab.id === 'max_hp_shred' && this.rng.chance(ab.chance ?? 0.2)) {
				rawDmg += Math.min(400, target.maxHp * (ab.value ?? 0.05));
			} else if (ab.id === 'poison') {
				target.poisonDps = Math.max(target.poisonDps, ab.value ?? 15);
				target.poisonTimer = Math.max(target.poisonTimer, ab.duration ?? 4);
			} else if (ab.id === 'slow_hit' || ab.id === 'frost_arrows') {
				target.slowPct = Math.max(target.slowPct, ab.value ?? 0.3);
				target.slowTimer = Math.max(target.slowTimer, ab.duration ?? 3);
			} else if (ab.id === 'armor_shred') {
				target.armorShred = Math.max(target.armorShred, ab.value ?? 8);
				target.armorShredTimer = ab.duration ?? 30;
			} else if (ab.id === 'curse' && this.rng.chance(ab.chance ?? 0.25)) {
				target.slowPct = Math.max(target.slowPct, ab.value ?? 0.2);
				target.slowTimer = Math.max(target.slowTimer, ab.duration ?? 4);
			}
		}

		// Fan of Knives (Phantom / Hellraiser multi-target pure-like wave attack)
		const fan = attacker.abilities.find((a) => a.id === 'fan_attack');
		if (fan) {
			const maxT = fan.maxTargets ?? 3;
			const bonus = fan.value ?? 50;
			const foes = this.units
				.filter((e) => e.alive && e.side !== attacker.side && e.laneId === attacker.laneId)
				.sort(
					(x, y) =>
						(x.x - attacker.x) ** 2 +
						(x.y - attacker.y) ** 2 -
						((y.x - attacker.x) ** 2 + (y.y - attacker.y) ** 2)
				)
				.slice(0, maxT);
			for (const f of foes) {
				const fMod = modsMap.get(f.instanceId)?.armorBonus ?? 0;
				this.applyDamageToTarget(attacker, f, rawDmg + bonus * 0.4, attacker.attackType, fMod);
			}
			return;
		}

		const hpLost = this.applyDamageToTarget(
			attacker,
			target,
			rawDmg,
			attacker.attackType,
			targetMods?.armorBonus ?? 0
		);

		// Lifesteal
		if (hpLost > 0 && attackerMods.lifestealPct > 0 && attacker.alive) {
			const heal = Math.min(attacker.maxHp - attacker.hp, hpLost * attackerMods.lifestealPct);
			attacker.hp += heal;
			if (attacker.side === 'west' || attacker.side === 'east') {
				this.totalHealingBySide[attacker.side] += heal;
			}
		}

		// Thorns / Front-tank reflect (melee attackers)
		const reflectPct = Math.max(targetMods?.thornsPct ?? 0, target.reflectPct);
		if (hpLost > 0 && reflectPct > 0 && attacker.role === 'melee' && attacker.alive) {
			this.applyDamageToTarget(
				target,
				attacker,
				Math.max(1, Math.round(hpLost * reflectPct)),
				'chaos',
				attackerMods.armorBonus,
				true
			);
		}

		// Splash / Cleave
		const aoeAb = attacker.abilities.find((a) => a.id === 'splash' || a.id === 'cleave');
		if (aoeAb) {
			const rad = aoeAb.radius ?? 150;
			const pct = aoeAb.value ?? 0.35;
			for (let j = 0; j < this.units.length; j++) {
				const other = this.units[j];
				if (
					!other.alive ||
					other.instanceId === target.instanceId ||
					other.side === attacker.side ||
					other.laneId !== attacker.laneId
				) {
					continue;
				}
				const dx = other.x - target.x;
				const dy = other.y - target.y;
				if (dx * dx + dy * dy <= rad * rad) {
					const oMod = modsMap.get(other.instanceId)?.armorBonus ?? 0;
					this.applyDamageToTarget(attacker, other, rawDmg * pct, attacker.attackType, oMod);
				}
			}
		}

		// Chain Lightning
		const cl = attacker.abilities.find((a) => a.id === 'chain_lightning');
		if (cl && this.rng.chance(cl.chance ?? 0.35)) {
			const targets = this.units
				.filter(
					(e) =>
						e.alive &&
						e.instanceId !== target.instanceId &&
						e.side !== attacker.side &&
						e.laneId === attacker.laneId &&
						(e.x - target.x) ** 2 + (e.y - target.y) ** 2 <= 450 * 450
				)
				.slice(0, (cl.maxTargets ?? 3) - 1);
			let boltDmg = cl.bonusDamage ?? 60;
			this.pushVisual({
				kind: 'lightning',
				fromX: attacker.x,
				fromY: attacker.y,
				toX: target.x,
				toY: target.y,
				side: attacker.side
			});
			this.applyDamageToTarget(
				attacker,
				target,
				boltDmg,
				'magic',
				targetMods?.armorBonus ?? 0,
				true
			);
			let prevTarget = target;
			for (const bTarget of targets) {
				boltDmg *= 0.85;
				this.pushVisual({
					kind: 'lightning',
					fromX: prevTarget.x,
					fromY: prevTarget.y,
					toX: bTarget.x,
					toY: bTarget.y,
					side: attacker.side
				});
				prevTarget = bTarget;
				this.applyDamageToTarget(
					attacker,
					bTarget,
					boltDmg,
					'magic',
					modsMap.get(bTarget.instanceId)?.armorBonus ?? 0,
					true
				);
			}
		}
	}

	public getResult(): LtdFightResult {
		let remHpWest = 0;
		let remHpEast = 0;
		let countWest = 0;
		let countEast = 0;

		for (const u of this.units) {
			if (!u.alive) continue;
			if (u.side === 'west') {
				remHpWest += u.hp;
				countWest++;
			} else if (u.side === 'east') {
				remHpEast += u.hp;
				countEast++;
			}
		}

		let winnerSide: MatchTeam | 'draw' = 'draw';
		if (countWest > 0 && countEast === 0) {
			winnerSide = 'west';
		} else if (countEast > 0 && countWest === 0) {
			winnerSide = 'east';
		} else if (this.damageBySide.west !== this.damageBySide.east) {
			winnerSide = this.damageBySide.west > this.damageBySide.east ? 'west' : 'east';
		} else if (remHpWest !== remHpEast) {
			winnerSide = remHpWest > remHpEast ? 'west' : 'east';
		}

		return {
			winnerSide,
			durationSec: Math.round(this.elapsedSec * 100) / 100,
			ticks: this.tick,
			damageBySide: { ...this.damageBySide },
			damageBySlot: { ...this.damageBySlot },
			remainingHpBySide: {
				west: Math.round(remHpWest),
				east: Math.round(remHpEast)
			},
			remainingCountBySide: {
				west: countWest,
				east: countEast
			},
			hpLostBySide: {
				west: Math.round(this.initialHpBySide.west + this.totalHealingBySide.west - remHpWest),
				east: Math.round(this.initialHpBySide.east + this.totalHealingBySide.east - remHpEast)
			},
			rangedInFrontCount: this.rangedInFrontCount,
			totalRangedChecked: this.totalRangedChecked,
			log: this.log,
			logHash: hashCombatLog(this.log, this.damageBySide)
		};
	}
}

/**
 * Pure deterministic fight(armyA, armyB, options) runner for arena matches and tests.
 */
export function fight(
	armyA: LtdCombatant[],
	armyB: LtdCombatant[],
	options: LtdFightOptions
): LtdFightResult {
	const session = new LtdCombatSession([...armyA, ...armyB], options);
	session.recordVisuals = false;
	const maxSteps =
		Math.ceil((options.timeLimitSec ?? LTD_EVENT_FIGHT_LIMIT_SEC) / LTD_SIM_TICK_DT) + 5;
	for (let i = 0; i < maxSteps && !session.finished; i++) {
		session.step(LTD_SIM_TICK_DT);
	}
	return session.getResult();
}
