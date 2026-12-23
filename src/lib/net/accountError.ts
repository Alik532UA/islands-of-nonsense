import { t } from '$lib/i18n';
import { logService } from '$lib/services/logService.svelte';
import { classifyNetProblem } from '$lib/utils/netProblem';
import { ERASE_FAILED } from './erase';

const TEXT_BY_CODE: Record<string, string> = {
	'auth/invalid-credential': 'account.error.credentials',
	'auth/invalid-login-credentials': 'account.error.credentials',
	'auth/wrong-password': 'account.error.credentials',
	'auth/user-not-found': 'account.error.credentials',
	'auth/email-already-in-use': 'account.error.inUse',
	'auth/credential-already-in-use': 'account.error.inUse',
	'auth/weak-password': 'account.error.weakPassword',
	'auth/invalid-email': 'account.error.email',
	'auth/missing-email': 'account.error.email',
	'email-required': 'account.error.email',
	'auth/too-many-requests': 'account.error.tooMany',
	'auth/popup-closed-by-user': 'account.error.popup',
	'auth/cancelled-popup-request': 'account.error.popup',
	'auth/popup-blocked': 'account.error.popup',
	'auth/requires-recent-login': 'account.error.reauth',
	'no-user': 'account.error.reauth',
	'password-required': 'account.error.password',
	[ERASE_FAILED]: 'account.auth.eraseFailed'
};

/** A failed account action in the player's language; the raw error goes to the log. */
export function accountErrorText(error: unknown): string {
	const { code, message } = (error ?? {}) as { code?: string; message?: string };
	logService.warn('account', 'account action failed', { code, message });
	const key = TEXT_BY_CODE[code ?? ''] ?? TEXT_BY_CODE[message ?? ''];
	if (key) return t(key);
	const problem = classifyNetProblem(error);
	return problem.kind === 'code' ? t('account.error.other') : problem.message;
}
