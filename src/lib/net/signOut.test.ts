import { expect, it, vi } from 'vitest';

const { auth, forget, leave, signInAnonymously } = vi.hoisted(() => ({
	auth: {},
	forget: vi.fn(),
	leave: vi.fn(async () => {}),
	signInAnonymously: vi.fn(async () => {
		throw new Error('auth/network-request-failed');
	})
}));

vi.mock('./firebase', () => ({ connect: async () => ({ uid: 'me', db: {}, auth }), forget }));
vi.mock('firebase/auth', () => ({ signOut: leave, signInAnonymously }));

import { signOut } from './account';

it('drops the old session even when a guest session cannot be opened', async () => {
	await signOut();
	expect(leave).toHaveBeenCalledWith(auth);
	expect(forget).toHaveBeenCalledOnce();
});
