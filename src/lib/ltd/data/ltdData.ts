import rawBuilders from './builders.json';
import rawFighters from './fighters.json';
import rawFighterStatsConfig from './fighters_stats.config.json';
import rawHeroes from './heroes.json';
import rawWaves from './waves.json';
import rawEconomy from './economy.config.json';
import rawMercenaries from './mercenaries.config.json';
import rawCups from './cups.json';
import rawKingShop from './kingShop.json';
import rawBoss from './boss.json';
import rawTitles from './titles.json';

import type {
	LtdBossLevelDef,
	LtdBuilderDef,
	LtdCupDef,
	LtdFighterDef,
	LtdFighterStatsConfig,
	LtdHeroDef,
	LtdKingShopItemDef,
	LtdMercenaryDef,
	LtdTitleCategoryDef,
	LtdWaveDef
} from '../types';

export interface LtdResolvedFighterStats {
	hp: number;
	damageMin: number;
	damageMax: number;
	cooldown: number;
	range: number;
	armor: number;
	speed: number;
}

export interface LtdEconomyConfig {
	startGold: number;
	startLumber: number;
	startFoodLimit: number;
	foodCeiling: number;
	farm: { goldCost: number; lumberCost: number; foodBonus: number };
	lumberWorker: {
		goldCost: number;
		lumberPerWave: number;
		stockpileCapPerWorker: number;
		minStockpileCap: number;
	};
	sellRefundStandard: number;
	sellRefundStructureFighter: number;
	sellRefundSpecialStructure: number;
	waveBonusNormal: number[];
	waveBonusPR: number[];
	mobKillGold: number[];
	kingUpgrades: {
		hp5: { lumberCost: number; levels: number; incomeBonus: number; hpPerLevel: number };
		hp1: { lumberCost: number; levels: number; incomeBonus: number; hpPerLevel: number };
		darkPresence: { lumberCost: number; levels: number; incomeBonus: number; manaCost: number };
		ability1: { lumberCost: number; levels: number; incomeBonus: number };
		maxUpgradesRemainingGate: number;
	};
	rewardChoices: {
		waves: number[];
		goldByWave: Record<string, number>;
		lumberByWave: Record<string, number>;
		gambleChance: number;
		gambleMultiplier: number;
	};
	temper: {
		unlockWave: number;
		goldCostBase: number;
		hpBonusPctPerLevel: number;
		armorBonusPerLevel: number;
		maxLevel: number;
	};
}

export interface LtdBossConfig {
	baseHp: number;
	hpScale: number;
	damageRatio: number;
	valueToTargetHpMult: number;
	attackCooldown: number;
	aoeRadius: number;
	aoeMaxHpPct: number;
	aoePauseByPhaseSec: { above66: number; mid: number; below33: number };
	enrageThresholdPct: number;
	enrageAttackSpeedBonus: number;
	timeLimitSec: number;
	levels: LtdBossLevelDef[];
}

export interface LtdTitlesConfig {
	categories: LtdTitleCategoryDef[];
	leakJokes: Array<{ uk: string; en: string }>;
}

export const LTD_BUILDERS: readonly LtdBuilderDef[] = rawBuilders as LtdBuilderDef[];
export const LTD_FIGHTERS: readonly LtdFighterDef[] = rawFighters as LtdFighterDef[];
export const LTD_FIGHTER_STATS_CONFIG: LtdFighterStatsConfig =
	rawFighterStatsConfig as LtdFighterStatsConfig;
export const LTD_HEROES: readonly LtdHeroDef[] = rawHeroes as LtdHeroDef[];
export const LTD_WAVES: readonly LtdWaveDef[] = rawWaves as LtdWaveDef[];
export const LTD_ECONOMY: LtdEconomyConfig = rawEconomy as LtdEconomyConfig;
export const LTD_MERCENARIES: readonly LtdMercenaryDef[] = rawMercenaries as LtdMercenaryDef[];
export const LTD_CUPS: readonly LtdCupDef[] = rawCups as LtdCupDef[];
export const LTD_KING_SHOP_ITEMS: readonly LtdKingShopItemDef[] =
	rawKingShop as LtdKingShopItemDef[];
export const LTD_BOSS_CONFIG: LtdBossConfig = rawBoss as LtdBossConfig;
export const LTD_TITLES_CONFIG: LtdTitlesConfig = rawTitles as LtdTitlesConfig;

export const LTD_BUILDERS_MAP = new Map<string, LtdBuilderDef>(LTD_BUILDERS.map((b) => [b.id, b]));
export const LTD_FIGHTERS_MAP = new Map<string, LtdFighterDef>(LTD_FIGHTERS.map((f) => [f.id, f]));
export const LTD_HEROES_MAP = new Map<string, LtdHeroDef>(LTD_HEROES.map((h) => [h.id, h]));
export const LTD_WAVES_MAP = new Map<number, LtdWaveDef>(LTD_WAVES.map((w) => [w.wave, w]));
export const LTD_MERCENARIES_MAP = new Map<string, LtdMercenaryDef>(
	LTD_MERCENARIES.map((m) => [m.id, m])
);
export const LTD_CUPS_MAP = new Map<number, LtdCupDef>(LTD_CUPS.map((c) => [c.cupNumber, c]));

/**
 * Resolves effective combat stats for a fighter from explicit overrides or
 * deterministic cost-based formulas in fighters_stats.config.json.
 */
export function resolveFighterStats(fighter: LtdFighterDef): LtdResolvedFighterStats {
	const cfg = LTD_FIGHTER_STATS_CONFIG.formula;
	const ov = LTD_FIGHTER_STATS_CONFIG.overrides[fighter.id];

	const hpMult = cfg.roleHpMult[fighter.role] ?? 1;
	const dpsMult = cfg.roleDpsMult[fighter.role] ?? 1;
	const cooldown =
		ov?.cooldown ??
		fighter.cooldown ??
		(fighter.role === 'ranged' ? cfg.defaultCooldownRanged : cfg.defaultCooldownMelee);

	const hp = Math.max(
		30,
		Math.round(ov?.hp ?? fighter.hp ?? fighter.cost * cfg.hpPerGold * hpMult)
	);
	const targetDps = Math.max(2, fighter.cost * cfg.dpsPerGold * dpsMult);
	const avgDmg = targetDps * cooldown;
	const damageMin = Math.max(1, Math.round(ov?.damageMin ?? fighter.damageMin ?? avgDmg * 0.9));
	const damageMax = Math.max(
		damageMin,
		Math.round(ov?.damageMax ?? fighter.damageMax ?? avgDmg * 1.1)
	);
	const range =
		ov?.range ?? fighter.range ?? (fighter.role === 'ranged' ? cfg.rangedRange : cfg.meleeRange);
	const armor =
		ov?.armor ??
		fighter.armor ??
		Math.min(14, Math.max(0, Math.floor(fighter.tier * 1.2 + (fighter.role === 'melee' ? 1 : 0))));
	const speed = ov?.speed ?? fighter.speed ?? cfg.defaultSpeed;

	return { hp, damageMin, damageMax, cooldown, range, armor, speed };
}

export function getPrStrongFightersByTier(tier: 1 | 2 | 3 | 4 | 5 | 6): LtdFighterDef[] {
	return LTD_FIGHTERS.filter(
		(f) => f.tier === tier && f.upgradeFrom === null && !f.isSummon && Boolean(f.isPrStrong)
	);
}

export function getBaseFightersByTier(tier: 1 | 2 | 3 | 4 | 5 | 6): LtdFighterDef[] {
	return LTD_FIGHTERS.filter((f) => f.tier === tier && f.upgradeFrom === null && !f.isSummon);
}
