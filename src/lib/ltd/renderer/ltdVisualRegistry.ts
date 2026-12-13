import {
	getLtdArenaCenterWorldPos,
	getLtdKingWorldPos,
	getLtdLaneOrigin,
	LTD_ARENA_ORIGIN_X,
	LTD_EAST_ORIGIN_X,
	LTD_LANE_GAP_X,
	LTD_WEST_ORIGIN_X,
	LTD_WORLD_HEIGHT,
	LTD_WORLD_WIDTH,
	ltdGridCellToWorld,
	ltdWorldToGridCell
} from '../constants';
import { LTD_BUILDERS, LTD_FIGHTERS, LTD_HEROES, LTD_WAVES } from '../data/ltdData';
import type { LtdUnitRole } from '../types';
import type { SilhouetteKind } from '$lib/engine/unitVisuals';

export interface LtdThemePalette {
	primary: number;
	accent: number;
	trim: number;
	glow: number;
}

export const LTD_RACE_PALETTES: Record<string, LtdThemePalette> = {
	Нежить: { primary: 0x475569, accent: 0x22d3ee, trim: 0x94a3b8, glow: 0x06b6d4 },
	Орки: { primary: 0x991b1b, accent: 0xf97316, trim: 0xd97706, glow: 0xef4444 },
	Демони: { primary: 0x581c87, accent: 0xf43f5e, trim: 0xa855f7, glow: 0xe11d48 },
	Техніки: { primary: 0x78350f, accent: 0xfacc15, trim: 0xd6d3d1, glow: 0xeab308 },
	Північ: { primary: 0x1e3a8a, accent: 0x38bdf8, trim: 0xe0f2fe, glow: 0x7dd3fc },
	Ельфи: { primary: 0x14532d, accent: 0x4ade80, trim: 0xa3e635, glow: 0x22c55e },
	Небожителі: { primary: 0xca8a04, accent: 0xfef08a, trim: 0xf8fafc, glow: 0xfde047 },
	Тролі: { primary: 0x0f766e, accent: 0x2dd4bf, trim: 0xf59e0b, glow: 0x14b8a6 },
	Елементалі: { primary: 0x0369a1, accent: 0x67e8f9, trim: 0xfb923c, glow: 0x38bdf8 },
	Тварини: { primary: 0x713f12, accent: 0xfbbf24, trim: 0xa16207, glow: 0xd97706 },
	Наги: { primary: 0x0e7490, accent: 0x34d399, trim: 0x6ee7b7, glow: 0x10b981 },
	Альянс: { primary: 0x1d4ed8, accent: 0xfbbf24, trim: 0xe2e8f0, glow: 0x60a5fa }
};

export interface LtdVisualArchetype {
	id: string;
	palette: LtdThemePalette;
	bodyShape: 'shield' | 'blade' | 'bow' | 'staff' | 'beast' | 'mech' | 'boss';
	silhouetteKind: SilhouetteKind;
	tier: number;
	scale: number;
}

const RACE_SILHOUETTES: Record<
	string,
	{
		melee: readonly SilhouetteKind[];
		ranged: readonly SilhouetteKind[];
		support: readonly SilhouetteKind[];
	}
> = {
	Нежить: {
		melee: ['boneGolem', 'fleshGolem', 'chaosWarrior'],
		ranged: ['lich', 'necromancer'],
		support: ['necromancer', 'lich']
	},
	Орки: {
		melee: ['trollBerserker', 'kodoDestroyer', 'chaosChampion'],
		ranged: ['trollHunter', 'elderTrollHunter', 'kodoCaster'],
		support: ['warlock', 'trollWarlock']
	},
	Демони: {
		melee: ['infernal', 'bloodDemon', 'chaosWarrior'],
		ranged: ['succubus', 'supremeWarlock', 'warlock'],
		support: ['succubus', 'warlock']
	},
	Техніки: {
		melee: ['miner', 'tank', 'heavyTank'],
		ranged: ['gunner', 'heavyGunner', 'mortar', 'helicopter'],
		support: ['aircraft', 'rangefinder']
	},
	Північ: {
		melee: ['tuskarr', 'magnataur', 'wendigo'],
		ranged: ['ancientArcher', 'trapper', 'sentinel'],
		support: ['druid', 'wizard']
	},
	Ельфи: {
		melee: ['huntress', 'eliteHuntress', 'swordMaster'],
		ranged: ['elfArcher', 'ancientArcher', 'faerieDragon'],
		support: ['druid', 'sorceress']
	},
	Небожителі: {
		melee: ['armoredKnight', 'elderSwordMaster', 'titan'],
		ranged: ['royalGriffin', 'griffin', 'starThrower'],
		support: ['wizard', 'sorceress']
	},
	Тролі: {
		melee: ['trollBerserker', 'assassin', 'scout'],
		ranged: ['trollHunter', 'elderTrollHunter'],
		support: ['trollWarlock', 'druid']
	},
	Елементалі: {
		melee: ['golem', 'ironGolem', 'adamantGolem', 'crystalGolem'],
		ranged: ['magmaDragon', 'wizard', 'flamethrower'],
		support: ['crystalGolem', 'druid']
	},
	Тварини: {
		melee: ['wolf', 'furiousWolf', 'armadillo', 'ancientWendigo'],
		ranged: ['hydra', 'wyvernRider', 'hawkHunter'],
		support: ['kodo', 'turtle']
	},
	Наги: {
		melee: ['turtle', 'seaDragon', 'wingedSerpent'],
		ranged: ['siren', 'seaWitch', 'hydra'],
		support: ['siren', 'seaWitch']
	},
	Альянс: {
		melee: ['armoredKnight', 'swordMaster', 'assaultTrooper'],
		ranged: ['marksman', 'gunner', 'royalGriffin'],
		support: ['wizard', 'miner']
	}
};

function hashCode(s: string): number {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

export function resolveUnitVisualArchetype(
	id: string,
	raceTheme: string,
	role: LtdUnitRole,
	tier: number,
	isBoss = false,
	isHero = false
): LtdVisualArchetype {
	const palette = LTD_RACE_PALETTES[raceTheme] ?? LTD_RACE_PALETTES['Альянс'];
	let bodyShape: LtdVisualArchetype['bodyShape'] = 'blade';
	if (isBoss) bodyShape = 'boss';
	else if (raceTheme === 'Техніки') bodyShape = 'mech';
	else if (raceTheme === 'Тварини') bodyShape = 'beast';
	else if (role === 'ranged')
		bodyShape = raceTheme === 'Ельфи' || raceTheme === 'Північ' ? 'bow' : 'staff';
	else if (role === 'support') bodyShape = 'staff';
	else if (tier >= 3 && role === 'melee') bodyShape = 'shield';

	const poolByRace = RACE_SILHOUETTES[raceTheme] ?? RACE_SILHOUETTES['Альянс'];
	const pool = isBoss
		? (['demonPrince'] as const)
		: role === 'ranged'
			? poolByRace.ranged
			: role === 'support'
				? poolByRace.support
				: poolByRace.melee;
	const idx = hashCode(id) % pool.length;
	const silhouetteKind = pool[idx] ?? 'swordMaster';

	const scale = isBoss ? 2.1 : isHero ? 1.35 : 0.8 + tier * 0.08;
	return { id, palette, bodyShape, silhouetteKind, tier, scale };
}

export function validateAllVisualMappings(): { mappedCount: number; missing: string[] } {
	const missing: string[] = [];
	let count = 0;

	for (const f of LTD_FIGHTERS) {
		const arch = resolveUnitVisualArchetype(
			f.id,
			f.raceTheme,
			f.role,
			f.tier,
			false,
			Boolean(f.isHero)
		);
		if (!arch.palette) missing.push(f.id);
		count++;
	}
	for (const b of LTD_BUILDERS) {
		const arch = resolveUnitVisualArchetype(b.id, b.raceTheme, 'support', 2, false, false);
		if (!arch.palette) missing.push(b.id);
		count++;
	}
	for (const h of LTD_HEROES) {
		const arch = resolveUnitVisualArchetype(h.id, h.raceTheme, 'ranged', 6, false, true);
		if (!arch.palette) missing.push(h.id);
		count++;
	}
	for (const w of LTD_WAVES) {
		const arch = resolveUnitVisualArchetype(
			w.code,
			w.isBeast ? 'Тварини' : 'Демони',
			w.range > 150 ? 'ranged' : 'melee',
			Math.min(6, Math.ceil(w.wave / 4)),
			false,
			Boolean(w.isHero)
		);
		if (!arch.palette) missing.push(w.code);
		count++;
	}
	return { mappedCount: count, missing };
}

export {
	LTD_ARENA_ORIGIN_X,
	LTD_EAST_ORIGIN_X,
	LTD_LANE_GAP_X,
	LTD_WEST_ORIGIN_X,
	LTD_WORLD_HEIGHT,
	LTD_WORLD_WIDTH
};

export const getLaneOrigin = getLtdLaneOrigin;
export const getKingWorldPos = getLtdKingWorldPos;
export const getArenaCenterWorldPos = getLtdArenaCenterWorldPos;
export const gridCellToWorld = ltdGridCellToWorld;
export const worldToGridCell = ltdWorldToGridCell;
