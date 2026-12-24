import { connect } from './firebase';
import { isDenied } from './denied';
import { inMessageTurn } from './messagePace';
import { logService } from '$lib/services/logService.svelte';

export type ChatKind = 'text' | 'emote' | 'system';

export interface ChatEntry {
	id: string;
	senderUid: string;
	senderName: string;
	senderAvatar?: string;
	kind?: ChatKind;
	emote?: string;
	text: string;
	at: number;
	/** The author has no saved profile: nothing stands behind the name. */
	guest?: boolean;
}

export const QUICK_EMOTES = ['🔥', '⚔️', '🛡️', '👑', '😂', '😮', 'GG', 'GL HF'] as const;

export function dmThreadId(uidA: string, uidB: string): string {
	return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}

export function formatChatTime(at?: number): string {
	return at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}

export async function sendGlobalChatMessage(
	senderName: string,
	text: string,
	options: { avatar?: string; kind?: ChatKind; emote?: string } = {}
): Promise<boolean> {
	const cleanText = text.trim().slice(0, 200);
	if (!cleanText) return false;

	try {
		const { uid, db } = await connect();
		const { push, ref, serverTimestamp, update } = await import('firebase/database');
		const msgKey = push(ref(db, 'globalChat')).key;
		if (!msgKey) return false;

		const stamp = serverTimestamp();
		const patch = {
			[`globalChat/${msgKey}`]: {
				senderUid: uid,
				senderName: senderName.slice(0, 48),
				...(options.avatar ? { senderAvatar: options.avatar } : {}),
				...(options.kind ? { kind: options.kind } : {}),
				...(options.emote ? { emote: options.emote.slice(0, 16) } : {}),
				text: cleanText,
				at: stamp
			},
			[`chatCooldowns/${uid}`]: stamp
		};
		await inMessageTurn(() => update(ref(db), patch));
		return true;
	} catch (error) {
		if (!isDenied(error)) {
			logService.warn('chat', 'Global chat write failed', { reason: String(error) });
		}
		return false;
	}
}

type Signature = Pick<ChatEntry, 'senderName' | 'senderAvatar'>;

/**
 * The name in a message is whatever its author typed. An account is shown by its profile
 * instead, so nobody can sign as somebody else.
 */
function signWithProfiles(
	readProfile: (uid: string) => Promise<Signature | null>
): (list: ChatEntry[]) => Promise<ChatEntry[]> {
	const known = new Map<string, Promise<Signature | null>>();
	return (list) =>
		Promise.all(
			list.map(async (entry) => {
				let found = known.get(entry.senderUid);
				if (!found) {
					found = readProfile(entry.senderUid);
					known.set(entry.senderUid, found);
				}
				try {
					const profile = await found;
					return profile ? { ...entry, ...profile } : { ...entry, guest: true };
				} catch {
					// Unknown is not a guest: keep the message as it is and ask again next time.
					known.delete(entry.senderUid);
					return entry;
				}
			})
		);
}

export async function subscribeGlobalChat(
	onMessages: (messages: ChatEntry[]) => void
): Promise<() => void> {
	try {
		const { db } = await connect();
		const { get, limitToLast, onValue, query, ref } = await import('firebase/database');
		const sign = signWithProfiles(async (uid) => {
			const profile = (await get(ref(db, `users/${uid}/profile`))).val() as {
				name: string;
				avatar?: string;
			} | null;
			return profile && { senderName: profile.name, senderAvatar: profile.avatar };
		});
		const q = query(ref(db, 'globalChat'), limitToLast(40));
		let latest = 0;
		return onValue(q, (snap) => {
			const turn = ++latest;
			if (!snap.exists()) {
				onMessages([]);
				return;
			}
			const list: ChatEntry[] = [];
			snap.forEach((child) => {
				if (!child.key) return;
				const val = child.val() as Omit<ChatEntry, 'id'>;
				list.push({ id: child.key, ...val });
			});
			list.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
			void sign(list).then((signed) => {
				if (turn === latest) onMessages(signed);
			});
		});
	} catch {
		return () => {};
	}
}

export async function sendDmMessage(
	peerUid: string,
	senderName: string,
	text: string,
	senderAvatar?: string
): Promise<boolean> {
	const cleanText = text.trim().slice(0, 200);
	if (!cleanText || !peerUid) return false;

	try {
		const { uid, db } = await connect();
		if (peerUid === uid) return false;
		const threadId = dmThreadId(uid, peerUid);
		const { push, ref, serverTimestamp, set, update } = await import('firebase/database');
		// Threads cannot be listed, so account deletion finds them here. Not awaited: rules
		// that do not know this node yet refuse it, and the message must still go.
		void set(ref(db, `users/${uid}/dmPeers/${peerUid}`), true).catch(() => {});
		const msgKey = push(ref(db, `dm/${threadId}/messages`)).key;
		if (!msgKey) return false;
		const stamp = serverTimestamp();
		const patch = {
			[`dm/${threadId}/messages/${msgKey}`]: {
				senderUid: uid,
				senderName: senderName.slice(0, 48),
				...(senderAvatar ? { senderAvatar } : {}),
				text: cleanText,
				at: stamp
			},
			[`chatCooldowns/${uid}`]: stamp
		};
		await inMessageTurn(() => update(ref(db), patch));
		return true;
	} catch (error) {
		logService.warn('chat', 'DM write failed', { reason: String(error) });
		return false;
	}
}

export async function subscribeDmThread(
	peerUid: string,
	onMessages: (messages: ChatEntry[]) => void
): Promise<() => void> {
	try {
		const { uid, db } = await connect();
		if (!peerUid || peerUid === uid) return () => {};
		const threadId = dmThreadId(uid, peerUid);
		const { limitToLast, onValue, query, ref } = await import('firebase/database');
		const q = query(ref(db, `dm/${threadId}/messages`), limitToLast(50));
		return onValue(q, (snap) => {
			if (!snap.exists()) {
				onMessages([]);
				return;
			}
			const list: ChatEntry[] = [];
			snap.forEach((child) => {
				if (!child.key) return;
				const val = child.val() as Omit<ChatEntry, 'id'>;
				list.push({ id: child.key, ...val });
			});
			list.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
			onMessages(list);
		});
	} catch {
		return () => {};
	}
}
