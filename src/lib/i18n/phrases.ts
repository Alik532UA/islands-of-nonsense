import { getLocale } from './index';

const CYRILLIC = /[А-Яа-яІіЇїЄєҐґ]/;

/**
 * Translates whole phrases that the code builds in Ukrainian. Numbers stand as `#` in the
 * dictionary, so one entry covers «+20 Деревини» and «+35 Деревини».
 */
export function translatePhrase(dictionary: Record<string, string>, text: string): string | null {
	if (!CYRILLIC.test(text)) return text;
	const numbers = text.match(/\d+/g) ?? [];
	const found = dictionary[text.replace(/\d+/g, '#')];
	if (found === undefined) return null;
	let next = 0;
	return found.replace(/#/g, () => numbers[next++] ?? '');
}

export function phraseTranslator(dictionary: Record<string, string>): (text: string) => string {
	return (text) => (getLocale() === 'en' ? (translatePhrase(dictionary, text) ?? text) : text);
}
