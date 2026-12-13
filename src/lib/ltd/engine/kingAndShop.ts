import type { MatchTeam } from '$lib/engine/types';
import {
	LTD_KING_ATTACK_COOLDOWN,
	LTD_KING_BACKPACK_SLOTS,
	LTD_KING_BASE_ARMOR,
	LTD_KING_BASE_DAMAGE,
	LTD_KING_BASE_HP
} from '../constants';
import { LTD_ECONOMY, LTD_KING_SHOP_ITEMS } from '../data/ltdData';
import type { LtdKingShopItemDef, LtdKingState, LtdPlayerState } from '../types';

export function createInitialKingState(team: MatchTeam, totalPlayers: number): LtdKingState {
	const healsRemaining = totalPlayers <= 1 ? 4 : totalPlayers === 2 ? 6 : 5;
	return {
		team,
		hp: LTD_KING_BASE_HP,
		maxHp: LTD_KING_BASE_HP,
		baseDamage: LTD_KING_BASE_DAMAGE,
		armor: LTD_KING_BASE_ARMOR,
		attackCooldown: LTD_KING_ATTACK_COOLDOWN,
		cooldownTimer: 0,
		mana: 300,
		maxMana: 600,
		healsRemaining,
		hpUpgradeLevels: 0,
		attackUpgradeLevels: 0,
		regenUpgradeLevels: 0,
		darkPresenceBought: false,
		darkForcesActiveTimer: 0,
		shopTiers: {
			blade: 0,
			shield: 0,
			heart: 0,
			gloves: 0,
			mask: 0,
			chalice: 0
		},
		backpack: [],
		killGoldPool: 0
	};
}

export function getNextKingShopItem(
	king: LtdKingState,
	kind: LtdKingShopItemDef['kind']
): LtdKingShopItemDef | null {
	const curTier = king.shopTiers[kind];
	if (curTier >= 3) return null;
	const nextTier = (curTier + 1) as 1 | 2 | 3;
	return LTD_KING_SHOP_ITEMS.find((i) => i.kind === kind && i.tier === nextTier) ?? null;
}

export interface KingShopPurchaseResult {
	ok: boolean;
	reason?:
		| 'wrong_team'
		| 'invalid_item'
		| 'max_tier'
		| 'skip_or_repeat'
		| 'insufficient_gold'
		| 'backpack_full';
	goldRefunded?: number;
}

export function buyKingShopItem(
	player: LtdPlayerState,
	king: LtdKingState,
	itemId: string
): KingShopPurchaseResult {
	if (player.team !== king.team) {
		return { ok: false, reason: 'wrong_team' };
	}
	const item = LTD_KING_SHOP_ITEMS.find((i) => i.id === itemId);
	if (!item) {
		return { ok: false, reason: 'invalid_item' };
	}

	const currentTier = king.shopTiers[item.kind];
	if (currentTier >= 3 && item.tier <= currentTier) {
		return { ok: false, reason: 'max_tier' };
	}
	if (item.tier !== currentTier + 1) {
		return { ok: false, reason: 'skip_or_repeat' };
	}
	if (player.gold < item.goldCost) {
		return { ok: false, reason: 'insufficient_gold' };
	}

	// Deduct gold first, then check backpack capacity when inserting first-tier item
	player.gold -= item.goldCost;
	const existingSlotIdx = king.backpack.findIndex((id) => id.startsWith(`${item.kind}_`));
	if (existingSlotIdx === -1 && king.backpack.length >= LTD_KING_BACKPACK_SLOTS) {
		// Full backpack refunds full gold
		player.gold += item.goldCost;
		return { ok: false, reason: 'backpack_full', goldRefunded: item.goldCost };
	}

	if (existingSlotIdx >= 0) {
		king.backpack[existingSlotIdx] = item.id;
	} else {
		king.backpack.push(item.id);
	}

	king.shopTiers[item.kind] = item.tier;
	if (item.hpBonus) {
		const prevItem =
			currentTier > 0
				? LTD_KING_SHOP_ITEMS.find((i) => i.kind === item.kind && i.tier === currentTier)
				: undefined;
		const delta = item.hpBonus - (prevItem?.hpBonus ?? 0);
		king.maxHp += delta;
		king.hp += delta;
	}

	return { ok: true };
}

export function getKingBonusStats(king: LtdKingState): {
	damageBonus: number;
	armorBonus: number;
	attackSpeedPct: number;
	lifestealPct: number;
	hpRegenPerSec: number;
} {
	const findActive = (kind: LtdKingShopItemDef['kind']) => {
		const tier = king.shopTiers[kind];
		return tier > 0
			? LTD_KING_SHOP_ITEMS.find((i) => i.kind === kind && i.tier === tier)
			: undefined;
	};
	const blade = findActive('blade');
	const shield = findActive('shield');
	const gloves = findActive('gloves');
	const mask = findActive('mask');
	const chalice = findActive('chalice');

	// Dark Forces overrides lifesteal to exact 60% (does not stack with mask)
	const lifestealPct = king.darkForcesActiveTimer > 0 ? 0.6 : (mask?.lifestealPct ?? 0);

	return {
		damageBonus: (blade?.damageBonus ?? 0) + king.attackUpgradeLevels * 25,
		armorBonus: shield?.armorBonus ?? 0,
		attackSpeedPct: gloves?.attackSpeedPct ?? 0,
		lifestealPct,
		hpRegenPerSec: (chalice?.hpRegenPerSec ?? 0) + king.regenUpgradeLevels * 8
	};
}

export function buyKingLumberUpgrade(
	player: LtdPlayerState,
	king: LtdKingState,
	kind: 'hp5' | 'hp1' | 'darkPresence' | 'ability1'
): { ok: boolean; reason?: string } {
	if (player.team !== king.team) return { ok: false, reason: 'wrong_team' };
	const cfg = LTD_ECONOMY.kingUpgrades;
	const maxLevels = 30;

	if (kind === 'darkPresence') {
		if (king.darkPresenceBought) return { ok: false, reason: 'already_bought' };
		if (player.lumber < cfg.darkPresence.lumberCost) {
			return { ok: false, reason: 'insufficient_lumber' };
		}
		player.lumber -= cfg.darkPresence.lumberCost;
		king.darkPresenceBought = true;
		king.hpUpgradeLevels += cfg.darkPresence.levels;
		const hpAdd = cfg.darkPresence.levels * cfg.hp5.hpPerLevel;
		king.maxHp += hpAdd;
		king.hp += hpAdd;
		player.income += cfg.darkPresence.incomeBonus;
		return { ok: true };
	}

	if (kind === 'ability1') {
		if (player.lumber < cfg.ability1.lumberCost) {
			return { ok: false, reason: 'insufficient_lumber' };
		}
		player.lumber -= cfg.ability1.lumberCost;
		king.attackUpgradeLevels += 1;
		king.regenUpgradeLevels += 1;
		player.income += cfg.ability1.incomeBonus;
		return { ok: true };
	}

	const spec = kind === 'hp5' ? cfg.hp5 : cfg.hp1;
	if (king.hpUpgradeLevels + spec.levels > maxLevels) {
		return { ok: false, reason: 'limit_reached' };
	}
	if (player.lumber < spec.lumberCost) {
		return { ok: false, reason: 'insufficient_lumber' };
	}
	player.lumber -= spec.lumberCost;
	king.hpUpgradeLevels += spec.levels;
	const hpGain = spec.levels * spec.hpPerLevel;
	king.maxHp += hpGain;
	king.hp += hpGain;
	player.income += spec.incomeBonus;
	return { ok: true };
}

export function getWave10SupportBonus(
	westCount: number,
	eastCount: number
): { team: MatchTeam | null; lions: number; turtles: number } {
	if (westCount === eastCount) {
		if (westCount === 1) {
			return { team: null, lions: 0, turtles: 0 };
		}
		return { team: null, lions: 0, turtles: 0 };
	}
	const weaker: MatchTeam = westCount < eastCount ? 'west' : 'east';
	const missing = Math.abs(westCount - eastCount);
	const lions = missing * 2;
	const turtles = Math.min(5, missing * 4);
	return { team: weaker, lions, turtles };
}
