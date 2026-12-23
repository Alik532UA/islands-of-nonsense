import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from './en';

const CYRILLIC = /[А-Яа-яІіЇїЄєҐґ]/;
const root = resolve(import.meta.dirname, '../..');

/**
 * Text outside the dictionary is Ukrainian in the English interface too. These places keep
 * it on purpose or still wait for a translation; a new file must not join them.
 */
const NOT_CHECKED = [
	// Both languages side by side, or a choice by locale
	/^lib\/i18n\//,
	/^lib\/(beta|components\/beta)\//,
	/^routes\/beta-test-checklists\//,
	/^lib\/config\/(playerName|rewards)\.ts$/,
	/^lib\/components\/(CombatMatrixTooltip|CommandCard|EntityInspectDetails|PauseMenuModal|RadialMenu|SettingsModal)\.svelte$/,
	/^routes\/\+layout\.svelte$/,
	// Race and unit names used as keys, patterns or a word filter
	/^lib\/components\/(ArenaQuickDocks|BattleArena|MatchConfigModal|ui\/UnitSilhouette)\.svelte$/,
	/^lib\/services\/(audio|chatModeration\.svelte|settings\.svelte)\.ts$/,
	/^lib\/ltd\/ui\/LtdArenaView\.svelte$/,
	// Game content, translated by entityNames.ts or not translated yet
	/^lib\/(engine|renderer)\//,
	/^lib\/ltd\/(data|engine|renderer)\//,
	/^lib\/components\/(EntityPortrait|GuideModal|ShowcaseMinimap)\.svelte$/,
	/^routes\/(assets|audio)-showcase\//
];

function withoutComments(source: string): string {
	return source
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(^|\s)\/\/.*$/gm, '');
}

describe('English interface', () => {
	it('has no Cyrillic in the English dictionary except the name of the language', () => {
		const found = Object.entries(en).filter(([, text]) => CYRILLIC.test(text));
		expect(found.map(([key]) => key)).toEqual(['settings.langUk']);
	});

	it('takes its text from the dictionary, not from the code', () => {
		const found = readdirSync(root, { recursive: true, encoding: 'utf8' })
			.map((file) => file.replaceAll('\\', '/'))
			.filter((file) => /\.(svelte|ts)$/.test(file) && !/\.(test|bench)\.ts$/.test(file))
			.filter((file) => !NOT_CHECKED.some((pattern) => pattern.test(file)))
			.flatMap((file) =>
				withoutComments(readFileSync(resolve(root, file), 'utf8'))
					.split('\n')
					.filter((line) => CYRILLIC.test(line))
					.map((line) => `${file}: ${line.trim()}`)
			);
		expect(found).toEqual([]);
	});
});
