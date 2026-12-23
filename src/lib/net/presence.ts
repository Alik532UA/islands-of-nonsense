import type { Database } from 'firebase/database';
import { connect } from './firebase';
import { logService } from '$lib/services/logService.svelte';

/**
 * How many holders keep each presence node. The lobby and the battle hold the same node,
 * and the one that leaves first must not take the player offline.
 */
const holders = new Map<string, number>();

/**
 * Manages player presence in a match room. The returned cleanup removes the node: rules
 * let nobody take over a room whose host is still marked as online.
 */
export function keepPresence(db: Database, roomCode: string, uid: string): () => void {
	const path = `rooms/${roomCode}/presence/${uid}`;
	let cancelled = false;
	let release = () => {};

	void import('firebase/database').then(
		({ ref, onValue, set, remove, onDisconnect, serverTimestamp }) => {
			if (cancelled) return;
			const node = ref(db, path);
			const failed = (error: unknown) =>
				logService.warn('network', 'room presence not updated', { reason: String(error) });

			holders.set(path, (holders.get(path) ?? 0) + 1);
			const unsubscribe = onValue(ref(db, '.info/connected'), (snap) => {
				if (snap.val() !== true) return;
				onDisconnect(node).remove().catch(failed);
				set(node, { online: true, lastSeen: serverTimestamp() }).catch(failed);
			});

			release = () => {
				unsubscribe();
				const left = (holders.get(path) ?? 1) - 1;
				if (left > 0) {
					holders.set(path, left);
					return;
				}
				holders.delete(path);
				onDisconnect(node).cancel().catch(failed);
				remove(node).catch(failed);
			};
		}
	);

	return () => {
		if (cancelled) return;
		cancelled = true;
		release();
	};
}

export async function trackPresence(code: string): Promise<() => void> {
	const { uid, db } = await connect();
	return keepPresence(db, code, uid);
}

export async function watchPresence(
	code: string,
	onChange: (online: string[]) => void
): Promise<() => void> {
	const { db } = await connect();
	const { ref, onValue } = await import('firebase/database');
	return onValue(ref(db, `rooms/${code}/presence`), (snap) => {
		const val = snap.val() as Record<string, { online?: boolean }> | null;
		if (!val) {
			onChange([]);
			return;
		}
		const onlineUids = Object.entries(val)
			.filter(([, data]) => data?.online === true)
			.map(([uid]) => uid);
		onChange(onlineUids);
	});
}
