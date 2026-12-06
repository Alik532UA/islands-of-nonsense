import type { Simulation } from '$lib/engine/simulation';
import { t } from '$lib/i18n';
import { logService } from '$lib/services/logService.svelte';
import type { DesyncRecoveryStatus, MatchSync } from './matchSync';
import { uploadDesyncLog } from './desyncLogs';
import { createOnlineSimulation } from './onlineMatchSetup';
import type { Member, Move, RoomInfo } from './roomTypes';

export interface OnlineDesyncRecoveryStatus extends DesyncRecoveryStatus {
	offendingPlayers: { uid: string; name: string; slot: number | null }[];
	offlinePlayers: { uid: string; name: string; slot: number | null }[];
}

export interface OnlineBattleSessionCallbacks {
	sim: Simulation;
	onSimInitialized: (
		nextSim: Simulation,
		info: {
			localSlot: number;
			localTeam: 'west' | 'east';
			cameraX: number;
			cameraY: number;
			isSpectator: boolean;
			isPlaying: boolean;
		}
	) => void;
	onSimResynced?: (nextSim: Simulation) => void;
	onHostChange: (isHost: boolean) => void;
	onPeerStatusChange: (status: { peerOnline: boolean; notice?: string | null }) => void;
	onPeerPing: (rtt: number) => void;
	onDesync: (tick: number) => void;
	onDesyncPauseChange?: (paused: boolean, failed: boolean) => void;
	onDesyncRecoveryChange?: (status: OnlineDesyncRecoveryStatus) => void;
	onGone: (reason: string) => void;
	onCommandApplied: (move: Move) => void;
	onMatchStarted: (
		nextSim: Simulation,
		localSlot: number,
		isSpectator: boolean,
		localTeam: 'west' | 'east'
	) => void;
	onErrorNotice: (message: string) => void;
}

export interface OnlineBattleSession {
	readonly matchSync: MatchSync;
	readonly localTeam: 'west' | 'east';
	readonly localSlot: number;
	readonly isSpectator: boolean;
	readonly isPlaying: boolean;
	readonly isCountdownCoordinator: boolean;
	getTargetTick: () => number | null;
	getCountdownRemainingSec: () => number | null;
	getSyncDiagnosticLog: () => string;
	dispose: () => void;
}

/**
 * Picks which active player coordinates countdown auto-finalization (`SET_RACE` + `RESUME`).
 * Falls back to the lowest-order player if the room host is sitting in spectators.
 */
export function selectCountdownCoordinatorUid(
	members: readonly Member[],
	hostUid: string
): string | null {
	const players = members.filter((m) => m.role === 'player').sort((a, b) => a.order - b.order);
	if (players.some((m) => m.uid === hostUid)) return hostUid;
	return players[0]?.uid ?? null;
}

/**
 * Only enter the in-game race selection countdown once the room itself has transitioned to `'playing'`.
 */
export function shouldStartOnlineCountdown(
	roomStatus: RoomInfo['status'] | undefined,
	sim: Pick<Simulation, 'allPlayers'>
): boolean {
	return roomStatus === 'playing' && sim.allPlayers.some((p) => !p.isBot && p.pendingRacePick);
}

/**
 * Picks the deterministic next-in-line online player (lowest join `order`)
 * eligible to claim room lead if the current host disconnects.
 */
export function selectAutoHandoverUid(
	members: readonly Member[],
	onlineUids: readonly string[],
	hostUid: string
): string | null {
	if (!hostUid || onlineUids.includes(hostUid)) return null;
	const onlineSet = new Set(onlineUids);
	const candidate = members
		.filter((m) => m.role === 'player' && onlineSet.has(m.uid))
		.sort((a, b) => a.order - b.order)[0];
	return candidate?.uid ?? null;
}

/**
 * Starts and manages an online RTDB + MatchSync battle session cleanly outside UI components.
 */
export async function startOnlineBattleSession(
	roomCode: string,
	isHostHint: boolean,
	callbacks: OnlineBattleSessionCallbacks
): Promise<OnlineBattleSession | null> {
	let stopPresenceTrack: (() => void) | null = null;
	let stopPresenceWatch: (() => void) | null = null;
	let stopRoomWatch: (() => void) | null = null;
	let heartbeatDelayTimer: ReturnType<typeof setTimeout> | null = null;
	let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;
	let sync: MatchSync | null = null;

	try {
		const { liveNet } = await import('$lib/net/roomNet');
		const { MatchSync: MS } = await import('$lib/net/matchSync');
		const uid = await liveNet.me();

		// Wait briefly for OnlineRoomHUD to finish joinRoom before reading moves under RTDB membership rules
		let roomInfo = await liveNet.peekRoom(roomCode);
		let members = (await liveNet.peekMembers(roomCode)) ?? [];
		for (let waitTry = 0; waitTry < 15 && !members.some((m) => m.uid === uid); waitTry++) {
			await new Promise((resolveWait) => setTimeout(resolveWait, 100));
			members = (await liveNet.peekMembers(roomCode)) ?? [];
			if (!roomInfo) {
				roomInfo = await liveNet.peekRoom(roomCode);
			}
		}

		let activeSim = callbacks.sim;
		const onlineInit = roomInfo ? createOnlineSimulation(roomInfo, members, uid) : null;
		let localTeam: 'west' | 'east' = onlineInit?.localTeam ?? (isHostHint ? 'west' : 'east');
		let localSlot = onlineInit?.localSlot ?? (localTeam === 'east' ? 2 : 1);
		let isSpectator = !members.some((m) => m.uid === uid && m.role === 'player');

		if (onlineInit) {
			activeSim = onlineInit.sim;
			callbacks.onSimInitialized(activeSim, {
				localSlot,
				localTeam,
				cameraX: isSpectator ? 3600 : localTeam === 'east' ? 5600 : 1600,
				cameraY: 1200,
				isSpectator,
				isPlaying: roomInfo?.status === 'playing'
			});
		}

		const transport = await liveNet.roomTransport(roomCode);
		let onlineStarted = Boolean(roomInfo?.status === 'playing');
		let latestRoomInfo: RoomInfo | null = roomInfo;
		let latestMembers: Member[] = members;
		let memberPeerOnline = false;
		let presencePeerOnline = false;
		let handoverInFlight = false;
		let currentDesyncNotice: string | null = null;
		let desyncUploadCount = 0;
		let lastUploadedDesyncTick = -1;
		const initialAwaitingPick = activeSim.allPlayers.some((p) => !p.isBot && p.pendingRacePick);
		let countdownAnchorServerMs: number | null =
			roomInfo?.status === 'playing' && initialAwaitingPick
				? (roomInfo.startedAt ?? Date.now())
				: null;
		let epochAnchorServerMs: number | null =
			roomInfo?.status === 'playing' &&
			!initialAwaitingPick &&
			typeof roomInfo?.startedAt === 'number'
				? roomInfo.startedAt
				: null;
		let pausedAtServerMs: number | null = null;
		let recoveryClockAnchored = false;

		const getTargetTickInternal = (): number | null => {
			if (!onlineStarted || epochAnchorServerMs === null) return null;
			if (pausedAtServerMs !== null) {
				return activeSim.tick;
			}
			const elapsedMs = Math.max(0, transport.now() - epochAnchorServerMs);
			return Math.floor((elapsedMs / 1000) * 60);
		};

		const publishPeerOnline = () => {
			const peerOnline = presencePeerOnline || memberPeerOnline;
			if (peerOnline) {
				callbacks.onPeerStatusChange({ peerOnline: true, notice: currentDesyncNotice });
			} else if (onlineStarted && !currentDesyncNotice) {
				callbacks.onPeerStatusChange({
					peerOnline: false,
					notice: t('online.hud.opponentOffline')
				});
			} else {
				callbacks.onPeerStatusChange({ peerOnline: false });
			}
		};

		// Subscribe BEFORE MatchSync so 'playing' simulation re-initialization always runs
		// prior to MatchSync processing any initial match moves/RESUME in the same snapshot.
		stopRoomWatch = transport.watch((snap) => {
			latestRoomInfo = snap.info;
			latestMembers = snap.members;
			callbacks.onHostChange(snap.info.hostUid === uid);
			if (snap.info.status === 'playing' && !onlineStarted) {
				onlineStarted = true;
				isSpectator = !snap.members.some((m) => m.uid === uid && m.role === 'player');
				const fresh = createOnlineSimulation(snap.info, snap.members, uid);
				localTeam = fresh.localTeam;
				localSlot = fresh.localSlot;
				activeSim = fresh.sim;
				const awaitingPick = activeSim.allPlayers.some((p) => !p.isBot && p.pendingRacePick);
				const startedMs =
					typeof snap.info.startedAt === 'number' ? snap.info.startedAt : transport.now();
				if (awaitingPick) {
					countdownAnchorServerMs = startedMs;
					epochAnchorServerMs = null;
					pausedAtServerMs = null;
				} else {
					countdownAnchorServerMs = null;
					epochAnchorServerMs = startedMs;
					pausedAtServerMs = null;
				}
				sync?.setLocalIdentity(localTeam, localSlot);
				sync?.setRosterSlots(fresh.uidToSlot);
				sync?.setSimulation(activeSim);
				callbacks.onMatchStarted(activeSim, fresh.localSlot, isSpectator, fresh.localTeam);
			}
		});

		callbacks.onHostChange(Boolean(roomInfo?.hostUid === uid));
		sync = new MS({
			sim: activeSim,
			transport,
			localUid: uid,
			localTeam,
			localSlot,
			uidToSlot: onlineInit?.uidToSlot,
			commandLeadTicks: 24,
			adaptiveLead: true,
			minCommandLeadTicks: 20,
			maxCommandLeadTicks: 42,
			getTargetTick: getTargetTickInternal,
			getRecoveryCoordinatorUid: () => latestRoomInfo?.hostUid ?? null,
			createResyncSimulation: () =>
				latestRoomInfo ? createOnlineSimulation(latestRoomInfo, latestMembers, uid).sim : null,
			onSimResynced: (nextSim) => {
				activeSim = nextSim;
				if (!sync?.isPausedForDesync) {
					currentDesyncNotice = null;
				}
				publishPeerOnline();
				callbacks.onSimResynced?.(nextSim);
			},
			onPeerStatusChange: (status) => {
				memberPeerOnline = status.online;
				publishPeerOnline();
			},
			onPeerPing: ({ rtt }) => {
				callbacks.onPeerPing(rtt);
			},
			onDesync: ({ tick, localChecksum, remoteChecksum }) => {
				currentDesyncNotice = `Розсинхронізація на тіку ${tick} · пауза до повної синхронізації`;
				logService.warn('network', 'Simulation checksum mismatch', { tick });
				callbacks.onDesync(tick);
				if (desyncUploadCount < 3 && tick !== lastUploadedDesyncTick && sync) {
					desyncUploadCount++;
					lastUploadedDesyncTick = tick;
					const digest = sync.getHistoryDigest();
					const localMember = latestMembers.find((m) => m.uid === uid);
					const targetTick = getTargetTickInternal();
					const membersSummary = latestMembers.map((m) => ({
						uid: m.uid.slice(0, 8),
						name: m.name,
						role: m.role,
						team: m.team ?? null,
						slot: m.slot ?? null,
						race: m.race ?? null,
						order: m.order
					}));
					const fullLog = [
						`=== ONLINE DESYNC DIAGNOSTIC LOG ===`,
						`purpose=Forensic log for finding & fixing online lockstep desync (compare both players' logs: historyHash, seqs, workers, buildings, raw)`,
						`date=${new Date().toISOString()} room=${roomCode} isHostHint=${isHostHint} isSpectator=${isSpectator}`,
						`seed=${latestRoomInfo?.seed ?? 'none'} status=${latestRoomInfo?.status ?? 'none'} startedAt=${latestRoomInfo?.startedAt ?? 'none'}`,
						`epochAnchor=${epochAnchorServerMs} pausedAt=${pausedAtServerMs} targetTick=${targetTick} simTick=${activeSim.tick}`,
						`config=${JSON.stringify(latestRoomInfo?.config ?? null)}`,
						`roster=${JSON.stringify(latestRoomInfo?.roster ?? null)}`,
						`members=${JSON.stringify(membersSummary)}`,
						sync.getForensicLog()
					].join('\n');
					void uploadDesyncLog({
						roomCode,
						startedAt: latestRoomInfo?.startedAt ?? null,
						playerName: localMember?.name ?? uid.slice(0, 8),
						tick,
						localChecksum,
						remoteChecksum,
						historyHash: digest.hash,
						historyCount: digest.count,
						log: fullLog
					});
				}
			},
			onDesyncPauseChange: (paused, failed) => {
				if (paused) {
					if (pausedAtServerMs === null) {
						pausedAtServerMs = transport.now();
					}
					currentDesyncNotice = failed
						? 'Не вдалося автоматично синхронізувати'
						: 'Розсинхронізація · пауза до повної синхронізації';
					publishPeerOnline();
				} else {
					if (sync?.isLocalSpectatorRecovery) {
						pausedAtServerMs = null;
						recoveryClockAnchored = false;
					}
					currentDesyncNotice = null;
					publishPeerOnline();
				}
				callbacks.onDesyncPauseChange?.(paused, failed);
			},
			onDesyncRecoveryChange: (status) => {
				const describePlayer = (playerUid: string) => {
					const member = latestMembers.find((item) => item.uid === playerUid);
					const rosterEntry = latestRoomInfo?.roster?.find((item) => item.uid === playerUid);
					return {
						uid: playerUid,
						name: member?.name ?? rosterEntry?.name ?? playerUid.slice(0, 8),
						slot: member?.slot ?? rosterEntry?.slot ?? null
					};
				};
				callbacks.onDesyncRecoveryChange?.({
					...status,
					offendingPlayers: status.offendingUids.map(describePlayer),
					offlinePlayers: status.offlineUids.map(describePlayer)
				});
			},
			onGone: (reason) => {
				disposed = true;
				if (heartbeatDelayTimer) {
					clearTimeout(heartbeatDelayTimer);
					heartbeatDelayTimer = null;
				}
				if (heartbeatTimer) {
					clearTimeout(heartbeatTimer);
					heartbeatTimer = null;
				}
				callbacks.onGone(reason);
			},
			onCommandApplied: (move) => {
				const moveAt = typeof move.at === 'number' ? move.at : transport.now();
				if (move.type === 'RESYNC_BEGIN') {
					if (!recoveryClockAnchored) {
						pausedAtServerMs = moveAt;
						recoveryClockAnchored = true;
					}
				} else if (move.type === 'PAUSE') {
					if (pausedAtServerMs === null) {
						pausedAtServerMs = moveAt;
					}
				} else if (move.type === 'RESUME' || move.type === 'RESYNC_RESUME') {
					recoveryClockAnchored = false;
					if (pausedAtServerMs !== null && epochAnchorServerMs !== null) {
						epochAnchorServerMs += Math.max(0, moveAt - pausedAtServerMs);
						pausedAtServerMs = null;
					} else if (epochAnchorServerMs === null) {
						epochAnchorServerMs = moveAt;
						countdownAnchorServerMs = null;
						pausedAtServerMs = null;
					}
				} else if (move.type === 'NEXT_ROUND' || move.type === 'RESTART_MATCH') {
					epochAnchorServerMs = moveAt;
					countdownAnchorServerMs = null;
					pausedAtServerMs = null;
					recoveryClockAnchored = false;
				}
				callbacks.onCommandApplied(move);
			}
		});

		stopPresenceTrack = await liveNet.trackPresence(roomCode);
		stopPresenceWatch = await liveNet.watchPresence(roomCode, (onlineUids) => {
			sync?.setOnlinePlayers(onlineUids);
			presencePeerOnline = onlineUids.some((id) => id !== uid);
			publishPeerOnline();

			if (
				latestRoomInfo &&
				onlineUids.includes(uid) &&
				!handoverInFlight &&
				transport.takeLead &&
				selectAutoHandoverUid(latestMembers, onlineUids, latestRoomInfo.hostUid) === uid
			) {
				handoverInFlight = true;
				void transport
					.takeLead({
						seq: (sync?.getAppliedSeq() ?? 0) + 1,
						by: uid,
						type: 'lead',
						payload: { from: latestRoomInfo.hostUid }
					})
					.catch(() => false)
					.finally(() => {
						handoverInFlight = false;
					});
			}
		});

		const sendBeatIfActive = () => {
			if (
				sync &&
				activeSim.isRunning &&
				!isSpectator &&
				onlineStarted &&
				latestRoomInfo?.status === 'playing'
			) {
				void sync.sendHeartbeat();
			}
		};
		// Stagger heartbeat phase across slots + per-client jitter so peers/tabs never phase-lock on identical seqs
		const scheduleNextHeartbeat = () => {
			if (disposed) return;
			const nextDelayMs = 20_000 + Math.floor(Math.random() * 3_000);
			heartbeatTimer = setTimeout(() => {
				sendBeatIfActive();
				scheduleNextHeartbeat();
			}, nextDelayMs);
		};
		const heartbeatOffsetMs =
			((Math.max(1, localSlot) - 1) % 7) * 1700 + Math.floor(Math.random() * 900);
		heartbeatDelayTimer = setTimeout(() => {
			sendBeatIfActive();
			scheduleNextHeartbeat();
		}, heartbeatOffsetMs);

		const createdSync = sync;
		return {
			matchSync: createdSync,
			get localTeam() {
				return localTeam;
			},
			get localSlot() {
				return localSlot;
			},
			get isSpectator() {
				return isSpectator;
			},
			get isPlaying() {
				return onlineStarted && latestRoomInfo?.status === 'playing';
			},
			get isCountdownCoordinator() {
				if (!latestRoomInfo) return isHostHint;
				return selectCountdownCoordinatorUid(latestMembers, latestRoomInfo.hostUid) === uid;
			},
			getTargetTick: getTargetTickInternal,
			getCountdownRemainingSec() {
				if (countdownAnchorServerMs === null || epochAnchorServerMs !== null) return null;
				const elapsedSec = Math.floor(
					Math.max(0, transport.now() - countdownAnchorServerMs) / 1000
				);
				return Math.max(0, 15 - elapsedSec);
			},
			getSyncDiagnosticLog() {
				const targetTick = getTargetTickInternal();
				const membersSummary = latestMembers.map((m) => ({
					uid: m.uid.slice(0, 8),
					name: m.name,
					role: m.role,
					team: m.team ?? null,
					slot: m.slot ?? null,
					race: m.race ?? null,
					order: m.order
				}));
				return [
					`=== ONLINE DESYNC DIAGNOSTIC LOG ===`,
					`purpose=Forensic log for finding & fixing online lockstep desync (compare both players' logs: historyHash, seqs, workers, buildings, raw)`,
					`date=${new Date().toISOString()} room=${roomCode} isHostHint=${isHostHint} isSpectator=${isSpectator}`,
					`seed=${latestRoomInfo?.seed ?? 'none'} status=${latestRoomInfo?.status ?? 'none'} startedAt=${latestRoomInfo?.startedAt ?? 'none'}`,
					`epochAnchor=${epochAnchorServerMs} pausedAt=${pausedAtServerMs} targetTick=${targetTick} simTick=${activeSim.tick}`,
					`config=${JSON.stringify(latestRoomInfo?.config ?? null)}`,
					`roster=${JSON.stringify(latestRoomInfo?.roster ?? null)}`,
					`members=${JSON.stringify(membersSummary)}`,
					createdSync.getForensicLog()
				].join('\n');
			},
			dispose() {
				disposed = true;
				stopPresenceTrack?.();
				stopPresenceTrack = null;
				stopPresenceWatch?.();
				stopPresenceWatch = null;
				stopRoomWatch?.();
				stopRoomWatch = null;
				if (heartbeatDelayTimer) {
					clearTimeout(heartbeatDelayTimer);
					heartbeatDelayTimer = null;
				}
				if (heartbeatTimer) {
					clearTimeout(heartbeatTimer);
					heartbeatTimer = null;
				}
				createdSync.dispose();
			}
		};
	} catch (err) {
		disposed = true;
		stopPresenceTrack?.();
		stopPresenceWatch?.();
		stopRoomWatch?.();
		if (heartbeatDelayTimer) clearTimeout(heartbeatDelayTimer);
		if (heartbeatTimer) clearTimeout(heartbeatTimer);
		sync?.dispose();

		logService.warn('network', 'Failed to connect room match sync', { err: String(err) });
		try {
			const { probeNetProblem } = await import('$lib/utils/netProblem');
			const problem = await probeNetProblem(err);
			callbacks.onErrorNotice(problem.title);
		} catch {
			callbacks.onErrorNotice('Помилка мережевого з’єднання');
		}
		return null;
	}
}
