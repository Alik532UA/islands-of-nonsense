/**
 * Локалізація Castle Fight Web (LANGUAGE-POLICY-v10 & I18N-v10).
 * Підтримуються українська (uk) та англійська (en).
 */
import { uk } from './uk.ts';
import { en } from './en.ts';

export type Locale = 'uk' | 'en';

export const translations = { uk, en } as const;

export type TranslationKey = keyof (typeof translations)['uk'];

let currentLocale: Locale = 'uk';
let reactiveLocaleGetter: (() => Locale) | null = null;
let reactiveLocaleSetter: ((loc: Locale) => void) | null = null;

/**
 * Links pure i18n lookups to a reactive Svelte $state container in settings.svelte.ts
 * without importing Svelte runes into raw Node scripts (e.g. check:i18n).
 */
export function bindReactiveLocale(getter: () => Locale, setter: (loc: Locale) => void): void {
	reactiveLocaleGetter = getter;
	reactiveLocaleSetter = setter;
	setter(currentLocale);
}

export function setLocale(loc: Locale): void {
	currentLocale = loc;
	reactiveLocaleSetter?.(loc);
	if (typeof document !== 'undefined') {
		document.documentElement.lang = loc;
	}
}

export function getLocale(): Locale {
	return reactiveLocaleGetter ? reactiveLocaleGetter() : currentLocale;
}

/** For content that carries both languages itself instead of a dictionary key. */
export function localized(uk: string, en: string): string {
	return getLocale() === 'en' ? en : uk;
}

export function localName(item: { nameUk: string; nameEn: string }): string {
	return localized(item.nameUk, item.nameEn);
}

export function t(
	key: string,
	paramsOrLocale?: Record<string, string | number> | Locale,
	localeOverride?: Locale
): string {
	const activeLocale = reactiveLocaleGetter ? reactiveLocaleGetter() : currentLocale;
	const locale: Locale =
		typeof paramsOrLocale === 'string' ? paramsOrLocale : (localeOverride ?? activeLocale);
	const params =
		typeof paramsOrLocale === 'object' && paramsOrLocale !== null ? paramsOrLocale : undefined;

	const dict = (translations[locale] || translations.uk) as Record<string, string>;
	let text = dict[key] || (translations.uk as Record<string, string>)[key] || key;
	if (params) {
		for (const [k, v] of Object.entries(params)) {
			text = text.replaceAll(`{${k}}`, String(v));
		}
	}
	return text;
}
