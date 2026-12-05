import { describe, it, expect } from 'vitest';
import unitsJson from '../data/units.json';
import { UNIT_VISUAL_SPECS, getUnitVisualSpec } from './unitModels';

describe('UNIT-MODELS-UNIQUENESS: Every unit has a unique 2.5D visual model without repetitions', () => {
	it('covers 100% of units in units.json', () => {
		const rawList = Array.isArray(unitsJson)
			? (unitsJson as Array<{ id: string }>)
			: Object.values(unitsJson as unknown as Record<string, { id: string }>);
		const allUnitIds = rawList.map((u) => u.id);
		expect(allUnitIds.length).toBeGreaterThanOrEqual(100);
		expect(Object.keys(UNIT_VISUAL_SPECS).length).toBe(allUnitIds.length);
		for (const id of allUnitIds) {
			expect(UNIT_VISUAL_SPECS[id]).toBeDefined();
		}
	});

	it('assigns a strictly unique visual signature to every unit (zero duplicates)', () => {
		const seen = new Map<string, string[]>();
		for (const [defId, spec] of Object.entries(UNIT_VISUAL_SPECS)) {
			const list = seen.get(spec.signature) ?? [];
			list.push(defId);
			seen.set(spec.signature, list);
		}
		const duplicates = [...seen.entries()].filter(([, ids]) => ids.length > 1);
		expect(duplicates).toEqual([]);
	});

	it('resolves unique specs via getUnitVisualSpec(unit)', () => {
		const sampleA = getUnitVisualSpec({
			defId: 'h03C',
			name: 'Паладин',
			flying: false,
			attackType: 'hero',
			armorType: 'large',
			maxHp: 1030,
			range: 100
		});
		const sampleB = getUnitVisualSpec({
			defId: 'e001',
			name: 'Мисливиця',
			flying: false,
			attackType: 'pierce',
			armorType: 'medium',
			maxHp: 545,
			range: 800
		});
		expect(sampleA.signature).not.toBe(sampleB.signature);
	});

	it('uses name-specific silhouettes for the visually ambiguous examples', () => {
		const byName = (name: string) => {
			const definition = unitsJson.find((unit) => unit.name === name);
			expect(definition).toBeDefined();
			return definition ? UNIT_VISUAL_SPECS[definition.id] : undefined;
		};

		const skeleton = byName('Скелет-воїн');
		expect(skeleton?.headgear).toBe('skull');
		expect(skeleton?.accentHex).toBe(0xcbd5e1);

		const trollHunter = byName('Троль-мисливець');
		expect(trollHunter?.archetype).toBe('ranger');
		expect(trollHunter?.weapon).toBe('longbow');

		const trollBerserker = byName('Троль-Берсерк');
		expect(trollBerserker?.archetype).toBe('warrior');
		expect(trollBerserker?.weapon).toBe('twin_axe');

		const infernal = byName('Інфернал');
		expect(infernal?.archetype).toBe('colossus');
		expect(infernal?.accentHex).toBe(0xef4444);
	});
});
