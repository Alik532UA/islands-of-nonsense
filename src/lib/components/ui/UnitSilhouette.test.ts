import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import unitsJson from '$lib/data/units.json';
import type { UnitDefinition } from '$lib/engine/types';
import {
	UNIT_VISUAL_PROFILES,
	getUnitVisualProfile,
	resolveUnitSilhouetteKind,
	type SilhouetteKind
} from '$lib/engine/unitVisuals';
import { buildUnitSilhouetteSvg } from './UnitSilhouette.svelte';

const units = unitsJson as UnitDefinition[];
const byId = (id: string): UnitDefinition => {
	const unit = units.find((candidate) => candidate.id === id);
	if (!unit) throw new Error(`Missing unit fixture: ${id}`);
	return unit;
};

describe('UnitSilhouette visual registry', () => {
	it.each<[string, SilhouetteKind]>([
		['n017', 'wolf'],
		['n013', 'ancientWendigo'],
		['n007', 'dragonTurtle'],
		['n01P', 'hydra'],
		['o00B', 'kodoCaster'],
		['n01B', 'magmaDragon'],
		['o009', 'wyvernRider'],
		['o001', 'wyvernRider'],
		['h06R', 'helicopter'],
		['h016', 'elfArcher'],
		['e005', 'huntress'],
		['u000', 'ghoul'],
		['z002', 'flamethrower'],
		['n005', 'warlock'],
		['h04I', 'elemental'],
		['e00B', 'vengeanceSpirit'],
		['n00J', 'murlocChampion'],
		['n01E', 'titan'],
		['h05C', 'antiAirGun'],
		['hmtm', 'mortar'],
		['h099', 'assaultTank']
	])('maps stable unit id %s to %s', (id, expected) => {
		expect(resolveUnitSilhouetteKind(byId(id))).toBe(expected);
	});

	it('has an explicit stable profile for every known unit', () => {
		expect(Object.keys(UNIT_VISUAL_PROFILES)).toHaveLength(units.length);
		expect(units.map((unit) => unit.id).sort()).toEqual(Object.keys(UNIT_VISUAL_PROFILES).sort());
	});

	it('keeps visuals stable when a display name changes', () => {
		const renamed = { ...byId('n017'), name: 'Completely renamed unit' };
		expect(resolveUnitSilhouetteKind(renamed)).toBe('wolf');
		expect(getUnitVisualProfile(renamed)).toEqual(UNIT_VISUAL_PROFILES.n017);
	});

	it('falls back structurally for registered-external units', () => {
		const external = {
			...byId('n017'),
			id: 'custom-flying-unit',
			name: 'Not localized',
			flying: true
		};
		expect(resolveUnitSilhouetteKind(external)).toBe('flyer');
	});

	it('is wired into the in-game selected-unit portrait', () => {
		const portrait = readFileSync(path.resolve('src/lib/components/EntityPortrait.svelte'), 'utf8');
		expect(portrait).toContain(
			"import UnitSilhouette from '$lib/components/ui/UnitSilhouette.svelte';"
		);
		expect(portrait).toContain('<UnitSilhouette unit={unitDefinition}');
	});

	it('serializes every registered silhouette for the Pixi battlefield renderer', () => {
		const serialized = units.map((unit) =>
			buildUnitSilhouetteSvg(
				resolveUnitSilhouetteKind(unit),
				'#2563eb',
				100,
				100,
				1,
				unit.flying ? -1 : 1
			)
		);
		expect(new Set(serialized).size).toBeGreaterThan(90);
		expect(serialized.every((svg) => svg.startsWith('<svg') && svg.includes('<path'))).toBe(true);
	});
});
