import type { BuildingDefinition, UnitDefinition } from './types';

export type SilhouetteKind =
	| 'flyer'
	| 'siege'
	| 'catapult'
	| 'caster'
	| 'sorceress'
	| 'ranger'
	| 'gunner'
	| 'antiAirGun'
	| 'rangefinder'
	| 'heavyGunner'
	| 'ancientArcher'
	| 'trapper'
	| 'sentinel'
	| 'swordMaster'
	| 'elderSwordMaster'
	| 'marksman'
	| 'flamethrower'
	| 'sergeantFlamethrower'
	| 'miner'
	| 'colossus'
	| 'golem'
	| 'fleshGolem'
	| 'ironGolem'
	| 'adamantGolem'
	| 'crystalGolem'
	| 'titan'
	| 'boneGolem'
	| 'beast'
	| 'armadillo'
	| 'wolf'
	| 'furiousWolf'
	| 'turtle'
	| 'kodo'
	| 'kodoDestroyer'
	| 'kodoCaster'
	| 'wendigo'
	| 'ancientWendigo'
	| 'hydra'
	| 'dragon'
	| 'seaDragon'
	| 'magmaDragon'
	| 'faerieDragon'
	| 'wyvernRider'
	| 'hawkHunter'
	| 'wingedSerpent'
	| 'aircraft'
	| 'glider'
	| 'helicopter'
	| 'tank'
	| 'lightTank'
	| 'heavyTank'
	| 'assaultTank'
	| 'mortar'
	| 'heavyMortar'
	| 'starThrower'
	| 'griffin'
	| 'royalGriffin'
	| 'magnataur'
	| 'elfArcher'
	| 'huntress'
	| 'eliteHuntress'
	| 'amazon'
	| 'scout'
	| 'trollHunter'
	| 'elderTrollHunter'
	| 'siren'
	| 'seaWitch'
	| 'trollWarlock'
	| 'succubus'
	| 'lich'
	| 'tuskarr'
	| 'scavenger'
	| 'goblinSapper'
	| 'assaultTrooper'
	| 'armoredKnight'
	| 'druid'
	| 'wizard'
	| 'warlock'
	| 'supremeWarlock'
	| 'necromancer'
	| 'assassin'
	| 'trollBerserker'
	| 'infernal'
	| 'bloodDemon'
	| 'demonPrince'
	| 'chaosWarrior'
	| 'chaosChampion'
	| 'skeleton'
	| 'vampire'
	| 'ghoul'
	| 'banshee'
	| 'elderBanshee'
	| 'tauren'
	| 'infantry'
	| 'plagueCarrier'
	| 'destroyer'
	| 'defiledDestroyer'
	| 'butcher'
	| 'crusher'
	| 'stormLord'
	| 'dragonTurtle'
	| 'vengeanceAvatar'
	| 'elemental'
	| 'snowQueen'
	| 'ghost'
	| 'vengeanceSpirit'
	| 'murloc'
	| 'murlocChampion'
	| 'murlocGuard'
	| 'murlocAssassin'
	| 'lightKnight'
	| 'warrior'
	| 'shop'
	| 'forge'
	| 'commander'
	| 'chest'
	| 'tower'
	| 'special';

export interface UnitVisualProfile {
	silhouette: SilhouetteKind;
	identityAccent?: string;
}

export const UNIT_VISUAL_PROFILES = {
	h03C: { silhouette: 'warrior' },
	h05C: { silhouette: 'antiAirGun' },
	h0A2: { silhouette: 'heavyGunner' },
	n01P: { silhouette: 'hydra' },
	n00J: { silhouette: 'murlocChampion', identityAccent: '#22d3ee' },
	n00K: { silhouette: 'murlocAssassin', identityAccent: '#22d3ee' },
	n00X: { silhouette: 'warrior' },
	n00Z: { silhouette: 'chaosChampion', identityAccent: '#ef4444' },
	h00W: { silhouette: 'wizard' },
	n00Y: { silhouette: 'elderSwordMaster' },
	n023: { silhouette: 'ranger' },
	u009: { silhouette: 'necromancer', identityAccent: '#cbd5e1' },
	u00D: { silhouette: 'lich', identityAccent: '#cbd5e1' },
	h05H: { silhouette: 'vampire', identityAccent: '#cbd5e1' },
	u007: { silhouette: 'plagueCarrier', identityAccent: '#cbd5e1' },
	o00B: { silhouette: 'kodoCaster' },
	o008: { silhouette: 'kodo' },
	o006: { silhouette: 'kodo' },
	o005: { silhouette: 'warrior', identityAccent: '#65a30d' },
	n01O: { silhouette: 'trapper', identityAccent: '#65a30d' },
	n016: { silhouette: 'magnataur', identityAccent: '#65a30d' },
	n013: { silhouette: 'ancientWendigo' },
	o00A: { silhouette: 'kodoDestroyer' },
	n027: { silhouette: 'defiledDestroyer', identityAccent: '#ef4444' },
	n01E: { silhouette: 'titan' },
	n01B: { silhouette: 'magmaDragon', identityAccent: '#f97316' },
	n01A: { silhouette: 'elemental' },
	e00J: { silhouette: 'druid', identityAccent: '#65a30d' },
	n020: { silhouette: 'assassin' },
	e00A: { silhouette: 'vengeanceAvatar' },
	e003: { silhouette: 'scout', identityAccent: '#65a30d' },
	e004: { silhouette: 'amazon', identityAccent: '#65a30d' },
	z003: { silhouette: 'sergeantFlamethrower', identityAccent: '#f97316' },
	h06R: { silhouette: 'helicopter' },
	n024: { silhouette: 'adamantGolem' },
	h06U: { silhouette: 'miner' },
	h099: { silhouette: 'assaultTank' },
	h06S: { silhouette: 'heavyTank' },
	cg13: { silhouette: 'armadillo' },
	cg15: { silhouette: 'destroyer' },
	cg17: { silhouette: 'rangefinder' },
	cg1a: { silhouette: 'mortar' },
	cg1b: { silhouette: 'assaultTrooper' },
	h03B: { silhouette: 'lightKnight' },
	h016: { silhouette: 'elfArcher', identityAccent: '#65a30d' },
	n005: { silhouette: 'warlock' },
	hmtm: { silhouette: 'mortar' },
	hrif: { silhouette: 'gunner' },
	n00S: { silhouette: 'siren', identityAccent: '#38bdf8' },
	n004: { silhouette: 'seaDragon', identityAccent: '#38bdf8' },
	n007: { silhouette: 'dragonTurtle' },
	n00H: { silhouette: 'wingedSerpent' },
	n002: { silhouette: 'sentinel' },
	n00L: { silhouette: 'bloodDemon', identityAccent: '#ef4444' },
	n008: { silhouette: 'succubus', identityAccent: '#ef4444' },
	n009: { silhouette: 'chaosWarrior', identityAccent: '#ef4444' },
	n001: { silhouette: 'dragon' },
	n000: { silhouette: 'infernal', identityAccent: '#ef4444' },
	h07B: { silhouette: 'sorceress' },
	h00U: { silhouette: 'griffin' },
	n006: { silhouette: 'swordMaster' },
	n022: { silhouette: 'ranger' },
	e005: { silhouette: 'huntress', identityAccent: '#65a30d' },
	n01Y: { silhouette: 'hawkHunter' },
	u005: { silhouette: 'butcher', identityAccent: '#cbd5e1' },
	n00E: { silhouette: 'fleshGolem', identityAccent: '#cbd5e1' },
	h01U: { silhouette: 'vampire', identityAccent: '#cbd5e1' },
	u001: { silhouette: 'banshee', identityAccent: '#cbd5e1' },
	u000: { silhouette: 'ghoul', identityAccent: '#cbd5e1' },
	o009: { silhouette: 'wyvernRider' },
	o007: { silhouette: 'tauren', identityAccent: '#a3e635' },
	o003: { silhouette: 'trollHunter', identityAccent: '#65a30d' },
	o001: { silhouette: 'wyvernRider' },
	n00V: { silhouette: 'trollBerserker', identityAccent: '#65a30d' },
	n012: { silhouette: 'wendigo' },
	n014: { silhouette: 'snowQueen', identityAccent: '#38bdf8' },
	n015: { silhouette: 'trollWarlock', identityAccent: '#65a30d' },
	n011: { silhouette: 'tuskarr', identityAccent: '#65a30d' },
	n010: { silhouette: 'dragon', identityAccent: '#38bdf8' },
	h04I: { silhouette: 'elemental', identityAccent: '#38bdf8' },
	n01G: { silhouette: 'beast', identityAccent: '#92400e' },
	n01F: { silhouette: 'crystalGolem' },
	n01D: { silhouette: 'dragon' },
	n019: { silhouette: 'elemental', identityAccent: '#38bdf8' },
	e007: { silhouette: 'druid', identityAccent: '#65a30d' },
	n01Z: { silhouette: 'assassin' },
	e00B: { silhouette: 'vengeanceSpirit' },
	e002: { silhouette: 'starThrower' },
	e001: { silhouette: 'huntress', identityAccent: '#22c55e' },
	e000: { silhouette: 'faerieDragon', identityAccent: '#c084fc' },
	z002: { silhouette: 'flamethrower', identityAccent: '#f97316' },
	n01T: { silhouette: 'seaWitch', identityAccent: '#38bdf8' },
	n01V: { silhouette: 'warrior' },
	h06Q: { silhouette: 'helicopter' },
	n01X: { silhouette: 'ironGolem' },
	h06T: { silhouette: 'lightTank' },
	cg11: { silhouette: 'scavenger' },
	cg12: { silhouette: 'armoredKnight' },
	cg14: { silhouette: 'crusher' },
	cg16: { silhouette: 'marksman' },
	cg18: { silhouette: 'catapult' },
	cg19: { silhouette: 'glider' },
	hfoo: { silhouette: 'infantry' },
	n003: { silhouette: 'murlocGuard', identityAccent: '#22d3ee' },
	n00A: { silhouette: 'beast' },
	n00B: { silhouette: 'skeleton', identityAccent: '#cbd5e1' },
	o002: { silhouette: 'tauren', identityAccent: '#65a30d' },
	n017: { silhouette: 'wolf' },
	n01I: { silhouette: 'ancientArcher' },
	n00B_u2: { silhouette: 'skeleton', identityAccent: '#cbd5e1' },
	u001_u2: { silhouette: 'elderBanshee', identityAccent: '#cbd5e1' },
	n00E_u2: { silhouette: 'boneGolem', identityAccent: '#cbd5e1' },
	u000_u2: { silhouette: 'ghoul', identityAccent: '#cbd5e1' },
	o002_u2: { silhouette: 'tauren', identityAccent: '#4d7c0f' },
	o003_u2: { silhouette: 'elderTrollHunter', identityAccent: '#65a30d' },
	o009_u2: { silhouette: 'wyvernRider' },
	o001_u2: { silhouette: 'wyvernRider' },
	n00A_u2: { silhouette: 'beast', identityAccent: '#ef4444' },
	n008_u2: { silhouette: 'succubus', identityAccent: '#ef4444' },
	n00L_u2: { silhouette: 'demonPrince', identityAccent: '#ef4444' },
	n001_u2: { silhouette: 'dragon' },
	n000_u2: { silhouette: 'infernal', identityAccent: '#ef4444' },
	n01V_u2: { silhouette: 'goblinSapper', identityAccent: '#65a30d' },
	n01T_u2: { silhouette: 'seaWitch', identityAccent: '#38bdf8' },
	n017_u2: { silhouette: 'furiousWolf' },
	n011_u2: { silhouette: 'tuskarr', identityAccent: '#65a30d' },
	n010_u2: { silhouette: 'dragon', identityAccent: '#7dd3fc' },
	n014_u2: { silhouette: 'snowQueen', identityAccent: '#38bdf8' },
	h00U_u2: { silhouette: 'royalGriffin' },
	n01Y_u2: { silhouette: 'hawkHunter' },
	e005_u2: { silhouette: 'eliteHuntress', identityAccent: '#65a30d' },
	e002_u2: { silhouette: 'starThrower' },
	e000_u2: { silhouette: 'faerieDragon', identityAccent: '#c084fc' },
	n01I_u2: { silhouette: 'scout', identityAccent: '#65a30d' },
	n01G_u2: { silhouette: 'beast' },
	h04I_u2: { silhouette: 'stormLord', identityAccent: '#38bdf8' },
	n003_u2: { silhouette: 'murlocGuard', identityAccent: '#22d3ee' },
	n00H_u2: { silhouette: 'wingedSerpent' },
	n007_u2: { silhouette: 'dragonTurtle' },
	n00S_u2: { silhouette: 'siren', identityAccent: '#38bdf8' },
	hfoo_u2: { silhouette: 'infantry' },
	hmtm_u2: { silhouette: 'heavyMortar' },
	h016_u2: { silhouette: 'elfArcher', identityAccent: '#65a30d' },
	n005_u2: { silhouette: 'supremeWarlock' }
} as const satisfies Record<string, UnitVisualProfile>;

const FLYING_KINDS = new Set<SilhouetteKind>([
	'flyer',
	'aircraft',
	'glider',
	'helicopter',
	'dragon',
	'seaDragon',
	'magmaDragon',
	'faerieDragon',
	'griffin',
	'royalGriffin',
	'wyvernRider',
	'hawkHunter',
	'wingedSerpent'
]);

function structuralFallback(unit: UnitVisualInput): SilhouetteKind {
	if (unit.flying) return 'flyer';
	if (unit.attack_type === 'siege') return 'siege';
	if (unit.attack_type === 'magic') return 'caster';
	if (unit.attack_type === 'pierce' || (unit.range ?? 0) > 200) return 'ranger';
	if (unit.armor_type === 'fort' || unit.armor_type === 'large' || (unit.hp ?? 0) >= 800)
		return 'colossus';
	return 'warrior';
}

interface UnitVisualInput {
	id: string;
	flying?: boolean;
	attack_type?: string;
	range?: number | null;
	armor_type?: string;
	hp?: number;
}

export function getUnitVisualProfile(unit: UnitVisualInput): UnitVisualProfile {
	const registered = (UNIT_VISUAL_PROFILES as Record<string, UnitVisualProfile>)[unit.id];
	return registered ?? { silhouette: structuralFallback(unit) };
}

export function resolveUnitSilhouetteKind(
	unit: UnitDefinition | null = null,
	building: BuildingDefinition | null = null
): SilhouetteKind {
	if (building?.specialType === 'shop') return 'shop';
	if (building?.specialType === 'forge') return 'forge';
	if (building?.specialType === 'commander') return 'commander';
	if (building?.id === 'h008' || building?.specialType === 'treasure') return 'chest';
	if (building?.specialType === 'tower') return 'tower';
	if (
		building?.specialType === 'special' ||
		building?.specialType === 'repair' ||
		building?.specialType === 'recycler'
	) {
		return 'special';
	}
	return unit ? getUnitVisualProfile(unit).silhouette : 'special';
}

export function isFlyingSilhouette(kind: SilhouetteKind): boolean {
	return FLYING_KINDS.has(kind);
}
