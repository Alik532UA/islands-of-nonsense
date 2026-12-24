import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { showcaseTextEn } from './showcaseTexts';

const CYRILLIC = /[А-Яа-яІіЇїЄєҐґ]/;
const LITERAL = /'[^'\n]*'|`[^`]*`/g;

const page = (name: string) =>
	readFileSync(resolve(import.meta.dirname, `../../routes/${name}/+page.svelte`), 'utf8')
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(^|\s)\/\/.*$/gm, '');

describe.each(['assets-showcase', 'audio-showcase'])('%s in English', (name) => {
	const source = page(name);

	it('translates every text of the page', () => {
		const left = (source.match(LITERAL) ?? [])
			.map((literal) => literal.slice(1, -1).replace(/\$\{[^}]*\}/g, '7'))
			.filter((text) => CYRILLIC.test(showcaseTextEn(text)));
		expect(left).toEqual([]);
	});

	it('has no bare Ukrainian text in the markup', () => {
		const markup = source.slice(source.lastIndexOf('</script>')).replace(LITERAL, '');
		expect(markup.split('\n').filter((line) => CYRILLIC.test(line))).toEqual([]);
	});
});

it('translates composed texts', () => {
	expect(showcaseTextEn('Замок · Орки')).toBe('Castle · Orcs');
	expect(showcaseTextEn('Робітник Наги #3')).toBe('Worker Naga #3');
	expect(showcaseTextEn('З: Кузня · Спавнить: Fox')).toBe('From: Forge · Spawns: Fox');
});
