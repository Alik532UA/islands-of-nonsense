import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILDINGS_MAP, UNITS_MAP } from '$lib/engine/gameData';
import { RACE_ABILITIES } from '$lib/engine/raceAbilities';
import { SPECIAL_BUILDING_SPECS } from '$lib/engine/specialBuildings';
import { localizeBattleText } from './battleTexts';
import { localizeEntityName } from './entityNames';

const CYRILLIC = /[А-Яа-яІіЇїЄєҐґ]/;
const engine = resolve(import.meta.dirname, '../engine');

/** The first argument of every `addFloatingText(...)` call in the source. */
function floatingTextArguments(source: string): string[] {
	return [...source.matchAll(/(?<!public )addFloatingText\(/g)].map((call) => {
		const start = call.index + call[0].length;
		let quote = '';
		let depth = 0;
		let end = start;
		for (; end < source.length; end++) {
			const char = source[end];
			if (quote) {
				if (char === quote) quote = '';
			} else if (/['"`]/.test(char)) quote = char;
			else if ('([{'.includes(char)) depth++;
			else if (')]}'.includes(char)) depth--;
			else if (char === ',' && depth === 0) break;
		}
		return source.slice(start, end);
	});
}

const sample = (expression: string) =>
	expression.includes('ability.nameUk')
		? 'Знамено'
		: expression.includes('nameUk')
			? 'Тралл'
			: expression.includes('cmd.name')
				? 'Юра'
				: expression.includes('item.name')
					? 'Золотий Сир'
					: expression.includes('building.name')
						? 'Кузня'
						: expression === 'tag'
							? 'Знесено'
							: '7';

describe('battle texts in English', () => {
	it('translates every text the simulation shows over the field', () => {
		const texts = readdirSync(engine)
			.filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
			.flatMap((file) => floatingTextArguments(readFileSync(resolve(engine, file), 'utf8')))
			.flatMap((argument) => argument.match(/'[^']*'|`[^`]*`/g) ?? [])
			.map((literal) =>
				literal.slice(1, -1).replace(/\$\{([^}]+)\}/g, (_all, expression) => sample(expression))
			);
		expect(texts.length).toBeGreaterThan(100);
		const left = texts.filter((text) => CYRILLIC.test(localizeBattleText(text, 'en')));
		expect(left).toEqual([]);
	});

	it('keeps numbers and names in place', () => {
		expect(localizeBattleText('+35 Деревини', 'en')).toBe('+35 Lumber');
		expect(localizeBattleText('Ліміт споруд (3/4)!', 'en')).toBe('Building limit (3/4)!');
		expect(localizeBattleText('Підібрано: Золотий Сир', 'en')).toMatch(/^Picked up: Gold/);
		expect(localizeBattleText('Командир: Юра (5%)', 'en')).toBe('Commander: Yura (5%)');
		expect(localizeBattleText('+35 Деревини', 'uk')).toBe('+35 Деревини');
	});

	it('knows the labels of special buildings and race abilities', () => {
		const labels = Object.values(SPECIAL_BUILDING_SPECS).flatMap((spec) => [
			spec.periodicStrike?.labelUk ?? '',
			spec.periodicSupport?.labelUk ?? ''
		]);
		const abilities = Object.values(RACE_ABILITIES).map((ability) => `${ability.nameUk}!`);
		const left = [...labels, ...abilities].filter((text) =>
			CYRILLIC.test(localizeBattleText(text, 'en'))
		);
		expect(left).toEqual([]);
	});

	it('has an English name for every building and unit', () => {
		const left = [...BUILDINGS_MAP.values(), ...UNITS_MAP.values()]
			.map((item) => localizeEntityName(item.name, 'en'))
			.filter((name) => CYRILLIC.test(name));
		expect(left).toEqual([]);
	});
});
