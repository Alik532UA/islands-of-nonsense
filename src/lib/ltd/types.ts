import type { ArmorType, AttackType, MatchTeam, PlayerColorDef } from '$lib/engine/types';

export type LtdPickMode = 'ap' | 'sd' | 'ar' | 'hp' | 'ph' | 'pr';

export interface LtdModifiers {
	cc: boolean; // Champion Call
	hg: boolean; // King bounty pool (Holy Grail / High Gold)
	gg: boolean; // Good Game ally leak gold
	ch: boolean; // No Cross
	sm: boolean; // No Stuck
	mm: boolean; // Mist (fog of war)
	nm: boolean; // No Middle
	cb: boolean; // Change Builder
	ac: boolean; // All Champions (after wave 5)
	nc: boolean; // No Champions
	ns: boolean; // No Stockpile (lumber ceiling)
	eq: boolean; // 10x mobs
	allAllies?: boolean; // Free-for-all ally mode (for ally tournaments & finals)
	allowContinuation?: boolean; // Waves 21-30 continuation option
}

export type LtdPhase =
	| 'PREP_INITIAL'
	| 'WAVE_ACTIVE'
	| 'WAVE_SUMMARY'
	| 'EVENT_PREP'
	| 'EVENT_FIGHT'
	| 'EVENT_SUMMARY'
	| 'BOSS_PREP'
	| 'BOSS_FIGHT'
	| 'FINAL_PREP'
	| 'FINAL_FIGHT'
	| 'MATCH_OVER';

export type LtdUnitRole = 'melee' | 'ranged' | 'support';

export type LtdAbilityId =
	| 'bash'
	| 'crit'
	| 'crit_stunned'
	| 'splash'
	| 'cleave'
	| 'chain_lightning'
	| 'poison'
	| 'slow_hit'
	| 'armor_shred'
	| 'frost_arrows'
	| 'heal_cast'
	| 'heal_wave'
	| 'water_shield'
	| 'monsoon'
	| 'starfall'
	| 'blizzard'
	| 'spirit_flame'
	| 'mana_shield'
	| 'evasion'
	| 'berserk'
	| 'lifesteal'
	| 'thorns'
	| 'reincarnate'
	| 'summon_wolf'
	| 'summon_spirits'
	| 'summon_illusion'
	| 'spawn_driver'
	| 'execute_crit'
	| 'curse'
	| 'fan_attack'
	| 'regen'
	| 'max_hp_shred';

export type LtdAuraId =
	| 'aura_dmg_pct'
	| 'aura_ranged_dmg_pct'
	| 'aura_armor'
	| 'aura_as_pct'
	| 'aura_ms_pct'
	| 'aura_regen'
	| 'aura_mana_regen'
	| 'aura_lifesteal'
	| 'aura_thorns'
	| 'aura_enemy_dmg_pct'
	| 'aura_enemy_armor'
	| 'aura_enemy_slow_pct'
	| 'aura_water_boost'
	| 'aura_paladin_infantry';

export interface LtdAbilitySpec {
	id: LtdAbilityId;
	chance?: number;
	multiplier?: number;
	bonusDamage?: number;
	duration?: number;
	radius?: number;
	cooldown?: number;
	value?: number;
	maxTargets?: number;
	summonId?: string;
	summonCount?: number;
}

export interface LtdAuraSpec {
	id: LtdAuraId;
	radius: number;
	value: number;
	secondaryValue?: number;
	targetSelfTeam: boolean;
	meleeOnly?: boolean;
	rangedOnly?: boolean;
}

export interface LtdFighterDef {
	id: string;
	legacyCode?: string;
	tier: 1 | 2 | 3 | 4 | 5 | 6;
	nameUk: string;
	nameEn: string;
	cost: number;
	upgradeFrom: string | null;
	upgradeCost: number;
	upgradesTo: string[];
	food: number;
	role: LtdUnitRole;
	raceTheme: string;
	isPrStrong?: boolean;
	isHero?: boolean;
	isSummon?: boolean;
	hp?: number;
	mana?: number;
	armor?: number;
	armorType?: ArmorType;
	damageMin?: number;
	damageMax?: number;
	attackType?: AttackType;
	cooldown?: number;
	range?: number;
	speed?: number;
	abilities: LtdAbilitySpec[];
	auras: LtdAuraSpec[];
	synergyGroup?: string;
}

export interface LtdFighterStatsConfig {
	formula: {
		hpPerGold: number;
		dpsPerGold: number;
		meleeRange: number;
		rangedRange: number;
		defaultSpeed: number;
		defaultCooldownMelee: number;
		defaultCooldownRanged: number;
		roleHpMult: Record<LtdUnitRole, number>;
		roleDpsMult: Record<LtdUnitRole, number>;
	};
	overrides: Record<
		string,
		{
			hp?: number;
			damageMin?: number;
			damageMax?: number;
			cooldown?: number;
			range?: number;
			armor?: number;
			speed?: number;
			armorType?: ArmorType;
			attackType?: AttackType;
		}
	>;
}

export interface LtdBuilderDef {
	id: string;
	nameUk: string;
	nameEn: string;
	raceTheme: string;
	isProphet?: boolean;
	isHybrid?: boolean;
	tierFighters: {
		1: string[];
		2: string[];
		3: string[];
		4: string[];
		5: string[];
		6: string[];
	};
	heroId?: string;
}

export interface LtdHeroDef {
	id: string;
	legacyCode: string;
	nameUk: string;
	nameEn: string;
	raceTheme: string;
	costGold: number;
	costLumber: number;
	food: number;
	hp: number;
	mana: number;
	armor: number;
	armorType: ArmorType;
	damageMin: number;
	damageMax: number;
	attackType: AttackType;
	cooldown: number;
	range: number;
	speed: number;
	abilities: LtdAbilitySpec[];
	auras: LtdAuraSpec[];
	synergyTargetIds: string[];
	synergyDescriptionUk: string;
	synergyDescriptionEn: string;
	synergyEffects: {
		damagePct?: number;
		hpPct?: number;
		armorBonus?: number;
		attackSpeedPct?: number;
		critChance?: number;
		critMult?: number;
		evasionPct?: number;
		reincarnateOnce?: boolean;
	};
}

export type LtdWaveTraitId =
	| 'none'
	| 'haste'
	| 'swift_attack'
	| 'juggernaut'
	| 'sharpshooter'
	| 'vampiric'
	| 'regeneration'
	| 'defender_aura'
	| 'front_tanks'
	| 'sprint'
	| 'healers'
	| 'fury'
	| 'armored'
	| 'shield'
	| 'evasion'
	| 'swarm';

export interface LtdWaveDef {
	wave: number;
	code: string;
	nameUk: string;
	nameEn: string;
	count: number;
	hp: number;
	damage: number;
	cooldown: number;
	armor: number;
	armorType: ArmorType;
	attackType: AttackType;
	range: number;
	speed: number;
	isHero?: boolean;
	isBeast?: boolean;
	traitId: LtdWaveTraitId;
	traitNameUk: string;
	traitNameEn: string;
	traitCarrierStep: number;
	traitValue: number;
	hpBalanceMult: number;
	dmgBalanceMult: number;
	continuationOnly?: boolean;
	legacyMarathon?: boolean;
}

export interface LtdMercenaryDef {
	id: string;
	nameUk: string;
	nameEn: string;
	lumberCost: number;
	incomeBonus: number;
	lumberCounterBonus?: number;
	hp: number;
	armor: number;
	armorType: ArmorType;
	damageMin: number;
	damageMax: number;
	attackType: AttackType;
	cooldown: number;
	range: number;
	speed: number;
	role: LtdUnitRole;
	bountyGold: number;
	isChampion?: boolean;
	abilities: LtdAbilitySpec[];
	auras: LtdAuraSpec[];
}

export interface LtdCupDef {
	cupNumber: 1 | 2 | 3 | 4 | 5 | 6;
	nameUk: string;
	nameEn: string;
	attackSpeedBonus: number;
	damagePctBonus: number;
	armorBonus: number;
	regenPctPerSec: number;
	lifestealPct: number;
}

export type LtdKingShopKind = 'blade' | 'shield' | 'heart' | 'gloves' | 'mask' | 'chalice';

export interface LtdKingShopItemDef {
	id: string;
	kind: LtdKingShopKind;
	tier: 1 | 2 | 3;
	goldCost: 300 | 600 | 1200;
	nameUk: string;
	nameEn: string;
	damageBonus?: number;
	armorBonus?: number;
	hpBonus?: number;
	attackSpeedPct?: number;
	lifestealPct?: number;
	hpRegenPerSec?: number;
}

export interface LtdBossLevelDef {
	level: number;
	hp: number;
	damage: number;
}

export interface LtdTitleCategoryDef {
	category: number;
	key: string;
	namesUk: string[];
	namesEn: string[];
}

export interface LtdPlacedFighter {
	instanceId: string;
	defId: string;
	ownerSlot: number;
	gridX: number;
	gridY: number;
	temperLevel: number;
	totalGoldInvested: number;
	totalLumberInvested?: number;
	isUnderConstruction?: boolean;
	buildProgress?: number;
	maxBuildProgress?: number;
}

export interface LtdCombatant {
	instanceId: string;
	defId: string;
	nameUk: string;
	nameEn: string;
	ownerSlot: number;
	side: MatchTeam | 'neutral';
	laneId: number;
	x: number;
	y: number;
	prevX?: number;
	prevY?: number;
	facing?: 1 | -1;
	isMoving?: boolean;
	attackAnimTimer?: number;
	hp: number;
	maxHp: number;
	shieldHp: number;
	baseArmor: number;
	armorType: ArmorType;
	baseDamageMin: number;
	baseDamageMax: number;
	attackType: AttackType;
	baseCooldown: number;
	cooldownTimer: number;
	range: number;
	baseSpeed: number;
	role: LtdUnitRole;
	abilities: LtdAbilitySpec[];
	auras: LtdAuraSpec[];
	mana: number;
	maxMana: number;
	isHero: boolean;
	isSummon: boolean;
	isBoss: boolean;
	isMob: boolean;
	isBeast: boolean;
	bountyGold: number;
	rangeDelayRemaining: number;
	sprintRemaining: number;
	hasReincarnated: boolean;
	evasionPct: number;
	thornsPct: number;
	lifestealPct: number;
	regenPerSec: number;
	stunTimer: number;
	poisonTimer: number;
	poisonDps: number;
	slowTimer: number;
	slowPct: number;
	armorShred: number;
	armorShredTimer: number;
	spiritFlameTimer: number;
	waterShieldTimer: number;
	reflectPct: number;
	isTraitCarrier: boolean;
	traitId: LtdWaveTraitId;
	synergyBuffs: {
		damagePct: number;
		attackSpeedPct: number;
		critChance: number;
		critMult: number;
		reincarnateOnce: boolean;
	};
	damageDealt: number;
	kills: number;
	alive: boolean;
}

export interface LtdKingState {
	team: MatchTeam;
	hp: number;
	maxHp: number;
	baseDamage: number;
	armor: number;
	attackCooldown: number;
	cooldownTimer: number;
	mana: number;
	maxMana: number;
	healsRemaining: number;
	hpUpgradeLevels: number;
	attackUpgradeLevels: number;
	regenUpgradeLevels: number;
	darkPresenceBought: boolean;
	darkForcesActiveTimer: number;
	shopTiers: Record<LtdKingShopKind, 0 | 1 | 2 | 3>;
	backpack: string[];
	killGoldPool: number;
}

export interface LtdAltarState {
	nextBoostPct: 0 | 10 | 20 | 30 | 40 | 50;
	autoEnabled: boolean;
	usedInMatch: boolean;
}

export interface LtdPlayerState {
	id: string;
	slot: number; // 1..8
	team: MatchTeam;
	laneId: number; // 1..8
	name: string;
	isBot: boolean;
	botDifficulty: number;
	color: PlayerColorDef;
	builderId: string;
	gold: number;
	lumber: number;
	foodUsed: number;
	foodMax: number;
	farmsCount: number;
	lumberWorkersCount: number;
	lumberCapBonus: number;
	income: number;
	temperLevel: number;
	armyValue: number;
	fighters: LtdPlacedFighter[];
	prPool: string[];
	altar: LtdAltarState;
	mercQueue: string[];
	builderPos: { x: number; y: number };
	prevBuilderPos: { x: number; y: number };
	builderFacing: 1 | -1;
	builderState: 'idle' | 'moving' | 'building';
	builderTargetFighterId: string | null;
	builderQueue: string[];
	leakedThisWave: number;
	totalLeaked: number;
	waveClearTime: number | null;
	eventWins: number;
	eventDamage: number;
	championGoldEarned: number;
	assignedTitles: string[];
	eliminated: boolean;
	disconnected: boolean;
}

export interface LtdEventMatchup {
	index: number;
	westSlots: number[];
	eastSlots: number[];
	winnerSide: MatchTeam | null;
	damageBySlot: Record<number, number>;
}

export interface LtdEventState {
	kind: 'tournament1x1' | 'pair2v2' | 'raidBoss' | 'finalTeam' | 'finalAllies' | 'finalSolo';
	afterWave: number;
	matchups: LtdEventMatchup[];
	currentMatchupIndex: number;
	prepTimer: number;
	fightTimer: number;
	pauseTimer: number;
	watchdogTimer: number;
	topSideOwner: MatchTeam;
	bossLevel: number;
	bossEnraged: boolean;
	bossAoeTimer: number;
	bossAoeTargetPos: { x: number; y: number } | null;
}

export interface LtdCombatVisualEvent {
	id: number;
	kind: 'projectile' | 'slash' | 'lightning' | 'death' | 'heal';
	fromX: number;
	fromY: number;
	toX: number;
	toY: number;
	attackType?: AttackType;
	side?: MatchTeam | 'neutral';
	bountyGold?: number;
}

export interface LtdCombatLogEntry {
	tick: number;
	timeSec: number;
	type: 'HIT' | 'DEATH' | 'ABILITY' | 'SUMMON' | 'HEAL';
	sourceId: string;
	targetId: string;
	value: number;
	ownerSlot?: number;
}

export interface LtdChatMessage {
	id: string;
	timeSec: number;
	textUk: string;
	textEn: string;
	kind: 'system' | 'wave' | 'event' | 'joke' | 'cup' | 'title' | 'economy';
}

export interface LtdSimulationConfig {
	seed?: number;
	pickMode: LtdPickMode;
	modifiers: Partial<LtdModifiers>;
	slots: Array<{
		slot: number;
		team: MatchTeam;
		name: string;
		isBot: boolean;
		botDifficulty?: number;
		builderId?: string;
		colorId?: number;
	}>;
	isRunning?: boolean;
}
