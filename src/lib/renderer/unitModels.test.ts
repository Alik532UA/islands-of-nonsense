import { describe, it, expect, vi } from 'vitest';
import type { Graphics } from 'pixi.js';
import unitsJson from '../data/units.json';
import type { Unit } from '../engine/types';
import { UNIT_VISUAL_SPECS, getUnitVisualSpec, renderUniqueUnitModel } from './unitModels';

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

	it('uses stable id profiles for the visually ambiguous examples', () => {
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

	it('renders the identity silhouette in the Pixi battlefield path when DOM is available', () => {
		const svg = vi.fn();
		const graphics = { svg } as unknown as Graphics;
		const unit = {
			instanceId: 'u-n017',
			defId: 'n017',
			name: 'Renamed display label',
			team: 'west',
			lane: 'top',
			x: 100,
			y: 100,
			prevX: 100,
			prevY: 100,
			hp: 400,
			maxHp: 400,
			armor: 2,
			armorType: 'medium',
			attackType: 'normal',
			damageMin: 10,
			damageMax: 14,
			damageBonusPct: 0,
			armorBonus: 0,
			attackCooldown: 1,
			cooldownTimer: 0,
			range: 90,
			speed: 220,
			flying: false,
			currentTargetId: null,
			targetX: 100,
			targetY: 100,
			size: 16,
			state: 'WALKING',
			buffs: []
		} satisfies Unit;

		vi.stubGlobal('document', {});
		try {
			renderUniqueUnitModel(graphics, unit, 0x2563eb, false, 100, 1, 0, 1, (hex) => hex);
		} finally {
			vi.unstubAllGlobals();
		}

		expect(svg).toHaveBeenCalledOnce();
		expect(svg.mock.calls[0][0]).toContain('translate(100 100)');
	});
});
