import { connect, forget, serverNow } from './firebase';
import { dmThreadId } from './chat';
import { isDenied } from './denied';
import { GAME_ID } from './play';
import { logService } from '$lib/services/logService.svelte';
import { clearLocalProgress } from '$lib/services/matchProgress.svelte';

const DAY_MS = 24 * 60 * 60 * 1000;
/** No daily challenge existed before this day. */
const DAILY_SINCE = '2026-11-01';

/** Message of the error thrown when the data is still there and the account was kept. */
export const ERASE_FAILED = 'erase-failed';

export interface EraseSnapshot {
	uid: string;
	handle?: string | null;
	/** Whether `find/{handle}` exists: it does not for a player hidden from search. */
	findable?: boolean;
	followingUids?: readonly string[];
	followerUids?: readonly string[];
	ownedRooms?: readonly { code: string; gameId?: string }[];
	dailyDates?: readonly string[];
	/** Keys of `users/{uid}/desyncLogs`. */
	desyncLogKeys?: readonly string[];
}

/**
 * Builds an atomic RTDB multi-path deletion map complying with `database.rules.json`.
 */
export function buildErasePatch(snapshot: EraseSnapshot): Record<string, null> {
	const patch: Record<string, null> = {};
	const {
		uid,
		handle,
		findable,
		followingUids = [],
		followerUids = [],
		ownedRooms = [],
		dailyDates = [],
		desyncLogKeys = []
	} = snapshot;

	for (const room of ownedRooms) {
		if (!room.code) continue;
		const gameId = room.gameId || 'castlefight';
		patch[`rooms/${room.code}`] = null;
		patch[`lobby/${gameId}/${room.code}`] = null;
	}

	for (const targetUid of followingUids) {
		if (targetUid && targetUid !== uid) {
			patch[`users/${targetUid}/followers/${uid}`] = null;
		}
	}
	for (const followerUid of followerUids) {
		if (followerUid && followerUid !== uid) {
			patch[`users/${followerUid}/following/${uid}`] = null;
		}
	}

	if (handle) {
		patch[`handles/${handle}`] = null;
		if (findable) patch[`find/${handle}`] = null;
	}

	patch[`leaders/${uid}`] = null;
	patch[`chatCooldowns/${uid}`] = null;
	patch[`presenceGlobal/${uid}`] = null;
	patch[`myRooms/${uid}`] = null;
	patch[`seek/${GAME_ID}/${uid}`] = null;
	for (const date of dailyDates) patch[`daily/${date}/${uid}`] = null;
	for (const key of desyncLogKeys) {
		// `{date}_{room}_{startedAt}`, see `uploadDesyncLog`.
		patch[`desyncLogs/${key.slice(0, 10)}/${key.slice(11)}/${uid}`] = null;
	}
	patch[`users/${uid}`] = null;

	return patch;
}

/** Every UTC day a daily challenge could have been played, including the current one. */
export function dailyChallengeDates(now: number): string[] {
	const dates: string[] = [];
	for (let day = Date.parse(DAILY_SINCE); day <= now + DAY_MS; day += DAY_MS) {
		dates.push(new Date(day).toISOString().slice(0, 10));
	}
	return dates;
}

/** Paths of the player's own messages: in the common chat and in the threads with `peers`. */
async function ownMessagePaths(uid: string, peers: readonly string[]): Promise<string[]> {
	const { db } = await connect();
	const { equalTo, get, orderByChild, query, ref } = await import('firebase/database');
	const common = await get(query(ref(db, 'globalChat'), orderByChild('senderUid'), equalTo(uid)));
	const paths = Object.keys((common.val() as object | null) ?? {}).map((id) => `globalChat/${id}`);
	await Promise.all(
		peers.map(async (peer) => {
			const thread = `dm/${dmThreadId(uid, peer)}/messages`;
			const messages = (await get(ref(db, thread))).val() as Record<
				string,
				{ senderUid?: string }
			> | null;
			for (const [id, message] of Object.entries(messages ?? {})) {
				if (message?.senderUid === uid) paths.push(`${thread}/${id}`);
			}
		})
	);
	return paths;
}

/**
 * Removes the player's messages. Rules published before this code refuse it; then the
 * messages stay, as they always did, and the rest is still erased.
 */
async function eraseMessages(uid: string, peers: readonly string[]): Promise<void> {
	const { db } = await connect();
	const { ref, update } = await import('firebase/database');
	try {
		const paths = await ownMessagePaths(uid, peers);
		if (paths.length > 0) {
			await update(ref(db), Object.fromEntries(paths.map((path) => [path, null])));
		}
	} catch (error) {
		if (!isDenied(error)) throw error;
		logService.warn('account', 'messages not erased: old database rules', {
			reason: String(error)
		});
	}
}

/**
 * Erases all RTDB user records, owned rooms, handles, and local player caches.
 */
export async function eraseMyData(): Promise<boolean> {
	try {
		const { auth, uid, db } = await connect();
		const { get, ref, update } = await import('firebase/database');
		/** A list the live rules do not know yet is an empty one. */
		const keysAt = async (path: string): Promise<string[]> => {
			try {
				const snap = await get(ref(db, path));
				return snap.exists() ? Object.keys(snap.val() as object) : [];
			} catch (error) {
				if (isDenied(error)) return [];
				throw error;
			}
		};
		const [dmPeers, desyncLogKeys] = await Promise.all([
			keysAt(`users/${uid}/dmPeers`),
			keysAt(`users/${uid}/desyncLogs`)
		]);
		const [handleSnap, followingSnap, followersSnap, myRoomsSnap] = await Promise.all([
			get(ref(db, `users/${uid}/profile/handle`)),
			get(ref(db, `users/${uid}/following`)),
			get(ref(db, `users/${uid}/followers`)),
			get(ref(db, `myRooms/${uid}`))
		]);

		const handle = handleSnap.exists() ? String(handleSnap.val()) : null;
		// Hidden from search: there is no row, and the rules refuse to delete a missing one,
		// which would refuse the whole deletion.
		const findable = handle ? (await get(ref(db, `find/${handle}/uid`))).val() === uid : false;
		const followingUids = followingSnap.exists() ? Object.keys(followingSnap.val() as object) : [];
		const followerUids = followersSnap.exists() ? Object.keys(followersSnap.val() as object) : [];
		const roomCodes = myRoomsSnap.exists() ? Object.keys(myRoomsSnap.val() as object) : [];

		const ownedRooms: { code: string; gameId?: string }[] = [];
		for (const code of roomCodes) {
			const infoSnap = await get(ref(db, `rooms/${code}/info`));
			if (infoSnap.exists()) {
				const val = infoSnap.val() as { hostUid?: string; gameId?: string };
				if (val.hostUid === uid) {
					ownedRooms.push({ code, gameId: val.gameId });
				}
			}
		}

		const patch = buildErasePatch({
			uid,
			handle,
			findable,
			followingUids,
			followerUids,
			ownedRooms,
			// Only a linked account can have daily results, and only it may delete them.
			dailyDates: auth.currentUser?.isAnonymous === false ? dailyChallengeDates(serverNow()) : [],
			desyncLogKeys
		});
		// First, because the list of threads is erased with the rest. Threads older than
		// that list can only be guessed from the friends.
		const peers = new Set([...dmPeers, ...followingUids, ...followerUids]);
		peers.delete(uid);
		await eraseMessages(uid, [...peers]);
		await update(ref(db), patch);

		clearLocalProgress();
		return true;
	} catch (error) {
		logService.warn('account', 'erase user data failed', { reason: String(error) });
		return false;
	}
}

/**
 * Re-authenticates if needed, erases user data, deletes Auth account, and restores an anonymous session.
 */
export async function deleteAccount(password?: string): Promise<void> {
	const { auth } = await connect();
	const user = auth.currentUser;
	if (!user) throw new Error('no-user');

	const hasEmailProvider = user.providerData.some((p) => p.providerId === 'password');
	if (!user.isAnonymous && hasEmailProvider && user.email) {
		if (!password) throw new Error('password-required');
		const { EmailAuthProvider, reauthenticateWithCredential } = await import('firebase/auth');
		const cred = EmailAuthProvider.credential(user.email, password);
		await reauthenticateWithCredential(user, cred);
	} else if (!user.isAnonymous) {
		const { GoogleAuthProvider, reauthenticateWithPopup } = await import('firebase/auth');
		await reauthenticateWithPopup(user, new GoogleAuthProvider());
	}

	// Without the account nobody could ever remove what is left, so it goes last.
	if (!(await eraseMyData())) throw new Error(ERASE_FAILED);
	const { deleteUser, signInAnonymously } = await import('firebase/auth');
	await deleteUser(user);
	await signInAnonymously(auth);
	forget();
}
