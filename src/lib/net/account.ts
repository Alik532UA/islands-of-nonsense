import { connect, forget } from './firebase';
import { logService } from '$lib/services/logService.svelte';

export interface Profile {
	uid: string;
	name: string;
	handle: string;
	country?: string;
	avatar?: string;
}

export type AccountState = 'anonymous' | 'linked';

export async function accountState(): Promise<AccountState> {
	const { auth } = await connect();
	const user = auth.currentUser;
	return user && !user.isAnonymous ? 'linked' : 'anonymous';
}

export async function currentUserInfo(): Promise<{
	uid: string;
	email?: string | null;
	isAnonymous: boolean;
}> {
	const { auth, uid } = await connect();
	return {
		uid,
		email: auth.currentUser?.email,
		isAnonymous: auth.currentUser?.isAnonymous ?? true
	};
}

export async function linkEmail(email: string, password: string): Promise<void> {
	const { auth } = await connect();
	const user = auth.currentUser;
	if (!user) throw new Error('no-user');

	const { EmailAuthProvider, linkWithCredential } = await import('firebase/auth');
	const credential = EmailAuthProvider.credential(email, password);
	await linkWithCredential(user, credential);
	await user.getIdToken(true);
}

export async function signInEmail(email: string, password: string): Promise<void> {
	const { auth } = await connect();
	const { signInWithEmailAndPassword } = await import('firebase/auth');
	await signInWithEmailAndPassword(auth, email, password);
	forget();
}

export async function signInGoogle(): Promise<void> {
	const { auth } = await connect();
	const user = auth.currentUser;
	const { GoogleAuthProvider, linkWithPopup, signInWithCredential, signInWithPopup } =
		await import('firebase/auth');

	const provider = new GoogleAuthProvider();
	if (!user) {
		await signInWithPopup(auth, provider);
		return;
	}

	try {
		await linkWithPopup(user, provider);
		await user.getIdToken(true);
	} catch (error) {
		const code = (error as { code?: string }).code ?? '';
		if (code !== 'auth/credential-already-in-use') throw error;

		const credential = GoogleAuthProvider.credentialFromError(
			error as Parameters<typeof GoogleAuthProvider.credentialFromError>[0]
		);
		if (!credential) throw error;
		await signInWithCredential(auth, credential);
		forget();
	}
}

export async function signOut(): Promise<void> {
	const { auth } = await connect();
	const { signOut: leave } = await import('firebase/auth');
	await leave(auth);
	// The next connect() opens a guest session; doing it here could fail after the account is left.
	forget();
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
	const { auth } = await connect();
	const user = auth.currentUser;
	if (!user || !user.email) throw new Error('no-email-account');
	const { EmailAuthProvider, reauthenticateWithCredential, updatePassword } =
		await import('firebase/auth');
	const cred = EmailAuthProvider.credential(user.email, currentPassword);
	await reauthenticateWithCredential(user, cred);
	await updatePassword(user, newPassword);
}

export async function resetPassword(email: string): Promise<void> {
	const clean = email.trim();
	if (!clean) throw new Error('email-required');
	const { auth } = await connect();
	const { sendPasswordResetEmail } = await import('firebase/auth');
	await sendPasswordResetEmail(auth, clean);
}

export async function handleFree(handle: string): Promise<boolean> {
	if (!handle) return false;
	try {
		const { uid, db } = await connect();
		const { get, ref } = await import('firebase/database');
		const owner = (await get(ref(db, `handles/${handle}`))).val();
		if (owner === null || owner === uid) return true;
		const named = (await get(ref(db, `users/${owner}/profile/handle`))).val();
		return named !== handle;
	} catch (error) {
		logService.warn('network', 'handle check failed', { reason: String(error) });
		return false;
	}
}

/** Own profile. `null` means exactly "none saved yet"; a failed read throws. */
export async function readProfile(): Promise<Profile | null> {
	const { uid, db } = await connect();
	const { get, ref } = await import('firebase/database');
	const snap = await get(ref(db, `users/${uid}/profile`));
	if (!snap.exists()) return null;
	return { uid, ...(snap.val() as Omit<Profile, 'uid'>) };
}

/** For places that only need a name to show: a failed read is just no profile. */
export async function readProfileOrNull(): Promise<Profile | null> {
	try {
		return await readProfile();
	} catch (error) {
		logService.warn('network', 'read profile failed', { reason: String(error) });
		return null;
	}
}

export async function saveProfile(profile: Profile): Promise<boolean> {
	try {
		const { uid, db } = await connect();
		const { get, ref, set, update } = await import('firebase/database');
		const prevHandleSnap = await get(ref(db, `users/${uid}/profile/handle`));
		const prevHandle = prevHandleSnap.exists() ? String(prevHandleSnap.val()) : null;
		const privacySnap = await get(ref(db, `users/${uid}/privacy/search`));
		const searchable = privacySnap.exists() ? privacySnap.val() !== false : true;

		const updates: Record<string, unknown> = {
			[`users/${uid}/profile`]: {
				name: profile.name,
				handle: profile.handle,
				...(profile.country ? { country: profile.country } : {}),
				...(profile.avatar ? { avatar: profile.avatar } : {})
			},
			[`handles/${profile.handle}`]: uid,
			[`find/${profile.handle}`]: searchable
				? {
						uid,
						name: profile.name,
						handle: profile.handle,
						...(profile.country ? { country: profile.country } : {}),
						...(profile.avatar ? { avatar: profile.avatar } : {}),
						search: true
					}
				: null
		};
		if (prevHandle && prevHandle !== profile.handle) {
			updates[`find/${prevHandle}`] = null;
		}

		// The search row is only accepted for a handle that already belongs to the player, so a
		// new one is claimed first: in the same write the rules still see it as nobody's.
		if (prevHandle !== profile.handle) await set(ref(db, `handles/${profile.handle}`), uid);
		await update(ref(db), updates);
		return true;
	} catch (error) {
		logService.warn('network', 'save profile failed', { reason: String(error) });
		return false;
	}
}

export async function saveName(name: string): Promise<void> {
	const { uid, db } = await connect();
	const { ref, set } = await import('firebase/database');
	await set(ref(db, `users/${uid}/profile/name`), name);
}

export async function saveAvatar(avatar: string): Promise<void> {
	const { uid, db } = await connect();
	const { ref, set } = await import('firebase/database');
	await set(ref(db, `users/${uid}/profile/avatar`), avatar);
}
