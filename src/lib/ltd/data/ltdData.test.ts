import { describe, expect, it } from 'vitest';
import { PLAYABLE_RACES } from '$lib/engine/gameData';
import {
	LTD_BOSS_CONFIG,
	LTD_BUILDERS,
	LTD_BUILDERS_MAP,
	LTD_CUPS,
	LTD_ECONOMY,
	LTD_FIGHTERS,
	LTD_FIGHTERS_MAP,
	LTD_HEROES,
	LTD_HEROES_MAP,
	LTD_KING_SHOP_ITEMS,
	LTD_MERCENARIES,
	LTD_TITLES_CONFIG,
	LTD_WAVES,
	getPrStrongFightersByTier,
	resolveFighterStats
} from './ltdData';

const RU_CHAR_RE = /[ыэёъЫЭЁЪ]/;
const BLIZZARD_IP_RE =
	/\b(?:warcraft|blizzard|gnoll|tauren|thrall|draenei|pandaren|arthas|malfurion|illidan|nerubian|kodo|peon)\b/i;

describe('Legion TD X20 Data Integrity (Phase 1)', () => {
	it('contains exactly 53 unique builders mapped to canonical playable races', () => {
		expect(LTD_BUILDERS.length).toBe(53);
		expect(LTD_BUILDERS_MAP.size).toBe(53);

		const playableSet = new Set<string>(PLAYABLE_RACES);
		for (const builder of LTD_BUILDERS) {
			expect(playableSet.has(builder.raceTheme), `Invalid raceTheme on ${builder.id}`).toBe(true);
			expect(builder.nameUk.trim().length).toBeGreaterThan(0);
			expect(builder.nameEn.trim().length).toBeGreaterThan(0);
			expect(builder.nameUk).not.toMatch(RU_CHAR_RE);
			expect(builder.nameEn).not.toMatch(BLIZZARD_IP_RE);
			if (builder.heroId) {
				expect(LTD_HEROES_MAP.has(builder.heroId), `Missing hero ${builder.heroId}`).toBe(true);
			}
			for (const tier of [1, 2, 3, 4, 5, 6] as const) {
				const list = builder.tierFighters[tier];
				expect(list.length).toBeGreaterThanOrEqual(1);
				for (const fId of list) {
					expect(LTD_FIGHTERS_MAP.has(fId), `Missing fighter ${fId} in ${builder.id}`).toBe(true);
				}
			}
		}
	});

	it('contains 96 base fighters (92 upgradeable) with valid chains, stats, and 18 -pr strong picks', () => {
		const ids = new Set(LTD_FIGHTERS.map((f) => f.id));
		expect(ids.size).toBe(LTD_FIGHTERS.length);

		const baseFighters = LTD_FIGHTERS.filter((f) => f.upgradeFrom === null && !f.isSummon);
		expect(baseFighters.length).toBe(96);

		const upgradeableBases = baseFighters.filter((f) => f.upgradesTo.length > 0);
		expect(upgradeableBases.length).toBe(92);

		for (const f of LTD_FIGHTERS) {
			expect(f.nameUk.trim().length).toBeGreaterThan(0);
			expect(f.nameEn.trim().length).toBeGreaterThan(0);
			expect(f.nameUk).not.toMatch(RU_CHAR_RE);
			expect(f.nameUk).not.toMatch(BLIZZARD_IP_RE);
			expect(f.nameEn).not.toMatch(BLIZZARD_IP_RE);
			if (f.upgradeFrom) {
				expect(LTD_FIGHTERS_MAP.has(f.upgradeFrom), `Missing upgradeFrom ${f.upgradeFrom}`).toBe(
					true
				);
			}
			for (const nextId of f.upgradesTo) {
				const next = LTD_FIGHTERS_MAP.get(nextId);
				expect(next, `Missing upgradesTo ${nextId}`).toBeDefined();
				expect(next?.upgradeFrom).toBe(f.id);
			}
			const resolved = resolveFighterStats(f);
			expect(resolved.hp).toBeGreaterThan(0);
			expect(resolved.damageMax).toBeGreaterThanOrEqual(resolved.damageMin);
			expect(resolved.cooldown).toBeGreaterThan(0);
		}

		for (const tier of [1, 2, 3, 4, 5, 6] as const) {
			const strong = getPrStrongFightersByTier(tier);
			expect(strong.length).toBeGreaterThanOrEqual(3);
		}
	});

	it('covers all 10 altar heroes and valid fighter synergy references', () => {
		expect(LTD_HEROES.length).toBe(10);
		for (const h of LTD_HEROES) {
			expect(h.hp).toBeGreaterThan(0);
			expect(h.nameUk).not.toMatch(RU_CHAR_RE);
			expect(h.nameEn).not.toMatch(BLIZZARD_IP_RE);
			expect(h.synergyTargetIds.length).toBeGreaterThan(0);
			for (const tid of h.synergyTargetIds) {
				expect(LTD_FIGHTERS_MAP.has(tid), `Missing synergy target ${tid} on ${h.id}`).toBe(true);
			}
		}
	});

	it('covers waves 1-20 active, 21-30 continuationOnly, 31-35 legacyMarathon, and economy arrays', () => {
		expect(LTD_WAVES.length).toBe(35);
		for (let w = 1; w <= 35; w++) {
			const wave = LTD_WAVES.find((x) => x.wave === w);
			expect(wave).toBeDefined();
			expect(wave!.count).toBeGreaterThan(0);
			expect(wave!.hp).toBeGreaterThan(0);
			expect(wave!.nameUk).not.toMatch(RU_CHAR_RE);
			expect(wave!.traitNameUk).not.toMatch(RU_CHAR_RE);
			if (w <= 20) expect(Boolean(wave!.continuationOnly)).toBe(false);
			if (w >= 21) expect(wave!.continuationOnly).toBe(true);
			if (w >= 31) expect(wave!.legacyMarathon).toBe(true);
		}
		expect(LTD_ECONOMY.waveBonusNormal.length).toBe(30);
		expect(LTD_ECONOMY.waveBonusPR.length).toBe(30);
		expect(LTD_ECONOMY.mobKillGold.length).toBe(30);
		expect(LTD_MERCENARIES.length).toBeGreaterThanOrEqual(8);
	});

	it('matches Raid Boss formula 50000 * 1.35^k for all 15 levels, 6 cups, 18 king shop items, and 11 title categories', () => {
		expect(LTD_BOSS_CONFIG.levels.length).toBe(15);
		for (let k = 0; k < 15; k++) {
			const lvl = LTD_BOSS_CONFIG.levels[k];
			expect(lvl.level).toBe(k);
			expect(lvl.hp).toBe(Math.round(50000 * Math.pow(1.35, k)));
			expect(lvl.damage).toBe(Math.round(lvl.hp * 0.0016));
		}

		expect(LTD_CUPS.length).toBe(6);
		expect(LTD_KING_SHOP_ITEMS.length).toBe(18);
		const kinds = new Set(LTD_KING_SHOP_ITEMS.map((i) => i.kind));
		expect(kinds.size).toBe(6);

		expect(LTD_TITLES_CONFIG.categories.length).toBe(11);
		for (const cat of LTD_TITLES_CONFIG.categories) {
			expect(cat.namesUk.length).toBeGreaterThanOrEqual(5);
			expect(cat.namesEn.length).toBe(cat.namesUk.length);
			for (const title of cat.namesUk) {
				expect(title.trim().length).toBeGreaterThan(0);
				expect(title).not.toMatch(RU_CHAR_RE);
			}
		}
		expect(LTD_TITLES_CONFIG.leakJokes.length).toBe(3);
	});
});
