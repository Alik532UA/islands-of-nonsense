import type { Graphics } from 'pixi.js';
import unitsJson from '../data/units.json';
import type { Unit } from '../engine/types';
import { getUnitVisualProfile, type SilhouetteKind } from '../engine/unitVisuals';
import { getUnitSilhouetteShapes, type ShapeSpec } from '../components/ui/UnitSilhouette.svelte';
import { rc, rr, ci, el, pg, ln } from './gfx';

function silhouetteColor(value: string | undefined, accentHex: number): number | undefined {
	if (!value || value === 'none') return undefined;
	return parseInt(
		(value === '@' ? `#${accentHex.toString(16).padStart(6, '0')}` : value).slice(1),
		16
	);
}

function drawSilhouettePath(
	g: Graphics,
	path: string,
	x: number,
	y: number,
	scale: number,
	direction: number
): void {
	const pointX = (value: number) => x + direction * scale * (value - 20);
	const pointY = (value: number) => y + scale * (value - 31);
	let currentX = 0;
	let currentY = 0;
	let startX = 0;
	let startY = 0;

	g.beginPath();
	for (const match of path.matchAll(/([MLHVQCAZ])([^MLHVQCAZ]*)/g)) {
		const command = match[1];
		const values = (match[2].match(/-?\d*\.?\d+/g) ?? []).map(Number);
		if (command === 'Z') {
			g.lineTo(pointX(startX), pointY(startY));
			currentX = startX;
			currentY = startY;
			continue;
		}

		const step =
			command === 'C'
				? 6
				: command === 'A'
					? 7
					: command === 'Q'
						? 4
						: command === 'M' || command === 'L'
							? 2
							: 1;
		for (let index = 0; index < values.length; index += step) {
			if (command === 'M' || command === 'L') {
				currentX = values[index];
				currentY = values[index + 1];
				if (command === 'M' && index === 0) {
					g.moveTo(pointX(currentX), pointY(currentY));
					startX = currentX;
					startY = currentY;
				} else {
					g.lineTo(pointX(currentX), pointY(currentY));
				}
			} else if (command === 'H') {
				currentX = values[index];
				g.lineTo(pointX(currentX), pointY(currentY));
			} else if (command === 'V') {
				currentY = values[index];
				g.lineTo(pointX(currentX), pointY(currentY));
			} else if (command === 'Q') {
				const endX = pointX(values[index + 2]);
				const endY = pointY(values[index + 3]);
				if (typeof g.quadraticCurveTo === 'function') {
					g.quadraticCurveTo(pointX(values[index]), pointY(values[index + 1]), endX, endY);
				} else {
					g.lineTo(endX, endY);
				}
				currentX = values[index + 2];
				currentY = values[index + 3];
			} else if (command === 'C') {
				const endX = pointX(values[index + 4]);
				const endY = pointY(values[index + 5]);
				if (typeof g.bezierCurveTo === 'function') {
					g.bezierCurveTo(
						pointX(values[index]),
						pointY(values[index + 1]),
						pointX(values[index + 2]),
						pointY(values[index + 3]),
						endX,
						endY
					);
				} else {
					g.lineTo(endX, endY);
				}
				currentX = values[index + 4];
				currentY = values[index + 5];
			} else if (command === 'A') {
				const sweepFlag = direction < 0 ? 1 - values[index + 4] : values[index + 4];
				const endX = pointX(values[index + 5]);
				const endY = pointY(values[index + 6]);
				if (typeof g.arcToSvg === 'function') {
					g.arcToSvg(
						Math.abs(values[index]) * scale,
						Math.abs(values[index + 1]) * scale,
						values[index + 2] * direction,
						values[index + 3],
						sweepFlag,
						endX,
						endY
					);
				} else {
					g.lineTo(endX, endY);
				}
				currentX = values[index + 5];
				currentY = values[index + 6];
			}
		}
	}
}

export function drawUnitSilhouette(
	g: Graphics,
	kind: SilhouetteKind,
	accentHex: number,
	x: number,
	y: number,
	scale: number,
	direction: number
): void {
	const pointX = (value: number) => x + direction * scale * (value - 20);
	const pointY = (value: number) => y + scale * (value - 31);
	const stroke = (
		shape: ShapeSpec,
		colorIndex: number,
		widthIndex: number,
		opacityIndex?: number
	) => {
		const color = silhouetteColor(shape[colorIndex] as string | undefined, accentHex);
		const width = Number(shape[widthIndex] ?? 0);
		if (color !== undefined && width > 0) {
			g.stroke({
				color,
				width: width * scale,
				alpha: opacityIndex === undefined ? 1 : Number(shape[opacityIndex] ?? 1)
			});
		}
	};
	const fill = (shape: ShapeSpec, colorIndex: number, opacityIndex: number) => {
		const color = silhouetteColor(shape[colorIndex] as string | undefined, accentHex);
		if (color !== undefined) {
			g.fill({ color, alpha: Number(shape[opacityIndex] ?? 1) });
		}
	};

	ci(g, x, y + scale * 3.5, scale * 11, 0x000000, undefined, 0.45);
	for (const shape of getUnitSilhouetteShapes(kind)) {
		if (shape[0] === 'p') {
			drawSilhouettePath(g, shape[1], x, y, scale, direction);
			fill(shape, 2, 5);
			stroke(shape, 3, 4, 5);
		} else if (shape[0] === 'c') {
			g.circle(pointX(shape[1]), pointY(shape[2]), shape[3] * scale);
			fill(shape, 4, 7);
			stroke(shape, 5, 6, 7);
		} else if (shape[0] === 'e') {
			g.ellipse(pointX(shape[1]), pointY(shape[2]), shape[3] * scale, shape[4] * scale);
			fill(shape, 5, 8);
			stroke(shape, 6, 7, 8);
		} else {
			const width = shape[3] * scale;
			const height = shape[4] * scale;
			const left = direction > 0 ? pointX(shape[1]) : pointX(shape[1] + shape[3]);
			g.roundRect(left, pointY(shape[2]), width, height, shape[5] * scale);
			fill(shape, 6, 9);
			stroke(shape, 7, 8, 9);
		}
	}
}

export type UnitArchetype =
	'flyer' | 'siege' | 'caster' | 'ranger' | 'colossus' | 'beast' | 'warrior';

export type HeadgearKind =
	| 'knight'
	| 'horned'
	| 'hood'
	| 'crown'
	| 'halo'
	| 'skull'
	| 'visor'
	| 'crest'
	| 'goggles'
	| 'antlers'
	| 'bandana'
	| 'none';

export type BackgearKind =
	'cloak' | 'banner' | 'quiver' | 'spikes' | 'pack' | 'halo_ring' | 'wings_mini' | 'none';

export type ShieldKind = 'kite' | 'round' | 'tower' | 'buckler' | 'energy' | 'none';

export interface UnitVisualSpec {
	defId: string;
	archetype: UnitArchetype;
	weapon: string;
	headgear: HeadgearKind;
	backgear: BackgearKind;
	shield: ShieldKind;
	accentHex: number;
	trimHex: number;
	bodyScale: number;
	signature: string;
}

interface RawUnitEntry {
	id?: string;
	name?: string;
	attack_type?: string;
	armor_type?: string;
	hp?: number;
	range?: number;
	flying?: boolean;
	ability_type?: string;
}

const SILHOUETTE_ARCHETYPES: Partial<Record<SilhouetteKind, UnitArchetype>> = {
	flyer: 'flyer',
	aircraft: 'flyer',
	glider: 'flyer',
	helicopter: 'flyer',
	dragon: 'flyer',
	seaDragon: 'flyer',
	magmaDragon: 'flyer',
	faerieDragon: 'flyer',
	wyvernRider: 'flyer',
	hawkHunter: 'flyer',
	griffin: 'flyer',
	royalGriffin: 'flyer',
	wingedSerpent: 'flyer',
	siege: 'siege',
	catapult: 'siege',
	tank: 'siege',
	lightTank: 'siege',
	heavyTank: 'siege',
	assaultTank: 'siege',
	mortar: 'siege',
	heavyMortar: 'siege',
	destroyer: 'siege',
	defiledDestroyer: 'siege',
	crusher: 'siege',
	caster: 'caster',
	sorceress: 'caster',
	wizard: 'caster',
	warlock: 'caster',
	supremeWarlock: 'caster',
	necromancer: 'caster',
	druid: 'caster',
	lich: 'caster',
	trollWarlock: 'caster',
	seaWitch: 'caster',
	snowQueen: 'caster',
	stormLord: 'caster',
	elemental: 'caster',
	vengeanceAvatar: 'caster',
	vengeanceSpirit: 'caster',
	ghost: 'caster',
	siren: 'caster',
	banshee: 'caster',
	elderBanshee: 'caster',
	ranger: 'ranger',
	gunner: 'ranger',
	antiAirGun: 'ranger',
	rangefinder: 'ranger',
	heavyGunner: 'ranger',
	ancientArcher: 'ranger',
	trapper: 'ranger',
	marksman: 'ranger',
	flamethrower: 'ranger',
	sergeantFlamethrower: 'ranger',
	elfArcher: 'ranger',
	huntress: 'ranger',
	eliteHuntress: 'ranger',
	amazon: 'ranger',
	scout: 'ranger',
	trollHunter: 'ranger',
	elderTrollHunter: 'ranger',
	assaultTrooper: 'ranger',
	starThrower: 'ranger',
	dragonTurtle: 'beast',
	beast: 'beast',
	armadillo: 'beast',
	wolf: 'beast',
	furiousWolf: 'beast',
	turtle: 'beast',
	kodo: 'beast',
	kodoDestroyer: 'beast',
	kodoCaster: 'beast',
	wendigo: 'beast',
	ancientWendigo: 'beast',
	hydra: 'beast',
	magnataur: 'colossus',
	colossus: 'colossus',
	golem: 'colossus',
	fleshGolem: 'colossus',
	ironGolem: 'colossus',
	adamantGolem: 'colossus',
	crystalGolem: 'colossus',
	titan: 'colossus',
	boneGolem: 'colossus',
	infernal: 'colossus',
	tauren: 'colossus',
	armoredKnight: 'colossus'
};

function silhouetteArchetype(raw: RawUnitEntry): UnitArchetype {
	if (!raw.id) return 'warrior';
	const kind = getUnitVisualProfile({ ...raw, id: raw.id }).silhouette;
	return SILHOUETTE_ARCHETYPES[kind] ?? 'warrior';
}

const ACCENT_PALETTE = [
	0xfbbf24, // Gold
	0x38bdf8, // Sky Cyan
	0xf43f5e, // Crimson
	0x34d399, // Emerald
	0xa855f7, // Violet
	0xf97316, // Ember Orange
	0x2dd4bf, // Teal
	0xe879f9, // Magenta
	0x94a3b8, // Steel
	0xfacc15, // Sun Yellow
	0x60a5fa, // Royal Blue
	0x4ade80 // Jade
] as const;

const TRIM_PALETTE = [0xfef08a, 0xe2e8f0, 0xfdba74, 0x67e8f9, 0xd8b4fe, 0x86efac] as const;

const ARCHETYPE_WEAPONS: Record<UnitArchetype, readonly string[]> = {
	flyer: ['dragon_fire', 'bat_fang', 'gyro_blades', 'hawk_beak', 'phoenix_crest', 'wisp_orbit'],
	siege: ['cannon', 'catapult', 'ballista', 'mortar', 'steam_tank', 'rocket_rack'],
	caster: ['orb_staff', 'flame_rod', 'skull_wand', 'moon_crescent', 'sun_scepter', 'crystal_spire'],
	ranger: ['longbow', 'crossbow', 'rifle', 'javelin', 'blowpipe', 'twin_daggers', 'arcane_bow'],
	colossus: ['warhammer', 'greatsword', 'halberd', 'twin_axe', 'tower_mace', 'runeblade'],
	beast: ['wolf', 'bear', 'panther', 'boar', 'scorpion', 'hydra'],
	warrior: ['broadsword', 'battleaxe', 'spear', 'morningstar', 'dual_swords', 'katana']
};

const HEADGEARS: readonly HeadgearKind[] = [
	'knight',
	'horned',
	'hood',
	'crown',
	'halo',
	'skull',
	'visor',
	'crest',
	'goggles',
	'antlers',
	'bandana'
];

const BACKGEARS: readonly BackgearKind[] = [
	'cloak',
	'banner',
	'quiver',
	'spikes',
	'pack',
	'halo_ring',
	'wings_mini',
	'none'
];

const SHIELDS: readonly ShieldKind[] = ['kite', 'round', 'tower', 'buckler', 'energy', 'none'];

function resolveBaseArchetype(raw: RawUnitEntry): UnitArchetype {
	return silhouetteArchetype(raw);
}

function pickPreferredWeapon(
	kind: SilhouetteKind,
	archetype: UnitArchetype,
	weapons: readonly string[],
	idx: number
): string {
	if (archetype === 'flyer') {
		if (['aircraft', 'glider', 'helicopter', 'hawkHunter'].includes(kind)) return 'gyro_blades';
		if (['dragon', 'seaDragon', 'magmaDragon'].includes(kind)) {
			return idx % 2 === 0 ? 'dragon_fire' : 'phoenix_crest';
		}
		if (kind === 'faerieDragon' || kind === 'vengeanceSpirit') return 'wisp_orbit';
	}
	if (archetype === 'ranger') {
		if (
			['gunner', 'antiAirGun', 'rangefinder', 'marksman', 'heavyGunner', 'assaultTrooper'].includes(
				kind
			)
		) {
			return idx % 2 === 0 ? 'rifle' : 'crossbow';
		}
		if (
			['ancientArcher', 'trollHunter', 'elderTrollHunter', 'elfArcher', 'huntress'].includes(kind)
		) {
			return 'longbow';
		}
		if (['eliteHuntress', 'amazon', 'scout', 'ranger', 'trapper'].includes(kind)) {
			return idx % 2 === 0 ? 'longbow' : 'arcane_bow';
		}
		if (kind === 'trapper' || kind === 'assassin') return 'twin_daggers';
	}
	if (archetype === 'siege') {
		if (kind === 'mortar' || kind === 'heavyMortar') return 'mortar';
		if (['tank', 'lightTank', 'heavyTank', 'assaultTank'].includes(kind)) {
			return idx % 2 === 0 ? 'steam_tank' : 'cannon';
		}
		if (kind === 'catapult') return 'catapult';
	}
	if (archetype === 'caster') {
		if (['siren', 'seaWitch', 'snowQueen', 'stormLord', 'elemental'].includes(kind)) {
			return 'crystal_spire';
		}
		if (['necromancer', 'lich', 'banshee', 'elderBanshee'].includes(kind)) return 'skull_wand';
		if (kind === 'druid') return 'moon_crescent';
	}
	if (archetype === 'beast') {
		if (kind === 'wolf' || kind === 'furiousWolf') return 'wolf';
		if (kind === 'wendigo' || kind === 'ancientWendigo') return 'bear';
		if (kind === 'hydra') return 'hydra';
		if (['kodo', 'kodoDestroyer', 'kodoCaster', 'turtle', 'dragonTurtle'].includes(kind)) {
			return 'boar';
		}
	}
	if (archetype === 'warrior' && kind === 'trollBerserker') return 'twin_axe';
	return weapons[idx % weapons.length];
}

function pickPreferredHeadgear(
	kind: SilhouetteKind,
	idx: number,
	weaponsLen: number
): HeadgearKind {
	if (
		['trollHunter', 'elderTrollHunter', 'trollWarlock', 'trollBerserker', 'tauren'].includes(kind)
	) {
		return 'horned';
	}
	if (
		[
			'skeleton',
			'banshee',
			'elderBanshee',
			'necromancer',
			'lich',
			'vampire',
			'ghoul',
			'fleshGolem'
		].includes(kind)
	) {
		return 'skull';
	}
	if (
		['infernal', 'bloodDemon', 'demonPrince', 'chaosWarrior', 'chaosChampion', 'succubus'].includes(
			kind
		)
	) {
		return 'horned';
	}
	if (
		[
			'dragon',
			'seaDragon',
			'magmaDragon',
			'griffin',
			'royalGriffin',
			'wyvernRider',
			'wingedSerpent'
		].includes(kind)
	) {
		return 'crest';
	}
	if (['elfArcher', 'huntress', 'eliteHuntress', 'amazon', 'scout', 'druid'].includes(kind)) {
		return 'antlers';
	}
	if (
		[
			'tank',
			'lightTank',
			'heavyTank',
			'assaultTank',
			'mortar',
			'heavyMortar',
			'helicopter'
		].includes(kind)
	) {
		return 'visor';
	}
	if (
		[
			'golem',
			'fleshGolem',
			'ironGolem',
			'adamantGolem',
			'crystalGolem',
			'boneGolem',
			'titan'
		].includes(kind)
	) {
		const golemHats: readonly HeadgearKind[] = ['visor', 'crest', 'knight', 'horned'];
		return golemHats[idx % golemHats.length];
	}
	if (
		[
			'seaDragon',
			'seaWitch',
			'siren',
			'murloc',
			'murlocGuard',
			'murlocAssassin',
			'murlocChampion'
		].includes(kind)
	) {
		const waterHats: readonly HeadgearKind[] = ['crown', 'crest', 'hood', 'visor'];
		return waterHats[idx % waterHats.length];
	}
	if (kind === 'lightKnight' || kind === 'vengeanceAvatar') {
		const holyHats: readonly HeadgearKind[] = ['halo', 'crown', 'knight', 'crest'];
		return holyHats[idx % holyHats.length];
	}
	if (['snowQueen', 'lich', 'demonPrince', 'murlocChampion'].includes(kind)) return 'crown';
	return HEADGEARS[(idx + Math.floor(idx / weaponsLen)) % HEADGEARS.length];
}

function resolveIdentityColors(kind: SilhouetteKind, fallbackAccent: number, fallbackTrim: number) {
	if (
		[
			'skeleton',
			'banshee',
			'elderBanshee',
			'necromancer',
			'lich',
			'vampire',
			'ghoul',
			'fleshGolem',
			'plagueCarrier',
			'vengeanceSpirit'
		].includes(kind)
	) {
		return { accentHex: 0xcbd5e1, trimHex: 0xf1f5f9 };
	}
	if (
		['trollHunter', 'elderTrollHunter', 'trollWarlock', 'trollBerserker', 'tauren'].includes(kind)
	) {
		return { accentHex: 0x84cc16, trimHex: 0xf97316 };
	}
	if (
		[
			'infernal',
			'bloodDemon',
			'demonPrince',
			'chaosWarrior',
			'chaosChampion',
			'succubus',
			'magmaDragon'
		].includes(kind)
	) {
		return { accentHex: 0xef4444, trimHex: 0xfbbf24 };
	}
	if (
		[
			'dragon',
			'seaDragon',
			'griffin',
			'royalGriffin',
			'wyvernRider',
			'wingedSerpent',
			'hawkHunter'
		].includes(kind)
	) {
		return { accentHex: 0xf97316, trimHex: 0xfef08a };
	}
	if (
		[
			'wolf',
			'furiousWolf',
			'wendigo',
			'ancientWendigo',
			'hydra',
			'kodo',
			'kodoDestroyer',
			'kodoCaster',
			'turtle',
			'dragonTurtle',
			'beast'
		].includes(kind)
	) {
		return { accentHex: 0x92400e, trimHex: 0xfde68a };
	}
	if (
		[
			'elemental',
			'siren',
			'seaWitch',
			'murloc',
			'murlocGuard',
			'murlocAssassin',
			'murlocChampion'
		].includes(kind)
	) {
		return { accentHex: 0x22d3ee, trimHex: 0xa5f3fc };
	}
	if (
		[
			'golem',
			'fleshGolem',
			'ironGolem',
			'adamantGolem',
			'crystalGolem',
			'boneGolem',
			'titan',
			'magnataur',
			'armadillo',
			'armoredKnight'
		].includes(kind)
	) {
		return { accentHex: 0x94a3b8, trimHex: 0x67e8f9 };
	}
	if (
		[
			'tank',
			'lightTank',
			'heavyTank',
			'assaultTank',
			'mortar',
			'heavyMortar',
			'helicopter',
			'scavenger',
			'crusher',
			'catapult',
			'glider'
		].includes(kind)
	) {
		return { accentHex: 0xf59e0b, trimHex: 0xe2e8f0 };
	}
	if (['elfArcher', 'huntress', 'eliteHuntress', 'amazon', 'scout', 'druid'].includes(kind)) {
		return { accentHex: 0x22c55e, trimHex: 0xd9f99d };
	}
	if (['lightKnight', 'vengeanceAvatar', 'vengeanceSpirit', 'starThrower'].includes(kind)) {
		return { accentHex: 0xfbbf24, trimHex: 0xffffff };
	}
	if (['snowQueen', 'stormLord', 'elemental', 'seaDragon', 'siren', 'seaWitch'].includes(kind)) {
		return { accentHex: 0x38bdf8, trimHex: 0xe0f2fe };
	}
	return { accentHex: fallbackAccent, trimHex: fallbackTrim };
}

function buildAllUnitVisualSpecs(): Record<string, UnitVisualSpec> {
	const rawList = Array.isArray(unitsJson)
		? (unitsJson as unknown as RawUnitEntry[])
		: Object.values(unitsJson as unknown as Record<string, RawUnitEntry>);
	const rawMap: Record<string, RawUnitEntry> = {};
	for (const entry of rawList) {
		if (entry?.id) rawMap[entry.id] = entry;
	}
	const sortedIds = Object.keys(rawMap).sort();
	const usedSignatures = new Set<string>();
	const specs: Record<string, UnitVisualSpec> = {};

	for (let i = 0; i < sortedIds.length; i++) {
		const defId = sortedIds[i];
		const raw = rawMap[defId] ?? {};
		const archetype = resolveBaseArchetype(raw);
		const kind = getUnitVisualProfile({ ...raw, id: raw.id ?? defId }).silhouette;
		const weapons = ARCHETYPE_WEAPONS[archetype];

		let offset = 0;
		let spec: UnitVisualSpec | null = null;
		while (!spec) {
			const idx = i + offset;
			const isHumanoid = archetype !== 'flyer' && archetype !== 'siege' && archetype !== 'beast';
			const weapon =
				offset < 3
					? pickPreferredWeapon(kind, archetype, weapons, idx)
					: weapons[idx % weapons.length];
			const headgear = isHumanoid ? pickPreferredHeadgear(kind, idx, weapons.length) : 'none';
			const backgear = isHumanoid ? BACKGEARS[(idx * 3 + offset) % BACKGEARS.length] : 'none';
			const shield = isHumanoid ? SHIELDS[(idx * 5 + offset) % SHIELDS.length] : 'none';
			const colors = resolveIdentityColors(
				kind,
				ACCENT_PALETTE[(idx * 7 + offset) % ACCENT_PALETTE.length],
				TRIM_PALETTE[(idx * 3 + offset) % TRIM_PALETTE.length]
			);
			const accentHex = colors.accentHex;
			const trimHex = colors.trimHex;
			const bodyScale = +(0.94 + ((idx + offset) % 5) * 0.045).toFixed(3);
			const signature = `${archetype}:${weapon}:${headgear}:${backgear}:${shield}:0x${accentHex.toString(16)}:0x${trimHex.toString(16)}:${bodyScale}`;
			if (!usedSignatures.has(signature)) {
				usedSignatures.add(signature);
				spec = {
					defId,
					archetype,
					weapon,
					headgear,
					backgear,
					shield,
					accentHex,
					trimHex,
					bodyScale,
					signature
				};
			}
			offset++;
		}
		specs[defId] = spec;
	}

	return specs;
}

/**
 * Unique visual descriptors for every single unit in units.json (zero repetitions).
 */
export const UNIT_VISUAL_SPECS: Record<string, UnitVisualSpec> = buildAllUnitVisualSpecs();

export function getUnitVisualSpec(
	u: Pick<
		Unit,
		'defId' | 'name' | 'flying' | 'attackType' | 'armorType' | 'maxHp' | 'range' | 'abilityType'
	>
): UnitVisualSpec {
	const found = UNIT_VISUAL_SPECS[u.defId];
	if (found) return found;
	const kind = getUnitVisualProfile({
		id: u.defId,
		flying: u.flying,
		attack_type: u.attackType,
		armor_type: u.armorType,
		hp: u.maxHp,
		range: u.range
	}).silhouette;
	const archetype =
		SILHOUETTE_ARCHETYPES[kind] ??
		resolveBaseArchetype({
			id: u.defId,
			name: u.name,
			flying: u.flying,
			attack_type: u.attackType,
			armor_type: u.armorType,
			hp: u.maxHp,
			range: u.range,
			ability_type: u.abilityType
		});
	return {
		defId: u.defId,
		archetype,
		weapon: ARCHETYPE_WEAPONS[archetype][0],
		headgear: 'knight',
		backgear: 'cloak',
		shield: 'kite',
		...resolveIdentityColors(kind, 0xfbbf24, 0xe2e8f0),
		bodyScale: 1,
		signature: `fallback:${u.defId}:${archetype}`
	};
}

function drawHeadgear(
	g: Graphics,
	x: number,
	headY: number,
	hr: number,
	dir: number,
	spec: UnitVisualSpec,
	unitColor: number
): void {
	switch (spec.headgear) {
		case 'horned':
		case 'antlers': {
			el(g, x, headY - hr * 0.2, hr, hr * 0.78, 0x94a3b8, { color: 0x1e293b, width: 1.4 });
			const hornColor = spec.headgear === 'antlers' ? 0xd97706 : 0xfef3c7;
			for (const hs of [-1, 1]) {
				pg(
					g,
					[
						x + hs * hr * 0.65,
						headY - hr * 0.4,
						x + hs * hr * 1.5,
						headY - hr * 1.2,
						x + hs * hr * 0.9,
						headY - hr * 0.1
					],
					hornColor
				);
			}
			break;
		}
		case 'hood':
			pg(
				g,
				[
					x - hr * 1.05,
					headY + 2,
					x - dir * hr * 0.25,
					headY - hr * 1.35,
					x + hr * 0.95,
					headY + 1
				],
				spec.accentHex,
				{ color: 0x0f172a, width: 1.2 }
			);
			break;
		case 'crown':
			pg(
				g,
				[
					x - hr * 0.9,
					headY - hr * 0.35,
					x - hr * 0.95,
					headY - hr * 1.25,
					x - hr * 0.3,
					headY - hr * 0.75,
					x,
					headY - hr * 1.4,
					x + hr * 0.3,
					headY - hr * 0.75,
					x + hr * 0.95,
					headY - hr * 1.25,
					x + hr * 0.9,
					headY - hr * 0.35
				],
				spec.accentHex,
				{ color: 0x78350f, width: 1.1 }
			);
			break;
		case 'halo':
			el(g, x, headY - hr * 1.25, hr * 0.95, hr * 0.32, undefined, {
				color: spec.accentHex,
				width: 2
			});
			break;
		case 'skull':
			ci(g, x, headY - hr * 0.1, hr * 0.95, 0xe2e8f0, { color: 0x0f172a, width: 1.3 });
			ci(g, x + dir * hr * 0.35, headY - hr * 0.1, 1.8, spec.accentHex);
			break;
		case 'goggles':
			el(g, x, headY - hr * 0.2, hr, hr * 0.78, 0x64748b, { color: 0x1e293b, width: 1.3 });
			ci(g, x + dir * hr * 0.45, headY - 1, 2.6, spec.accentHex, { color: 0x0f172a, width: 1 });
			break;
		case 'crest':
			el(g, x, headY - hr * 0.2, hr, hr * 0.78, 0x94a3b8, { color: 0x1e293b, width: 1.3 });
			pg(g, [x - dir * 3, headY - hr, x, headY - hr - 7, x + dir * 4, headY - hr], spec.accentHex);
			break;
		case 'visor':
			rr(g, x - hr * 0.85, headY - hr * 0.95, hr * 1.7, hr * 1.1, 3, 0x475569, {
				color: spec.accentHex,
				width: 1.3
			});
			ln(
				g,
				[x - hr * 0.4, headY - hr * 0.35, x + dir * hr * 0.7, headY - hr * 0.35],
				spec.trimHex,
				1.8
			);
			break;
		case 'bandana':
			rc(g, x - hr * 0.9, headY - hr * 0.7, hr * 1.8, 3.5, spec.accentHex);
			pg(
				g,
				[
					x - dir * hr * 0.8,
					headY - hr * 0.5,
					x - dir * hr * 1.6,
					headY - hr * 0.9,
					x - dir * hr * 1.4,
					headY - hr * 0.2
				],
				spec.accentHex
			);
			break;
		default:
			el(g, x, headY - hr * 0.2, hr, hr * 0.78, 0x94a3b8, { color: 0x1e293b, width: 1.4 });
			pg(g, [x - dir * 3, headY - hr, x, headY - hr - 5, x + dir * 3, headY - hr], unitColor);
			break;
	}
}

function drawBackgear(
	g: Graphics,
	x: number,
	y: number,
	r: number,
	dir: number,
	spec: UnitVisualSpec,
	sway: number,
	colorDark: number
): void {
	switch (spec.backgear) {
		case 'banner': {
			const bx = x - dir * r * 0.55;
			ln(g, [bx, y + r * 0.4, bx, y - r * 1.45], 0x78350f, 2.2);
			pg(
				g,
				[bx, y - r * 1.45, bx - dir * r * 0.85, y - r * 1.2, bx, y - r * 0.85],
				spec.accentHex,
				{ color: spec.trimHex, width: 1.1 }
			);
			break;
		}
		case 'quiver':
			pg(
				g,
				[
					x - dir * r * 0.52,
					y - r * 0.65,
					x - dir * r * 0.32,
					y - r * 0.65,
					x - dir * r * 0.42,
					y + r * 0.15
				],
				0x78350f
			);
			ci(g, x - dir * r * 0.42, y - r * 0.7, 2.2, spec.trimHex);
			break;
		case 'spikes':
			for (const sy of [-0.45, -0.1, 0.25]) {
				pg(
					g,
					[
						x - dir * r * 0.4,
						y + r * sy,
						x - dir * r * 0.95,
						y + r * (sy - 0.2),
						x - dir * r * 0.45,
						y + r * (sy + 0.15)
					],
					spec.trimHex
				);
			}
			break;
		case 'pack':
			rr(g, x - dir * r * 0.78 - 3, y - r * 0.4, 7, r * 0.75, 2, 0x475569, {
				color: spec.accentHex,
				width: 1.2
			});
			break;
		case 'halo_ring':
			ci(g, x, y - r * 0.2, r * 0.95, undefined, {
				color: spec.accentHex,
				width: 1.8,
				alpha: 0.75
			});
			break;
		case 'wings_mini':
			pg(
				g,
				[
					x - dir * r * 0.2,
					y - r * 0.2,
					x - dir * r * 1.1,
					y - r * 0.85,
					x - dir * r * 0.7,
					y + r * 0.15
				],
				spec.trimHex,
				{ color: spec.accentHex, width: 1.1 }
			);
			break;
		case 'none':
			break;
		default:
			pg(
				g,
				[
					x - dir * r * 0.3,
					y - r * 0.25,
					x - dir * (r + 4),
					y + r * 0.55 + sway,
					x - dir * r * 0.15,
					y + r * 0.65
				],
				{ color: colorDark, alpha: 0.92 },
				{ color: 0x0f172a, width: 1.2 }
			);
			break;
	}
}

function drawShield(
	g: Graphics,
	sx: number,
	sy: number,
	r: number,
	spec: UnitVisualSpec,
	unitColor: number
): void {
	if (spec.shield === 'none') return;
	if (spec.shield === 'round' || spec.shield === 'buckler') {
		const sr = spec.shield === 'buckler' ? r * 0.34 : r * 0.46;
		ci(g, sx, sy, sr, unitColor, { color: spec.accentHex, width: 1.6 });
		ci(g, sx, sy, sr * 0.35, spec.trimHex);
	} else if (spec.shield === 'energy') {
		el(
			g,
			sx,
			sy,
			r * 0.34,
			r * 0.56,
			{ color: spec.accentHex, alpha: 0.35 },
			{
				color: spec.trimHex,
				width: 1.8
			}
		);
	} else {
		const w = spec.shield === 'tower' ? 8 : 6.5;
		const h = spec.shield === 'tower' ? r * 1.05 : r * 0.85;
		rr(g, sx - w / 2, sy - h / 2, w, h, 2, unitColor, { color: spec.accentHex, width: 1.5 });
	}
}

function drawHumanoidBase(
	g: Graphics,
	x: number,
	y: number,
	r: number,
	dir: number,
	unitColor: number,
	isSelected: boolean,
	walkPhase: number,
	isWalking: boolean,
	spec: UnitVisualSpec,
	shadeHexColor: (hex: number, factor: number) => number,
	robeHem = false,
	scaleW = 1.0
): void {
	const colorDark = shadeHexColor(unitColor, 0.56);
	const colorLight = shadeHexColor(unitColor, 1.24);
	const torsoW = r * 1.18 * scaleW;
	const torsoH = r * 0.98;
	const stride = isWalking ? Math.sin(walkPhase) * (r * 0.24) : 0;
	const sway = isWalking ? Math.sin(walkPhase * 1.2) * 2.5 : 0;

	drawBackgear(g, x, y, r, dir, spec, sway, colorDark);

	if (robeHem) {
		pg(
			g,
			[
				x - torsoW * 0.55,
				y + r * 0.1,
				x + torsoW * 0.55,
				y + r * 0.1,
				x + torsoW * 0.72,
				y + r * 0.82,
				x - torsoW * 0.72,
				y + r * 0.82
			],
			colorDark,
			{ color: 0x0f172a, width: 1.5 }
		);
		ln(g, [x - torsoW * 0.7, y + r * 0.76, x + torsoW * 0.7, y + r * 0.76], spec.accentHex, 1.6);
	} else {
		g.beginPath();
		g.roundRect(x - torsoW * 0.42 + stride, y + r * 0.44, r * 0.36, r * 0.42, 2);
		g.roundRect(x + torsoW * 0.08 - stride, y + r * 0.44, r * 0.36, r * 0.42, 2);
		g.fill({ color: 0x1e293b });
		g.stroke({ color: 0x090d16, width: 1.1 });
	}

	rr(g, x - torsoW / 2, y - torsoH * 0.35, torsoW, torsoH, 4, unitColor, {
		color: isSelected ? 0xfbbf24 : 0x0f172a,
		width: isSelected ? 2.4 : 1.6
	});
	rr(g, x - torsoW * 0.32, y - torsoH * 0.25, torsoW * 0.64, torsoH * 0.45, 2, {
		color: colorLight,
		alpha: 0.45
	});
	rc(g, x - torsoW * 0.48, y + torsoH * 0.22, torsoW * 0.96, 3, 0x78350f);
	rc(g, x - 2, y + torsoH * 0.2, 4, 3.5, spec.accentHex);

	for (const side of [-1, 1]) {
		ci(g, x + side * torsoW * 0.48, y - torsoH * 0.18, r * 0.28, colorLight, {
			color: 0x0f172a,
			width: 1.3
		});
	}

	const headY = y - torsoH * 0.62;
	const headR = r * 0.44;
	ci(g, x, headY, headR, 0xe2b887, { color: 0x0f172a, width: 1.4 });
	drawHeadgear(g, x, headY, headR, dir, spec, unitColor);
	const eyeX = x + dir * headR * 0.45;
	el(g, eyeX, headY + 0.5, 2.2, 1.5, 0x0f172a);
	ci(g, eyeX + dir * 0.5, headY + 0.2, 0.8, spec.trimHex);
}

function drawUnitIdentity(
	g: Graphics,
	u: Unit,
	x: number,
	y: number,
	r: number,
	dir: number,
	spec: UnitVisualSpec
): void {
	const kind = getUnitVisualProfile({
		id: u.defId,
		flying: u.flying,
		attack_type: u.attackType,
		armor_type: u.armorType,
		hp: u.maxHp,
		range: u.range
	}).silhouette;
	const matches = (...kinds: SilhouetteKind[]) => kinds.includes(kind);
	const hx = x + dir * r * 0.42;
	const hy = y - r * 0.52;
	const isUndead = matches(
		'skeleton',
		'banshee',
		'elderBanshee',
		'necromancer',
		'lich',
		'ghoul',
		'vampire',
		'fleshGolem',
		'plagueCarrier',
		'butcher',
		'boneGolem'
	);

	if (isUndead) {
		ci(g, hx, hy, r * 0.4, 0xe2e8f0, { color: 0x0f172a, width: 1.4 });
		ci(g, hx + dir * r * 0.13, hy - 1, r * 0.09, 0x0f172a);
		ci(g, hx - dir * r * 0.12, hy - 1, r * 0.09, 0x0f172a);
		ln(g, [hx - r * 0.16, hy + r * 0.2, hx + r * 0.16, hy + r * 0.2], 0x64748b, 1.5);
		for (const ribY of [0.05, 0.23, 0.41]) {
			ln(g, [x - r * 0.34, y + r * ribY, x + r * 0.34, y + r * ribY], 0xe2e8f0, 1.8);
		}
		ln(g, [x, y + r * 0.03, x, y + r * 0.55], 0xe2e8f0, 2);
	}

	if (
		matches(
			'trollHunter',
			'elderTrollHunter',
			'trollWarlock',
			'trollBerserker',
			'tauren',
			'tuskarr'
		)
	) {
		for (const side of [-1, 1]) {
			pg(
				g,
				[
					hx + side * r * 0.28,
					hy,
					hx + side * r * 0.62,
					hy - r * 0.08,
					hx + side * r * 0.29,
					hy + r * 0.2
				],
				spec.accentHex,
				{ color: 0x0f172a, width: 1 }
			);
			pg(
				g,
				[
					hx + side * r * 0.1,
					hy + r * 0.18,
					hx + side * r * 0.2,
					hy + r * 0.48,
					hx + side * r * 0.28,
					hy + r * 0.16
				],
				0xfef3c7,
				{ color: 0x78350f, width: 0.8 }
			);
		}
		pg(
			g,
			[hx - r * 0.28, hy - r * 0.25, hx, hy - r * 0.7, hx + r * 0.28, hy - r * 0.25],
			spec.trimHex
		);
	}

	if (
		matches('infernal', 'bloodDemon', 'demonPrince', 'chaosWarrior', 'chaosChampion', 'succubus')
	) {
		for (const side of [-1, 1]) {
			pg(
				g,
				[
					hx + side * r * 0.2,
					hy - r * 0.15,
					hx + side * r * 0.72,
					hy - r * 0.82,
					hx + side * r * 0.43,
					hy + r * 0.02
				],
				0x7f1d1d,
				{ color: spec.trimHex, width: 1.1 }
			);
			pg(
				g,
				[
					x + side * r * 0.3,
					y - r * 0.1,
					x + side * r * 0.95,
					y - r * 0.45,
					x + side * r * 0.47,
					y + r * 0.35
				],
				spec.accentHex,
				{ color: 0x7f1d1d, width: 1 }
			);
		}
	}

	if (
		matches(
			'dragon',
			'seaDragon',
			'magmaDragon',
			'faerieDragon',
			'griffin',
			'royalGriffin',
			'wyvernRider',
			'wingedSerpent',
			'hawkHunter'
		)
	) {
		pg(
			g,
			[hx, hy - r * 0.1, hx + dir * r * 0.65, hy, hx + dir * r * 0.28, hy + r * 0.2],
			spec.trimHex
		);
		for (const side of [-1, 1]) {
			pg(
				g,
				[
					hx - side * r * 0.12,
					hy - r * 0.25,
					hx - side * r * 0.36,
					hy - r * 0.72,
					hx + side * r * 0.02,
					hy - r * 0.3
				],
				spec.accentHex
			);
		}
		ln(
			g,
			[x - dir * r * 0.55, y + r * 0.25, x - dir * r * 1.05, y + r * 0.62],
			spec.accentHex,
			2.4
		);
	}

	if (
		matches(
			'wolf',
			'furiousWolf',
			'wendigo',
			'ancientWendigo',
			'hydra',
			'kodo',
			'kodoDestroyer',
			'kodoCaster',
			'turtle',
			'dragonTurtle'
		)
	) {
		pg(
			g,
			[
				hx + dir * r * 0.16,
				hy + r * 0.08,
				hx + dir * r * 0.58,
				hy + r * 0.2,
				hx + dir * r * 0.16,
				hy + r * 0.34
			],
			spec.trimHex,
			{ color: 0x0f172a, width: 1 }
		);
		for (const side of [-1, 1]) {
			pg(
				g,
				[
					hx + side * r * 0.2,
					hy - r * 0.18,
					hx + side * r * 0.35,
					hy - r * 0.65,
					hx + side * r * 0.48,
					hy - r * 0.1
				],
				spec.accentHex
			);
		}
	}

	if (
		matches(
			'golem',
			'fleshGolem',
			'ironGolem',
			'adamantGolem',
			'crystalGolem',
			'boneGolem',
			'titan',
			'magnataur',
			'armadillo',
			'armoredKnight'
		)
	) {
		rr(g, x - r * 0.52, y - r * 0.26, r * 0.36, r * 0.54, 2, 0x64748b, {
			color: spec.trimHex,
			width: 1.4
		});
		rr(g, x + r * 0.16, y - r * 0.26, r * 0.36, r * 0.54, 2, 0x64748b, {
			color: spec.trimHex,
			width: 1.4
		});
		ln(g, [x - r * 0.12, y - r * 0.22, x + r * 0.08, y + r * 0.18], spec.accentHex, 2);
		ln(g, [x + r * 0.08, y + r * 0.18, x - r * 0.1, y + r * 0.48], spec.accentHex, 2);
	}

	if (
		matches(
			'elemental',
			'seaWitch',
			'siren',
			'snowQueen',
			'stormLord',
			'crystalGolem',
			'magmaDragon'
		)
	) {
		ci(g, x, y, r * 1.18, undefined, { color: spec.accentHex, width: 2, alpha: 0.75 });
		pg(
			g,
			[x, y - r * 1.25, x + r * 0.22, y - r * 0.7, x, y - r * 0.48, x - r * 0.22, y - r * 0.7],
			spec.trimHex,
			{ color: spec.accentHex, width: 1 }
		);
	}

	if (
		matches(
			'murloc',
			'murlocGuard',
			'murlocAssassin',
			'murlocChampion',
			'siren',
			'seaWitch',
			'turtle',
			'dragonTurtle'
		)
	) {
		for (const side of [-1, 1]) {
			pg(
				g,
				[
					x + side * r * 0.35,
					y - r * 0.24,
					x + side * r * 0.92,
					y - r * 0.55,
					x + side * r * 0.72,
					y + r * 0.12
				],
				spec.accentHex,
				{ color: spec.trimHex, width: 1.2 }
			);
			ln(
				g,
				[x + side * r * 0.3, y + r * 0.03, x + side * r * 0.55, y + r * 0.14],
				spec.trimHex,
				1.2
			);
		}
	}

	if (matches('elfArcher', 'huntress', 'eliteHuntress', 'amazon', 'scout', 'druid')) {
		for (const side of [-1, 1]) {
			pg(
				g,
				[
					hx + side * r * 0.22,
					hy,
					hx + side * r * 0.65,
					hy - r * 0.24,
					hx + side * r * 0.3,
					hy + r * 0.2
				],
				spec.trimHex
			);
		}
	}

	if (
		matches(
			'tank',
			'lightTank',
			'heavyTank',
			'assaultTank',
			'mortar',
			'heavyMortar',
			'helicopter',
			'scavenger',
			'crusher',
			'catapult',
			'glider'
		)
	) {
		for (const side of [-1, 1]) {
			ci(g, x + side * r * 0.52, y + r * 0.58, r * 0.16, 0x1e293b, {
				color: spec.trimHex,
				width: 1.2
			});
		}
		rr(g, x - r * 0.2, y - r * 0.24, r * 0.4, r * 0.28, 2, 0x475569, {
			color: spec.trimHex,
			width: 1.2
		});
	}

	if (matches('lightKnight', 'vengeanceAvatar', 'vengeanceSpirit', 'starThrower')) {
		el(g, hx, hy - r * 0.62, r * 0.56, r * 0.18, undefined, {
			color: spec.trimHex,
			width: 2
		});
		ln(g, [x, y - r * 0.05, x, y + r * 0.42], spec.trimHex, 1.6);
		ln(g, [x - r * 0.2, y + r * 0.1, x + r * 0.2, y + r * 0.1], spec.trimHex, 1.6);
	}
}

export function renderUniqueUnitModel(
	g: Graphics,
	u: Unit,
	unitColor: number,
	isSelected: boolean,
	renderY: number,
	dir: number,
	walkPhase: number,
	time: number,
	shadeHexColor: (hex: number, factor: number) => number,
	useIdentitySilhouette = true
): void {
	const spec = getUnitVisualSpec(u);
	const r = u.size * spec.bodyScale;
	const colorDark = shadeHexColor(unitColor, 0.55);
	const colorLight = shadeHexColor(unitColor, 1.25);
	const atkLunge = u.attackAnimTimer && u.attackAnimTimer > 0 ? dir * (u.attackAnimTimer * 18) : 0;
	const ux = u.x + atkLunge * 0.45;
	const isWalking = u.state === 'WALKING';
	const silhouette = getUnitVisualProfile({
		id: u.defId,
		flying: u.flying,
		attack_type: u.attackType,
		armor_type: u.armorType,
		hp: u.maxHp,
		range: u.range
	});
	const silhouetteAccentHex = silhouette.identityAccent
		? parseInt(silhouette.identityAccent.slice(1), 16)
		: unitColor;
	if (useIdentitySilhouette) {
		if (spec.archetype === 'ranger') {
			const bowX = ux + dir * r * 0.35;
			const bowRadius = r * 0.78;
			const spread = Math.PI / 2.4;
			const start = dir > 0 ? -spread : Math.PI - spread;
			const end = dir > 0 ? spread : Math.PI + spread;
			g.beginPath();
			g.arc(bowX, renderY, bowRadius, start, end, false);
			g.stroke({ color: spec.accentHex, width: 1.8 });
			ln(g, [ux - dir * r * 0.15, renderY, ux + dir * r * 1.05, renderY], spec.trimHex, 1.4);
		}
		drawUnitSilhouette(
			g,
			silhouette.silhouette,
			silhouetteAccentHex,
			ux,
			renderY,
			(r * 2.35) / 40,
			dir
		);
		return;
	}

	if (spec.archetype === 'flyer') {
		const flap = Math.sin(time * 14 + u.x * 0.05) * (r * 0.55);
		if (spec.weapon === 'wisp_orbit') {
			ci(g, ux, renderY, r * 0.62, spec.accentHex, { color: 0xffffff, width: 1.8 });
			ci(g, ux, renderY, r * 0.34, spec.trimHex);
			for (let wi = 0; wi < 3; wi++) {
				const wa = time * 4 + (wi * Math.PI * 2) / 3;
				ci(g, ux + Math.cos(wa) * r * 1.05, renderY + Math.sin(wa) * r * 0.85, 3.2, colorLight, {
					color: spec.trimHex,
					width: 1
				});
			}
		} else {
			pg(
				g,
				[
					ux - dir * r * 0.35,
					renderY + r * 0.15,
					ux - dir * r * 1.35,
					renderY + r * 0.45 + flap * 0.25,
					ux - dir * r * 1.05,
					renderY - r * 0.05
				],
				spec.weapon === 'phoenix_crest' ? spec.accentHex : colorDark,
				{ color: 0x0f172a, width: 1.4 }
			);
			for (const ws of [-1, 1]) {
				pg(
					g,
					[
						ux + ws * 2,
						renderY - r * 0.15,
						ux + ws * r * 1.55,
						renderY - r * 0.95 + flap,
						ux + ws * r * 1.2,
						renderY + r * 0.25 + flap * 0.35,
						ux + ws * 2,
						renderY + r * 0.3
					],
					{ color: spec.weapon === 'gyro_blades' ? 0x94a3b8 : colorLight, alpha: 0.9 },
					{ color: spec.accentHex, width: 1.6 }
				);
			}
			el(g, ux, renderY, r * 0.72, r * 0.55, unitColor, {
				color: isSelected ? 0xfbbf24 : 0x0f172a,
				width: isSelected ? 2.4 : 1.6
			});
			el(g, ux, renderY + r * 0.15, r * 0.48, r * 0.28, spec.trimHex, undefined, 0.45);
			const hx = ux + dir * r * 0.62;
			const hy = renderY - r * 0.25;
			ci(g, hx, hy, r * 0.34, colorDark, { color: 0x0f172a, width: 1.4 });
			ci(g, hx + dir * r * 0.14, hy - r * 0.04, 2.2, spec.accentHex);
			if (spec.weapon === 'dragon_fire' || spec.weapon === 'phoenix_crest') {
				pg(
					g,
					[hx, hy - r * 0.2, hx - dir * 5, hy - r * 0.75, hx + dir * 2, hy - r * 0.3],
					spec.accentHex
				);
				ci(g, hx + dir * r * 0.52, hy + r * 0.06, 3.4, spec.accentHex, undefined, 0.9);
			} else if (spec.weapon === 'bat_fang') {
				pg(g, [hx - 3, hy - 2, hx - 6, hy - 9, hx, hy - 4], colorDark);
				pg(g, [hx + 3, hy - 2, hx + 6, hy - 9, hx, hy - 4], colorDark);
				ci(g, hx + dir * 4, hy + 3, 1.5, 0xffffff);
			} else if (spec.weapon === 'hawk_beak') {
				pg(g, [hx + dir * 3, hy - 1, hx + dir * 10, hy + 1, hx + dir * 3, hy + 3], 0xfbbf24);
				ci(g, ux - dir * 1, renderY - r * 0.42, r * 0.28, colorDark, {
					color: 0x0f172a,
					width: 1.2
				});
				ln(g, [ux + dir * 3, renderY - r * 0.65, ux + dir * 7, renderY - r * 0.15], 0xfef08a, 1.8);
			} else if (spec.weapon === 'gyro_blades') {
				ln(g, [ux - r, renderY - r * 0.75, ux + r, renderY - r * 0.75], 0xe2e8f0, 2.6);
				ci(g, ux, renderY - r * 0.75, 2.5, spec.accentHex);
			}
		}
	} else if (spec.archetype === 'siege') {
		const recoil = u.attackAnimTimer && u.attackAnimTimer > 0 ? -dir * 4 : 0;
		for (const wx of [ux - r * 0.55, ux + r * 0.55]) {
			for (const wy of [renderY - r * 0.58, renderY + r * 0.58]) {
				ci(g, wx, wy, r * 0.28, 0x334155, { color: 0x0f172a, width: 1.6 });
				ci(g, wx, wy, r * 0.14, spec.accentHex);
			}
		}
		rr(g, ux - r * 0.78, renderY - r * 0.52, r * 1.56, r * 1.04, 4, 0x78350f, {
			color: isSelected ? 0xfbbf24 : 0x292524,
			width: isSelected ? 2.4 : 1.8
		});
		rr(g, ux - r * 0.52, renderY - r * 0.34, r * 1.04, r * 0.68, 3, unitColor, {
			color: spec.accentHex,
			width: 1.4
		});
		const bStart = ux - dir * r * 0.15 + recoil;
		const bEnd = ux + dir * r * 1.08 + recoil;
		if (spec.weapon === 'ballista') {
			ln(g, [ux + dir * 2, renderY - r * 0.65, ux + dir * r * 0.7, renderY], spec.accentHex, 2.5);
			ln(g, [ux + dir * 2, renderY + r * 0.65, ux + dir * r * 0.7, renderY], spec.accentHex, 2.5);
			ln(g, [bStart, renderY, bEnd + dir * 3, renderY], spec.trimHex, 2.4);
		} else if (spec.weapon === 'catapult') {
			ln(g, [ux - dir * r * 0.4, renderY + 2, ux + dir * r * 0.5, renderY - r * 0.65], 0x92400e, 4);
			ci(g, ux + dir * r * 0.55, renderY - r * 0.68, 4.2, spec.accentHex, {
				color: 0x0f172a,
				width: 1.2
			});
		} else if (spec.weapon === 'rocket_rack') {
			for (const ry of [-4, 0, 4]) {
				ln(g, [bStart, renderY + ry, bEnd - dir * 2, renderY + ry - 1], 0x475569, 3);
				ci(g, bEnd - dir * 2, renderY + ry - 1, 1.8, spec.accentHex);
			}
		} else if (spec.weapon === 'steam_tank') {
			rr(g, ux - r * 0.6, renderY - r * 0.45, r * 1.2, r * 0.9, 3, 0x475569, {
				color: spec.trimHex,
				width: 1.4
			});
			ln(g, [bStart, renderY, bEnd, renderY], 0x1e293b, 7);
			ci(g, ux - dir * r * 0.35, renderY - r * 0.25, 3.2, 0x94a3b8);
		} else {
			ln(g, [bStart, renderY, bEnd, renderY - 2], 0x0f172a, spec.weapon === 'mortar' ? 13 : 10);
			ln(g, [bStart, renderY, bEnd, renderY - 2], 0x475569, spec.weapon === 'mortar' ? 9 : 6.5);
			ci(g, bEnd, renderY - 2, 4.5, spec.accentHex, { color: 0x0f172a, width: 1.2 });
		}
	} else if (spec.archetype === 'caster') {
		drawHumanoidBase(
			g,
			ux,
			renderY,
			r,
			dir,
			unitColor,
			isSelected,
			walkPhase,
			isWalking,
			spec,
			shadeHexColor,
			true,
			0.95
		);
		const sx = ux + dir * r * 0.72 + atkLunge * 0.5;
		const sy = renderY - r * 0.95;
		ln(g, [sx - dir * 2, renderY + r * 0.72, sx, sy], 0x92400e, 2.6);
		if (spec.weapon === 'moon_crescent') {
			ci(g, sx, sy - 4, 5.5, spec.accentHex);
			ci(g, sx + dir * 2.5, sy - 5, 4, 0x0f172a);
		} else if (spec.weapon === 'crystal_spire') {
			pg(g, [sx, sy - 11, sx + 4.5, sy - 3, sx, sy + 3, sx - 4.5, sy - 3], spec.accentHex, {
				color: 0xffffff,
				width: 1
			});
		} else if (spec.weapon === 'skull_wand') {
			ci(g, sx, sy - 4, 4.8, 0xe2e8f0, { color: 0x0f172a, width: 1.2 });
			ci(g, sx + dir * 1.5, sy - 4, 1.5, spec.accentHex);
		} else {
			ci(g, sx, sy - 4, 5, spec.accentHex);
			ci(g, sx, sy - 4, 2.5, spec.trimHex);
			const orbA = time * 4.5;
			ci(g, sx + Math.cos(orbA) * 6.5, sy - 4 + Math.sin(orbA) * 6.5, 2, spec.trimHex);
		}
	} else if (spec.archetype === 'ranger') {
		drawHumanoidBase(
			g,
			ux,
			renderY,
			r,
			dir,
			unitColor,
			isSelected,
			walkPhase,
			isWalking,
			spec,
			shadeHexColor,
			false,
			0.92
		);
		drawShield(g, ux - dir * r * 0.4, renderY + 2, r, spec, unitColor);
		if (spec.weapon === 'rifle' || spec.weapon === 'crossbow') {
			const gx = ux + dir * r * 0.25 + atkLunge;
			ln(g, [gx, renderY + 1, gx + dir * r * 0.95, renderY - 1], 0x475569, 3.2);
			ci(g, gx + dir * r * 0.95, renderY - 1, 2.2, spec.accentHex);
		} else if (spec.weapon === 'javelin' || spec.weapon === 'blowpipe') {
			const sx = ux + dir * r * 0.2 + atkLunge;
			ln(g, [sx - dir * 5, renderY + 5, sx + dir * (r + 7), renderY - 7], 0x78350f, 2.4);
			ci(g, sx + dir * (r + 7), renderY - 7, 2.3, spec.trimHex);
		} else if (spec.weapon === 'twin_daggers') {
			const dx = ux + dir * r * 0.45 + atkLunge;
			ln(g, [dx, renderY - 4, dx + dir * 9, renderY - 9], spec.trimHex, 2.2);
			ln(g, [dx, renderY + 4, dx + dir * 9, renderY + 8], spec.accentHex, 2.2);
		} else {
			g.beginPath();
			const bowR = r * 0.85;
			const bowCx = ux + dir * r * 0.35;
			const spread = Math.PI / 2.3;
			const bowStart = dir > 0 ? -spread : Math.PI - spread;
			const bowEnd = dir > 0 ? spread : Math.PI + spread;
			g.moveTo(bowCx + Math.cos(bowStart) * bowR, renderY + Math.sin(bowStart) * bowR);
			g.arc(bowCx, renderY, bowR, bowStart, bowEnd, false);
			g.stroke({ color: spec.accentHex, width: 2.3 });
			ln(g, [ux - dir * r * 0.2, renderY, ux + dir * (r + 8), renderY], spec.trimHex, 1.8);
			if (spec.weapon === 'arcane_bow') {
				ci(g, bowCx + dir * bowR, renderY, 2.8, spec.trimHex, { color: 0x0f172a, width: 1 });
			}
		}
	} else if (spec.archetype === 'beast') {
		const furColor = shadeHexColor(unitColor, 0.72);
		const stride = isWalking ? Math.sin(walkPhase) * (r * 0.28) : 0;
		g.beginPath();
		g.roundRect(ux - r * 0.58 - stride, renderY + r * 0.25, r * 0.26, r * 0.52, 2);
		g.roundRect(ux + r * 0.32 + stride, renderY + r * 0.25, r * 0.26, r * 0.52, 2);
		g.fill({ color: 0x1e293b });
		const bodyRx = spec.weapon === 'bear' ? r * 1.02 : r * 0.9;
		const bodyRy = spec.weapon === 'bear' ? r * 0.65 : r * 0.5;
		el(g, ux, renderY + r * 0.05, bodyRx, bodyRy, furColor, {
			color: isSelected ? 0xfbbf24 : 0x0f172a,
			width: isSelected ? 2.4 : 1.6
		});
		rc(g, ux + dir * r * 0.35 - 2.5, renderY - r * 0.42, 5, r * 0.88, spec.accentHex);
		const hx = ux + dir * r * 0.76;
		const hy = renderY - r * 0.16;
		ci(g, hx, hy, r * 0.42, shadeHexColor(unitColor, 1.12), { color: 0x0f172a, width: 1.4 });
		ci(g, hx + dir * r * 0.2, hy - r * 0.08, 2, spec.trimHex);
		if (spec.weapon === 'wolf' || spec.weapon === 'panther') {
			pg(g, [hx - 3, hy - r * 0.3, hx - 6, hy - r * 0.85, hx + 1, hy - r * 0.35], colorDark);
			ln(
				g,
				[ux - dir * r * 0.75, renderY, ux - dir * r * 1.3, renderY - r * 0.4],
				spec.accentHex,
				3
			);
		} else if (spec.weapon === 'boar') {
			pg(g, [hx + dir * 4, hy + 2, hx + dir * 11, hy - 3, hx + dir * 6, hy + 4], 0xfef3c7);
		} else if (spec.weapon === 'scorpion') {
			ln(
				g,
				[ux - dir * r * 0.7, renderY - 2, ux - dir * r * 1.1, renderY - r * 0.95],
				spec.accentHex,
				3
			);
			ci(g, ux - dir * r * 1.1, renderY - r * 0.95, 3, spec.trimHex);
		} else if (spec.weapon === 'hydra') {
			ci(g, hx - dir * 3, hy - r * 0.55, r * 0.3, colorLight, { color: 0x0f172a, width: 1.2 });
			ci(g, hx - dir * 3, hy + r * 0.45, r * 0.3, colorLight, { color: 0x0f172a, width: 1.2 });
		} else if (spec.weapon === 'bear') {
			ci(g, hx - 3, hy - r * 0.38, 3.2, colorDark);
			ci(g, hx + 3, hy - r * 0.38, 3.2, colorDark);
		}
	} else {
		// colossus & warrior
		const isCol = spec.archetype === 'colossus';
		drawHumanoidBase(
			g,
			ux,
			renderY,
			r,
			dir,
			unitColor,
			isSelected,
			walkPhase,
			isWalking,
			spec,
			shadeHexColor,
			false,
			isCol ? 1.14 : 1.0
		);
		drawShield(g, ux + dir * (isCol ? r * 0.64 : -r * 0.45), renderY, r, spec, unitColor);
		const hx = ux + dir * r * 0.42 + atkLunge;
		const hy = renderY - r * 0.45;
		if (
			spec.weapon === 'warhammer' ||
			spec.weapon === 'tower_mace' ||
			spec.weapon === 'morningstar'
		) {
			ln(g, [ux + dir * 2, renderY + 2, hx + dir * 7, hy - 5], 0x78350f, 3.2);
			rr(g, dir > 0 ? hx + 2 : hx - 13, hy - 10, 11, 8, 2, 0x94a3b8, {
				color: spec.accentHex,
				width: 1.5
			});
		} else if (spec.weapon === 'battleaxe' || spec.weapon === 'twin_axe') {
			ln(g, [ux + dir * 2, renderY + 2, hx + dir * 7, hy - 5], 0x78350f, 3);
			pg(g, [hx + dir * 2, hy - 9, hx + dir * 12, hy - 5, hx + dir * 6, hy + 2], spec.trimHex, {
				color: spec.accentHex,
				width: 1.2
			});
		} else if (spec.weapon === 'spear' || spec.weapon === 'halberd') {
			ln(g, [ux - dir * 3, renderY + 5, hx + dir * 12, hy - 8], 0x78350f, 2.5);
			pg(g, [hx + dir * 10, hy - 10, hx + dir * 17, hy - 11, hx + dir * 13, hy - 4], spec.trimHex);
		} else {
			ln(g, [ux + dir * 2, renderY + 2, hx + dir * r * 0.65, hy - r * 0.55], spec.trimHex, 3.2);
			ln(g, [ux + dir * 2 - 2, renderY + 2, ux + dir * 2 + 4, renderY - 3], spec.accentHex, 3.4);
		}
	}

	drawUnitIdentity(g, u, ux, renderY, r, dir, spec);

	if (u.team === 'neutral') {
		const cy = renderY - r - 5;
		pg(
			g,
			[
				ux - 8,
				cy + 4,
				ux - 9,
				cy - 4,
				ux - 3,
				cy,
				ux,
				cy - 6,
				ux + 3,
				cy,
				ux + 9,
				cy - 4,
				ux + 8,
				cy + 4
			],
			0xfbbf24,
			{ color: 0x78350f, width: 1.2 }
		);
	}

	if (u.attackAnimTimer && u.attackAnimTimer > 0 && u.range <= 150) {
		const slashRatio = Math.min(1, u.attackAnimTimer / 0.28);
		g.beginPath();
		g.arc(
			ux + dir * r * 0.55,
			renderY,
			r * 0.9,
			dir > 0 ? -Math.PI / 2.6 : (1.6 * Math.PI) / 2.6,
			dir > 0 ? Math.PI / 2.6 : (3.6 * Math.PI) / 2.6,
			false
		);
		g.stroke({ color: spec.trimHex, width: 3.5, alpha: slashRatio * 0.9 });
		g.beginPath();
		g.arc(
			ux + dir * r * 0.62,
			renderY,
			r * 0.72,
			dir > 0 ? -Math.PI / 3.2 : (2.2 * Math.PI) / 3.2,
			dir > 0 ? Math.PI / 3.2 : (4.2 * Math.PI) / 3.2,
			false
		);
		g.stroke({ color: 0xffffff, width: 1.5, alpha: slashRatio * 0.85 });
	}

	if (u.spellAnimTimer && u.spellAnimTimer > 0) {
		const spellRatio = Math.min(1, u.spellAnimTimer / 0.35);
		const ringR = r * (1.15 + (1 - spellRatio) * 0.45);
		g.beginPath();
		g.ellipse(ux, u.y + 4, ringR, ringR * 0.48);
		g.stroke({ color: 0x38bdf8, width: 2, alpha: spellRatio * 0.85 });

		g.beginPath();
		g.circle(ux + dir * r * 0.35, renderY - r * 0.95, 4 + spellRatio * 3);
		g.fill({ color: 0xc084fc, alpha: spellRatio * 0.7 });
		g.beginPath();
		g.circle(ux + dir * r * 0.35, renderY - r * 0.95, 2.5);
		g.fill({ color: 0xffffff, alpha: spellRatio * 0.9 });
	}
}
