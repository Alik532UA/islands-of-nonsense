import type { Database } from 'firebase/database';
import { isDenied } from './denied';
import { serverTime } from './firebase';
import { GAME_ID, RULES_VERSION, publishToLobby, updateLobbyPlayers } from './lobby';
import { buildRoomSlots } from './onlineMatchSetup';
import type { closeRoom, createRoom, joinRoom, leaveRoom } from './rtdbRoom';
import type { LobbyRoom } from './roomTypes';

export type SeekFormat = '1v1' | '2v2' | '3v3' | 'any';

export interface SeekPlayer {
	uid: string;
	name: string;
	country?: string;
	avatar?: string;
}

export interface SeekResult {
	code: string;
	isHost: boolean;
}

export interface SeekDeps {
	createRoom?: typeof createRoom;
	joinRoom?: typeof joinRoom;
	closeRoom?: typeof closeRoom;
	leaveRoom?: typeof leaveRoom;
	publishToLobby?: typeof publishToLobby;
	updateLobbyPlayers?: typeof updateLobbyPlayers;
	waitForPeerRoom?: (
		peerUid: string,
		waitMs: number,
		signal?: AbortSignal
	) => Promise<LobbyRoom | null>;
	now?: () => number | Promise<number>;
}

export interface SeekOptions {
	format?: SeekFormat;
	gameId?: string;
}

const SEEK_WINDOW_MS = 20_000;
const PEER_WAIT_MS = 3_000;

function teamSizeForSeekFormat(format: SeekFormat): 1 | 2 | 3 {
	if (format === '3v3') return 3;
	if (format === '2v2') return 2;
	return 1;
}

/**
 * Builds an RTDB-rule-compliant ticket for `/seek/{gameId}/{uid}`.
 */
export function buildSeekTicket(
	player: SeekPlayer,
	timestampSentinel: object | number,
	format?: SeekFormat
): Record<string, unknown> {
	return {
		uid: player.uid,
		name: player.name,
		...(format ? { format } : {}),
		...(player.country && player.country.length === 2 ? { country: player.country } : {}),
		...(player.avatar ? { avatar: player.avatar } : {}),
		at: timestampSentinel
	};
}

/** Whether a player who wants `format` may be sent to this room. */
function roomFits(room: LobbyRoom, format: SeekFormat): boolean {
	return (
		format === 'any' ||
		(room.modeId === 'standard' && room.maxPlayers === teamSizeForSeekFormat(format) * 2)
	);
}

/**
 * Whether the room this peer is going to open would fit. A ticket without a format comes
 * from an older client or older rules: its room is checked when it appears.
 */
function peerFits(peerFormat: SeekFormat | undefined, format: SeekFormat): boolean {
	return (
		format === 'any' ||
		!peerFormat ||
		teamSizeForSeekFormat(peerFormat) === teamSizeForSeekFormat(format)
	);
}

function findJoinableLobbyRoom(
	raw: Record<string, LobbyRoom> | null,
	myUid: string,
	now: number,
	format: SeekFormat
): LobbyRoom | null {
	if (!raw) return null;
	const candidates = Object.values(raw)
		.filter(
			(r) =>
				r &&
				r.hostUid !== myUid &&
				r.players < r.maxPlayers &&
				r.rulesVersion === RULES_VERSION &&
				roomFits(r, format) &&
				now - (r.createdAt ?? 0) < 120_000
		)
		.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
	return candidates[0] ?? null;
}

/**
 * Quick matchmaking seek compatible with `database.rules.json`:
 * Supports 1v1, 2v2, 3v3 or 'any' open room format.
 */
export async function seekMatch(
	db: Database,
	player: SeekPlayer,
	signal?: AbortSignal,
	deps: SeekDeps = {},
	options: SeekOptions = {}
): Promise<SeekResult> {
	const format: SeekFormat = options.format ?? '1v1';
	const targetGameId = options.gameId || GAME_ID;
	const teamSize = teamSizeForSeekFormat(format);
	const dbModule = await import('firebase/database');
	const {
		ref,
		get,
		set,
		remove,
		onValue,
		onDisconnect,
		serverTimestamp,
		query,
		orderByChild,
		limitToLast
	} = dbModule;

	const doCreateRoom = deps.createRoom ?? (await import('./rtdbRoom')).createRoom;
	const doJoinRoom = deps.joinRoom ?? (await import('./rtdbRoom')).joinRoom;
	const doCloseRoom = deps.closeRoom ?? (await import('./rtdbRoom')).closeRoom;
	const doLeaveRoom = deps.leaveRoom ?? (await import('./rtdbRoom')).leaveRoom;
	const doPublish = deps.publishToLobby ?? publishToLobby;
	const doUpdatePlayers = deps.updateLobbyPlayers ?? updateLobbyPlayers;
	const nowFn = deps.now ?? serverTime;

	const throwIfCancelled = () => {
		if (signal?.aborted) throw new Error('Search cancelled');
	};
	const join = async (room: LobbyRoom, team?: 'east'): Promise<SeekResult> => {
		await doJoinRoom(room.code, {
			name: player.name,
			role: 'player',
			country: player.country,
			avatar: player.avatar,
			...(team ? { team } : {})
		});
		await doUpdatePlayers(db, room.code, room.players + 1, targetGameId).catch(() => {});
		if (signal?.aborted) {
			// Cancelled while joining: give the seat back. The count goes first, because only
			// a member may change it.
			await doUpdatePlayers(db, room.code, room.players, targetGameId).catch(() => {});
			await doLeaveRoom(room.code);
			throwIfCancelled();
		}
		return { code: room.code, isHost: false };
	};

	throwIfCancelled();

	const lobbyRef = query(
		ref(db, `lobby/${targetGameId}`),
		orderByChild('createdAt'),
		limitToLast(30)
	);
	const lobbySnap = await get(lobbyRef);
	if (lobbySnap.exists()) {
		const open = findJoinableLobbyRoom(
			lobbySnap.val() as Record<string, LobbyRoom>,
			player.uid,
			await nowFn(),
			format
		);
		throwIfCancelled();
		if (open) return join(open);
	}

	throwIfCancelled();

	const queueRef = query(ref(db, `seek/${targetGameId}`), orderByChild('at'), limitToLast(30));
	const myTicketRef = ref(db, `seek/${targetGameId}/${player.uid}`);
	try {
		await set(myTicketRef, buildSeekTicket(player, serverTimestamp(), format));
	} catch (error) {
		if (!isDenied(error)) throw error;
		// Rules published before the format was added refuse the unknown field.
		await set(myTicketRef, buildSeekTicket(player, serverTimestamp()));
	}
	const disconnect = onDisconnect(myTicketRef);
	void disconnect.remove();

	const cleanupTicket = async () => {
		await remove(myTicketRef).catch(() => {});
		await disconnect.cancel().catch(() => {});
	};

	const abortListener = () => {
		void cleanupTicket();
	};
	signal?.addEventListener('abort', abortListener, { once: true });

	try {
		if (signal?.aborted) {
			// Cancelled while the ticket was being written: the listener came too late.
			await cleanupTicket();
			throwIfCancelled();
		}
		const queueSnap = await get(queueRef);
		const now = await nowFn();
		let peerUid: string | null = null;
		if (queueSnap.exists()) {
			const raw = queueSnap.val() as Record<
				string,
				{ uid: string; at?: number; format?: SeekFormat }
			>;
			for (const ticket of Object.values(raw)) {
				if (
					ticket &&
					ticket.uid !== player.uid &&
					now - (ticket.at ?? 0) < SEEK_WINDOW_MS &&
					peerFits(ticket.format, format)
				) {
					peerUid = ticket.uid;
					break;
				}
			}
		}

		// If peer exists and peer has lexicographically smaller UID, subscribe to lobby updates for their room
		if (peerUid && player.uid > peerUid) {
			const findMatchingRoom = (raw: Record<string, LobbyRoom> | null): LobbyRoom | null => {
				if (!raw) return null;
				return (
					Object.values(raw).find(
						(r) =>
							r &&
							r.hostUid === peerUid &&
							r.rulesVersion === RULES_VERSION &&
							r.players < r.maxPlayers &&
							roomFits(r, format)
					) ?? null
				);
			};

			const matchRoom = deps.waitForPeerRoom
				? await deps.waitForPeerRoom(peerUid, PEER_WAIT_MS, signal)
				: await new Promise<LobbyRoom | null>((resolve, reject) => {
						let settled = false;
						let unsub: () => void = () => {};
						const finish = (room: LobbyRoom | null, err?: Error) => {
							if (settled) return;
							settled = true;
							clearTimeout(timer);
							signal?.removeEventListener('abort', onAbort);
							unsub();
							if (err) reject(err);
							else resolve(room);
						};
						const onAbort = () => finish(null, new Error('Search cancelled'));
						const timer = setTimeout(() => finish(null), PEER_WAIT_MS);
						if (signal?.aborted) {
							onAbort();
							return;
						}
						signal?.addEventListener('abort', onAbort, { once: true });
						unsub = onValue(
							lobbyRef,
							(snap) => {
								const found = snap.exists()
									? findMatchingRoom(snap.val() as Record<string, LobbyRoom>)
									: null;
								if (found) finish(found);
							},
							() => finish(null)
						);
					});

			if (matchRoom) {
				await cleanupTicket();
				throwIfCancelled();
				return await join(matchRoom, 'east');
			}
		}

		throwIfCancelled();

		const seed = Math.floor(Math.random() * 1_000_000);
		const slots = buildRoomSlots(teamSize, teamSize);
		const roomCode = await doCreateRoom({
			gameId: targetGameId,
			rulesVersion: RULES_VERSION,
			seed,
			config: {
				modeId: 'standard',
				teamSize,
				teamSizeWest: teamSize,
				teamSizeEast: teamSize,
				slots,
				targetWins: 2
			},
			name: player.name,
			country: player.country,
			avatar: player.avatar,
			team: 'west',
			autoStart: teamSize === 1
		});

		try {
			throwIfCancelled();
			await doPublish(db, {
				code: roomCode,
				hostUid: player.uid,
				hostName: player.name,
				hostCountry: player.country,
				hostAvatar: player.avatar,
				gameId: targetGameId,
				rulesVersion: RULES_VERSION,
				players: 1,
				maxPlayers: teamSize * 2,
				modeId: 'standard'
			});
			await cleanupTicket();
			throwIfCancelled();
		} catch (error) {
			// Nobody is going to enter this room.
			await doCloseRoom(roomCode).catch(() => {});
			throw error;
		}
		return { code: roomCode, isHost: true };
	} finally {
		signal?.removeEventListener('abort', abortListener);
	}
}
