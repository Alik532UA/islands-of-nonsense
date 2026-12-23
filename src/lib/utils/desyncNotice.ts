import { t } from '$lib/i18n';

const DESYNC_KEYS = [
	'arena.desyncWarn',
	'arena.desyncPausedAt',
	'arena.desyncPaused',
	'arena.desyncFailed'
] as const;

/** Whether the network notice on screen is about a desync, in whichever language it is shown. */
export function isDesyncNotice(notice: string | null | undefined): boolean {
	if (!notice) return false;
	return DESYNC_KEYS.some((key) => notice.startsWith(t(key).split('{')[0]));
}
