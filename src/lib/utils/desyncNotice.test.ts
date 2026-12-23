import { afterEach, expect, it } from 'vitest';
import { setLocale, t, type Locale } from '$lib/i18n';
import { isDesyncNotice } from './desyncNotice';

afterEach(() => setLocale('uk'));

it.each<Locale>(['uk', 'en'])('recognises a desync notice in %s', (locale) => {
	setLocale(locale);
	expect(isDesyncNotice(t('arena.desyncWarn', { tick: 40 }))).toBe(true);
	expect(isDesyncNotice(t('arena.desyncPausedAt', { tick: 40 }))).toBe(true);
	expect(isDesyncNotice(t('arena.desyncPaused'))).toBe(true);
	expect(isDesyncNotice(t('online.hud.opponentOffline'))).toBe(false);
	expect(isDesyncNotice(null)).toBe(false);
});
