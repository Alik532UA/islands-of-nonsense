import { afterEach, expect, it, vi } from 'vitest';
import { setLocale } from '$lib/i18n';

vi.mock('./firebase', () => ({ connect: async () => ({}), forget: () => {} }));

import { accountErrorText } from './accountError';
import { ERASE_FAILED } from './erase';

afterEach(() => setLocale('uk'));

it('explains a failure in the chosen language and never shows the raw text', () => {
	const wrong = Object.assign(new Error('Firebase: Error (auth/invalid-credential).'), {
		code: 'auth/invalid-credential'
	});
	expect(accountErrorText(wrong)).toBe('Невірна пошта або пароль.');
	setLocale('en');
	expect(accountErrorText(wrong)).toBe('Wrong email or password.');
	expect(accountErrorText(new Error(ERASE_FAILED))).toContain('could not be erased');
	expect(accountErrorText(new Error('auth/network-request-failed'))).toContain('connection');
	expect(accountErrorText(new Error('Firebase: something new'))).toBe(
		'The action could not be completed. Try again.'
	);
});
