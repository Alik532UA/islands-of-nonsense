<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import GameSelect from '$lib/components/ui/GameSelect.svelte';
	import Avatar from '$lib/components/ui/Avatar.svelte';
	import Flag from '$lib/components/ui/Flag.svelte';
	import { resolveRoomMemberAvatars } from '$lib/utils/roomAvatars';
	import { chatModeration } from '$lib/services/chatModeration.svelte';
	import DmDrawer from '$lib/components/chat/DmDrawer.svelte';
	import PublicProfileModal from '$lib/components/account/PublicProfileModal.svelte';
	import {
		followUser,
		loadSocialLists,
		sendRoomInvite,
		sortFriendsForInvite,
		startPrivacyPresence,
		unfollowUser,
		watchGlobalPresence,
		type SocialUser
	} from '$lib/net/social';
	import { readProfileOrNull, type Profile } from '$lib/net/account';
	import { toast } from '$lib/controllers/toast.svelte';
	import RoomShareModal from '$lib/components/online/RoomShareModal.svelte';
	import ColorPaletteModal from '$lib/components/online/ColorPaletteModal.svelte';
	import { connect } from '$lib/net/firebase';
	import { liveNet } from '$lib/net/roomNet';
	import { probeNetProblem } from '$lib/utils/netProblem';
	import { removeFromLobby, updateLobbyMatchState, updateLobbyPlayers } from '$lib/net/lobby';
	import { getHumanClaimedColorIds, getMemberContentionInfo } from '$lib/net/colorLottery';
	import {
		countOpenHumanCapacity,
		getSlotKey,
		getSlotNumber,
		normalizeRoomSlots,
		pickFirstAvailableSeat,
		resolveSeatConflicts
	} from '$lib/net/onlineMatchSetup';
	import {
		MAX_ROOM_SPECTATORS,
		canJoinAsSpectator,
		normalizeSpectatorMode,
		type Member,
		type RoomConfig,
		type RoomInfo,
		type RoomSlotKey,
		type RoomSlotKind,
		type RoomSlotSetting,
		type RoomTransport
	} from '$lib/net/roomTypes';
	import { ALL_PLAYER_COLORS } from '$lib/engine/types';
	import { GAME_MODES } from '$lib/engine/gameModes';
	import { PLAYABLE_RACES, formatRaceName } from '$lib/engine/gameData';
	import { PlayerIdentity } from '$lib/controllers/playerIdentity.svelte';
	import { settings } from '$lib/services/settings.svelte';
	import { getLocale, localName, t } from '$lib/i18n';
	import { localizeRaceName } from '$lib/i18n/entityNames';
	import OnlineConfigModal from './OnlineConfigModal.svelte';
	import OnlineRoomChatBox, { type OnlineChatMessage } from './OnlineRoomChatBox.svelte';
	import OnlineSpectatorsPanel from './OnlineSpectatorsPanel.svelte';
	import { logService } from '$lib/services/logService.svelte';
	import OnlineHudPill from './OnlineHudPill.svelte';
	import { computeSlotOccupants, computeTeamActiveCounts } from './onlineLobbyHelpers';

	interface Props {
		roomCode: string;
		isHost: boolean;
	}

	let { roomCode, isHost }: Props = $props();

	let transport = $state<RoomTransport | null>(null);
	let roomInfo = $state<RoomInfo | null>(null);
	let members = $state<Member[]>([]);
	let onlineUids = $state<string[]>([]);
	let maxMoveSeq = $state(0);
	let localUid = $state<string | null>(null);
	let copied = $state(false);
	let starting = $state(false);
	let claimingHost = $state(false);
	let chatOpen = $state(false);
	let chatInput = $state('');
	let messages = $state<OnlineChatMessage[]>([]);
	let seenChatCount = $state(0);
	let floatingEmote = $state<{ senderName: string; emote: string } | null>(null);
	let dmPeer = $state<{ uid: string; name: string; avatar?: string } | null>(null);
	let inspectMemberUid = $state<string | null>(null);
	let inviteOpen = $state(false);
	let shareOpen = $state(false);
	let shareUrl = $derived(
		typeof window !== 'undefined'
			? `${window.location.origin}${resolve('/online')}?room=${roomCode}`
			: `?room=${roomCode}`
	);
	let myFriends = $state<SocialUser[]>([]);
	let myMutualFriends = $state<SocialUser[]>([]);
	let onlineSocialUids = $state<Set<string>>(new Set());
	let inviteFriends = $derived(sortFriendsForInvite(myMutualFriends, myFriends, onlineSocialUids));
	let myProfile = $state<Profile | null>(null);
	let emoteTimer: ReturnType<typeof setTimeout> | null = null;
	let roomError = $state<string | null>(null);
	let hasSeenSelfMember = $state(false);
	let leavingIntentional = $state(false);
	let isConfigModalOpen = $state(false);
	let paletteTarget = $state<{
		slotKey: RoomSlotKey;
		isBot: boolean;
		currentColorId?: number;
	} | null>(null);

	const identity = new PlayerIdentity();

	let isLobby = $derived(roomInfo?.status === 'lobby');
	let isPlaying = $derived(roomInfo?.status === 'playing');
	let isEffectiveHost = $derived(Boolean(roomInfo ? roomInfo.hostUid === localUid : isHost));
	let hostOnline = $derived(roomInfo ? onlineUids.includes(roomInfo.hostUid) : true);
	let canClaimHost = $derived(
		!isEffectiveHost &&
			Boolean(roomInfo) &&
			!hostOnline &&
			members.some((m) => m.uid === localUid && m.role === 'player')
	);
	let peerOnlineCount = $derived(onlineUids.filter((id) => id !== localUid).length);
	let localMember = $derived(members.find((m) => m.uid === localUid) ?? null);
	let isLocalSpectator = $derived(localMember?.role === 'spectator');
	let spectatorMode = $derived(normalizeSpectatorMode(roomInfo?.config?.spectatorMode));
	let spectatorsList = $derived(
		members.filter((m) => m.role === 'spectator').sort((a, b) => a.order - b.order)
	);
	let openHumanCapacity = $derived(countOpenHumanCapacity(roomInfo?.config));
	let canSwitchToSpectator = $derived(
		Boolean(
			isLobby &&
			localMember &&
			localMember.role === 'player' &&
			spectatorMode !== 'none' &&
			spectatorsList.length < MAX_ROOM_SPECTATORS
		)
	);
	let canSwitchToPlayer = $derived(
		Boolean(
			isLobby &&
			isLocalSpectator &&
			members.filter((m) => m.role === 'player').length < openHumanCapacity
		)
	);
	let roomSlots = $derived(normalizeRoomSlots(roomInfo?.config));
	let slotOccupants = $derived(computeSlotOccupants(members, roomSlots));
	let teamActiveCounts = $derived(computeTeamActiveCounts(slotOccupants, roomSlots));
	let seatConflicts = $derived(resolveSeatConflicts(members, roomInfo?.config));
	let canStartMatch = $derived(
		teamActiveCounts.west > 0 && teamActiveCounts.east > 0 && seatConflicts.size === 0
	);
	let activeSlotCount = $derived(teamActiveCounts.west + teamActiveCounts.east);
	let bannedRacesList = $derived(
		Array.isArray(roomInfo?.config?.bannedRaces) ? roomInfo.config.bannedRaces : []
	);
	let availablePlayableRaces = $derived(
		PLAYABLE_RACES.filter(
			(r) => !bannedRacesList.includes(r) && !bannedRacesList.includes(formatRaceName(r))
		)
	);
	let humanClaimedColorIds = $derived(getHumanClaimedColorIds(members));
	let resolvedAvatars = $derived(resolveRoomMemberAvatars(members));
	/** The seat list knows who wrote it; the name inside a message is whatever its author typed. */
	function chatName(message: Pick<OnlineChatMessage, 'senderUid' | 'senderName'>): string {
		return members.find((m) => m.uid === message.senderUid)?.name ?? message.senderName;
	}
	let visibleMessages = $derived(
		messages
			.filter((m) => {
				if (chatModeration.isMuted(m.senderUid)) return false;
				if (isPlaying && !isLocalSpectator && m.channel === 'spectator') return false;
				return true;
			})
			.map((m) => ({ ...m, senderName: chatName(m) }))
	);
	let unreadChatCount = $derived(
		chatOpen ? 0 : Math.max(0, visibleMessages.length - seenChatCount)
	);

	$effect(() => {
		if (chatOpen) {
			seenChatCount = visibleMessages.length;
		}
	});

	onMount(() => {
		let stopPresence = () => {};
		let stopGlobalPresence = () => {};
		let stopWatchGlobalPresence = () => {};
		let stopWatchPresence = () => {};
		let stopBeat = () => {};
		let stopWatchRoom = () => {};
		let stopChat = () => {};
		let initChatTimer: ReturnType<typeof setTimeout> | null = null;
		let active = true;

		void identity.load(settings.locale);

		void (async () => {
			try {
				const { auth, db, uid } = await connect();
				if (!active) return;
				localUid = uid;
				if (!auth.currentUser?.isAnonymous) {
					void readProfileOrNull().then((p) => {
						if (!active) return;
						myProfile = p;
						void startPrivacyPresence({
							name: p?.name || identity.value || t('online.defaultPlayerName'),
							handle: p?.handle,
							country: p?.country || identity.country,
							avatar: p?.avatar || identity.avatar,
							roomCode
						}).then((fn) => {
							if (active) stopGlobalPresence = fn;
							else fn();
						});
					});
					void loadSocialLists().then((lists) => {
						if (!lists) return;
						myFriends = lists.following;
						myMutualFriends = lists.mutual;
					});
					void watchGlobalPresence((users) => {
						onlineSocialUids = new Set(users.map((u) => u.uid));
					}).then((fn) => {
						if (active) stopWatchGlobalPresence = fn;
						else fn();
					});
				}

				const currentInfo = await liveNet.peekRoom(roomCode);
				if (!currentInfo) {
					roomError = t('online.hud.roomUnavailable', { code: roomCode });
					return;
				}

				const currentMembers = (await liveNet.peekMembers(roomCode)) ?? [];
				if (!currentMembers.some((m) => m.uid === uid)) {
					const playerCount = currentMembers.filter((m) => m.role === 'player').length;
					const specCount = currentMembers.filter((m) => m.role === 'spectator').length;
					const maxOpen = countOpenHumanCapacity(currentInfo.config);
					let joinRole: 'player' | 'spectator' = 'player';
					if (currentInfo.status === 'playing' || playerCount >= maxOpen) {
						const specCheck = canJoinAsSpectator({
							status: currentInfo.status,
							spectatorMode: currentInfo.config?.spectatorMode,
							spectatorCount: specCount
						});
						if (!specCheck.allowed) {
							roomError =
								specCheck.reason === 'disabled'
									? t('online.spectator.deniedDisabled')
									: specCheck.reason === 'lobbyOnly'
										? t('online.spectator.deniedLobbyOnly')
										: t('online.spectator.deniedFull');
							return;
						}
						joinRole = 'spectator';
					}
					const joinName = identity.forEntry(settings.locale);
					await liveNet.joinRoom(roomCode, {
						name: joinName,
						role: joinRole,
						country: identity.country,
						avatar: identity.avatar
					});
					void liveNet
						.sendChatMessage(roomCode, joinName, t('chat.systemJoined', { name: joinName }), {
							avatar: identity.avatar,
							kind: 'system'
						})
						.catch(() => {});
				}

				const rt = await liveNet.roomTransport(roomCode);
				if (!active) return;
				transport = rt;

				stopPresence = await liveNet.trackPresence(roomCode);
				stopWatchPresence = await liveNet.watchPresence(roomCode, (online) => {
					onlineUids = online;
				});
				stopBeat = liveNet.beat(rt);

				stopWatchRoom = rt.watch(
					(snap) => {
						roomInfo = snap.info;
						members = snap.members;
						maxMoveSeq = snap.moves.reduce((acc, m) => Math.max(acc, m.seq), 0);
						void yieldDoubleSeat();
						const amMember = Boolean(uid && snap.members.some((m) => m.uid === uid));
						if (amMember) {
							hasSeenSelfMember = true;
						} else if (hasSeenSelfMember && !leavingIntentional && snap.info.status === 'lobby') {
							roomError = t('online.hud.kickedNotice');
						}
					},
					(why) => {
						stopBeat();
						stopPresence();
						roomError =
							why === 'closed' ? t('online.hud.roomClosed') : t('online.hud.connectionLost');
					}
				);

				const { ref, query, limitToLast, onChildAdded } = await import('firebase/database');
				if (!active) return;
				const chatQuery = query(ref(db, `rooms/${roomCode}/chat`), limitToLast(30));
				const seenMessageIds = new Set<string>();
				let initialChatLoaded = false;
				stopChat = onChildAdded(chatQuery, (snap) => {
					const id = snap.key;
					const val = snap.val() as Omit<OnlineChatMessage, 'id'> | null;
					if (!id || !val || seenMessageIds.has(id)) return;
					seenMessageIds.add(id);
					messages = [...messages, { id, ...val }]
						.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
						.slice(-30);
					if (chatOpen) {
						seenChatCount = messages.filter((m) => !chatModeration.isMuted(m.senderUid)).length;
					}
					if (
						initialChatLoaded &&
						val.kind === 'emote' &&
						!chatModeration.isMuted(val.senderUid) &&
						(!isPlaying || isLocalSpectator || val.channel !== 'spectator')
					) {
						floatingEmote = {
							senderName: chatName(val),
							emote: val.emote ?? val.text
						};
						if (emoteTimer) clearTimeout(emoteTimer);
						emoteTimer = setTimeout(() => {
							floatingEmote = null;
						}, 2600);
					}
				});
				initChatTimer = setTimeout(() => {
					initialChatLoaded = true;
				}, 600);
			} catch (err) {
				const problem = await probeNetProblem(err).catch(() => null);
				roomError =
					problem?.title ?? (err instanceof Error ? err.message : t('online.hud.joinError'));
			}
		})();

		return () => {
			active = false;
			if (initChatTimer) {
				clearTimeout(initChatTimer);
				initChatTimer = null;
			}
			if (emoteTimer) {
				clearTimeout(emoteTimer);
				emoteTimer = null;
			}
			stopChat();
			stopWatchRoom();
			stopBeat();
			stopWatchPresence();
			stopPresence();
			stopWatchGlobalPresence();
			stopGlobalPresence();
		};
	});

	async function copyCode() {
		try {
			await navigator.clipboard.writeText(roomCode);
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {
			// Ignore clipboard permission errors
		}
	}

	async function syncLobbyMetadata(nextSlots: Record<RoomSlotKey, RoomSlotSetting>) {
		if (!roomInfo || roomInfo.config?.isPrivate) return;
		const { db } = await connect();
		const playerCount = Math.max(1, members.filter((m) => m.role === 'player').length);
		const specCount = members.filter((m) => m.role === 'spectator').length;
		const maxOpen = countOpenHumanCapacity({ ...roomInfo.config, slots: nextSlots });
		await updateLobbyMatchState(db, roomCode, {
			players: Math.min(playerCount, maxOpen),
			maxPlayers: Math.max(2, maxOpen),
			spectators: specCount
		}).catch(() => {});
	}

	let yieldingSeat = false;

	/** Somebody took the same seat first: move to a free one, or watch, or leave. */
	async function yieldDoubleSeat() {
		if (yieldingSeat || !isLobby || !localUid || !seatConflicts.has(localUid)) return;
		const seat = seatConflicts.get(localUid);
		yieldingSeat = true;
		try {
			if (seat) {
				await liveNet.updateMe(roomCode, { team: seat.team, slot: seat.slot });
				toast.info(t('online.hud.seatTaken'));
			} else if (canSwitchToSpectator) {
				await handleToggleSpectatorRole();
				toast.info(t('online.hud.roomFull'));
			} else {
				leavingIntentional = true;
				await liveNet.leaveRoom(roomCode);
				roomError = t('online.hud.roomFull');
			}
		} catch (err) {
			logService.warn('network', 'double seat not resolved', { reason: String(err) });
		} finally {
			yieldingSeat = false;
		}
	}

	async function handleToggleSpectatorRole() {
		if (!isLobby || !localUid || !localMember || !roomInfo) return;
		if (isLocalSpectator) {
			if (!canSwitchToPlayer) return;
			const seat = pickFirstAvailableSeat(members, 'west', roomInfo.config);
			try {
				await liveNet.updateMe(roomCode, {
					role: 'player',
					team: seat.team,
					slot: seat.slot,
					race: 'in_game',
					ready: false
				});
			} catch (err) {
				toast.error(err instanceof Error ? err.message : t('online.hud.joinError'));
				return;
			}
			if (!roomInfo.config?.isPrivate) {
				const { db } = await connect();
				const nextPlayers = members.filter((m) => m.role === 'player').length + 1;
				const nextSpecs = Math.max(0, spectatorsList.length - 1);
				await updateLobbyMatchState(db, roomCode, {
					players: nextPlayers,
					spectators: nextSpecs
				}).catch(() => {});
			}
		} else {
			if (!canSwitchToSpectator) return;
			try {
				await liveNet.updateMe(roomCode, {
					role: 'spectator',
					ready: false,
					slot: null,
					team: null,
					colorId: null,
					colorPickedAt: null
				});
			} catch (err) {
				toast.error(err instanceof Error ? err.message : t('online.hud.joinError'));
				return;
			}
			if (!roomInfo.config?.isPrivate) {
				const { db } = await connect();
				const nextPlayers = Math.max(1, members.filter((m) => m.role === 'player').length - 1);
				const nextSpecs = spectatorsList.length + 1;
				await updateLobbyMatchState(db, roomCode, {
					players: nextPlayers,
					spectators: nextSpecs
				}).catch(() => {});
			}
		}
	}

	async function handleMoveToSlot(team: 'west' | 'east', slotNum: number) {
		if (!isLobby || !localUid) return;
		const expectedTeam: 'west' | 'east' = slotNum % 2 === 0 ? 'east' : 'west';
		if (expectedTeam !== team) return;
		if (slotOccupants.has(slotNum)) return;
		const wasSpectator = isLocalSpectator;
		if (wasSpectator && members.filter((m) => m.role === 'player').length >= openHumanCapacity) {
			return;
		}
		await liveNet
			.updateMe(roomCode, {
				team,
				slot: slotNum,
				...(wasSpectator ? { role: 'player', race: 'in_game', ready: false } : {})
			})
			.catch(() => {});
		if (wasSpectator && roomInfo && !roomInfo.config?.isPrivate) {
			const { db } = await connect();
			await updateLobbyMatchState(db, roomCode, {
				players: members.filter((m) => m.role === 'player').length + 1,
				spectators: Math.max(0, spectatorsList.length - 1)
			}).catch(() => {});
		}
	}

	async function handleToggleReady() {
		if (!isLobby || !localUid || !localMember) return;
		await liveNet.updateMe(roomCode, { ready: !localMember.ready }).catch(() => {});
	}

	async function handleHostSetSlot(
		key: RoomSlotKey,
		kind: RoomSlotKind,
		botDifficulty = 15,
		race = 'random'
	) {
		if (!isLobby || !isEffectiveHost || !transport?.setConfig || !roomInfo) return;
		const nextSlots: Record<RoomSlotKey, RoomSlotSetting> = {
			...roomSlots,
			[key]: kind === 'bot' ? { kind: 'bot', botDifficulty, race } : { kind }
		};
		const nextWestCount = [1, 2, 3, 4, 5, 6, 7].filter(
			(i) => nextSlots[getSlotKey('west', i)].kind !== 'closed'
		).length;
		const nextEastCount = [1, 2, 3, 4, 5, 6, 7].filter(
			(i) => nextSlots[getSlotKey('east', i)].kind !== 'closed'
		).length;
		await transport
			.setConfig({
				...roomInfo.config,
				teamSizeWest: Math.max(1, nextWestCount),
				teamSizeEast: Math.max(1, nextEastCount),
				teamSize: Math.max(1, nextWestCount, nextEastCount),
				slots: nextSlots
			})
			.catch(() => {});
		void syncLobbyMetadata(nextSlots);
	}

	async function handleHostSetSlotMode(key: RoomSlotKey, modeVal: string) {
		const current = roomSlots[key];
		if (modeVal === 'open') {
			await handleHostSetSlot(key, 'open');
		} else if (modeVal === 'closed') {
			await handleHostSetSlot(key, 'closed');
		} else if (modeVal.startsWith('bot:')) {
			const diff = Number(modeVal.slice(4)) || 0;
			await handleHostSetSlot(key, 'bot', diff, current.race ?? 'random');
		}
	}

	async function handleHostSwapPlayerTeam(target: Member) {
		if (!isLobby || !isEffectiveHost) return;
		const nextTeam: 'west' | 'east' = target.team === 'east' ? 'west' : 'east';
		const seat = pickFirstAvailableSeat(members, nextTeam, roomInfo?.config);
		if (seat.team !== nextTeam) return;
		await liveNet.updateMemberSlot(roomCode, target.uid, seat.team, seat.slot).catch(() => {});
	}

	async function handleHostKickPlayer(targetUid: string) {
		if (!isLobby || !isEffectiveHost || targetUid === localUid) return;
		await liveNet.kickMember(roomCode, targetUid).catch(() => {});
		if (!roomInfo?.config?.isPrivate) {
			const { db } = await connect();
			const remaining = Math.max(1, members.filter((m) => m.uid !== targetUid).length);
			await updateLobbyPlayers(db, roomCode, remaining).catch(() => {});
		}
	}

	async function handleChangeRace(nextRace: string) {
		if (!isLobby || !localUid) return;
		await liveNet.updateMe(roomCode, { race: nextRace }).catch(() => {});
	}

	async function handleSaveRoomConfig(patch: Partial<RoomConfig>) {
		if (!isLobby || !isEffectiveHost || !transport?.setConfig || !roomInfo) return;
		const nextBans = Array.isArray(patch.bannedRaces) ? patch.bannedRaces : bannedRacesList;
		const nextSlots = { ...roomSlots };
		for (const key of Object.keys(nextSlots) as RoomSlotKey[]) {
			const s = nextSlots[key];
			if (
				s.kind === 'bot' &&
				s.race &&
				s.race !== 'random' &&
				(nextBans.includes(s.race) || nextBans.includes(formatRaceName(s.race)))
			) {
				nextSlots[key] = { ...s, race: 'random' };
			}
		}
		if (
			localMember?.race &&
			localMember.race !== 'in_game' &&
			localMember.race !== 'random' &&
			(nextBans.includes(localMember.race) || nextBans.includes(formatRaceName(localMember.race)))
		) {
			await liveNet.updateMe(roomCode, { race: 'in_game' }).catch(() => {});
		}
		const nextConfig: RoomConfig = {
			...roomInfo.config,
			...patch,
			slots: nextSlots
		};
		await transport.setConfig(nextConfig).catch(() => {});
		if (nextConfig.spectatorMode === 'none') {
			for (const spec of spectatorsList) {
				if (spec.uid !== localUid) {
					await liveNet.kickMember(roomCode, spec.uid).catch(() => {});
				}
			}
		}
		if (!nextConfig.isPrivate) {
			const { db } = await connect();
			await updateLobbyMatchState(db, roomCode, {
				...(typeof patch.modeId === 'string' ? { modeId: patch.modeId } : {}),
				spectatorMode: normalizeSpectatorMode(nextConfig.spectatorMode),
				spectators: nextConfig.spectatorMode === 'none' ? 0 : spectatorsList.length
			}).catch(() => {});
		}
	}

	async function inviteToRoom(uid: string, name: string) {
		if (await sendRoomInvite(uid, roomCode)) toast.success(t('social.invitedToast', { name }));
		else toast.error(t('social.inviteFailed'));
	}

	async function handlePickPaletteColor(colorId: number | null) {
		if (!isLobby || !paletteTarget) return;
		const target = paletteTarget;
		paletteTarget = null;
		if (target.isBot) {
			if (colorId !== null && humanClaimedColorIds.has(colorId)) return;
			await liveNet
				.setBotSlotColor(roomCode, target.slotKey, colorId)
				.catch(() => toast.error(t('online.hud.colorFailed')));
			return;
		}
		const conflictingBotKeys: RoomSlotKey[] = [];
		if (colorId !== null) {
			for (const [k, s] of Object.entries(roomSlots) as Array<[RoomSlotKey, RoomSlotSetting]>) {
				if (s.kind === 'bot' && s.colorId === colorId) {
					conflictingBotKeys.push(k);
				}
			}
		}
		await liveNet
			.pickHumanColor(roomCode, colorId, conflictingBotKeys)
			.catch(() => toast.error(t('online.hud.colorFailed')));
	}

	async function handleStartMatch() {
		if (!transport || !localUid || starting || !canStartMatch) return;
		starting = true;
		try {
			const roster = [...members]
				.filter((m) => m.role === 'player')
				.sort((a, b) => a.order - b.order)
				.map((m) => ({
					uid: m.uid,
					name: m.name,
					team: m.team ?? 'west',
					...(typeof m.slot === 'number' ? { slot: m.slot } : {}),
					race: m.race || 'in_game',
					...(typeof m.colorId === 'number' ? { colorId: m.colorId } : {})
				}));
			const hasInGamePicks =
				!roomInfo?.config?.allRandom && roster.some((r) => !r.race || r.race === 'in_game');
			await transport.setStatus('playing', roster);
			if (!hasInGamePicks && localMember?.role === 'player') {
				await transport.append({
					seq: maxMoveSeq + 1,
					by: localUid,
					type: 'RESUME',
					payload: { tick: 0, team: localMember?.team ?? (isHost ? 'west' : 'east') }
				});
			}
			const { db } = await connect();
			if (!roomInfo?.config?.isPrivate && spectatorMode === 'anytime') {
				await updateLobbyMatchState(db, roomCode, {
					status: 'playing',
					spectatorMode: 'anytime',
					players: Math.max(1, roster.length),
					maxPlayers: Math.max(2, roster.length),
					spectators: spectatorsList.length
				}).catch(() => {});
			} else {
				await removeFromLobby(db, roomCode).catch(() => {});
			}
		} finally {
			starting = false;
		}
	}

	async function sendChat(e: SubmitEvent) {
		e.preventDefault();
		const text = chatInput.trim().slice(0, 200);
		if (!text || !localUid) return;
		const channel = isPlaying && isLocalSpectator ? ('spectator' as const) : undefined;
		try {
			const ok = await liveNet.sendChatMessage(roomCode, identity.forEntry(settings.locale), text, {
				avatar: identity.avatar,
				kind: 'text',
				...(channel ? { channel } : {})
			});
			if (ok) {
				chatInput = '';
			} else {
				toast.info(t('chat.cooldown'));
			}
		} catch {
			// Ignore transient chat write failure
		}
	}

	async function sendRoomEmote(emote: string) {
		if (!localUid) return;
		const channel = isPlaying && isLocalSpectator ? ('spectator' as const) : undefined;
		try {
			const ok = await liveNet.sendChatMessage(
				roomCode,
				identity.forEntry(settings.locale),
				emote,
				{
					avatar: identity.avatar,
					kind: 'emote',
					emote,
					...(channel ? { channel } : {})
				}
			);
			if (!ok) {
				toast.info(t('chat.cooldown'));
			}
		} catch {
			// Ignore transient chat write failure
		}
	}

	async function handleClaimHost() {
		if (!transport?.takeLead || !localUid || !roomInfo || claimingHost) return;
		claimingHost = true;
		try {
			await transport.takeLead({
				seq: maxMoveSeq + 1,
				by: localUid,
				type: 'lead',
				payload: { from: roomInfo.hostUid }
			});
		} catch (err) {
			const problem = await probeNetProblem(err).catch(() => null);
			roomError = problem?.title ?? t('online.hud.joinError');
		} finally {
			claimingHost = false;
		}
	}

	async function handleLeaveRoom() {
		leavingIntentional = true;
		try {
			if (isEffectiveHost) {
				const { db } = await connect();
				await removeFromLobby(db, roomCode).catch(() => {});
				await liveNet.closeRoom(roomCode).catch(() => {});
			} else {
				await liveNet.leaveRoom(roomCode).catch(() => {});
			}
		} finally {
			await goto(resolve('/online'));
		}
	}
</script>

{#if isLobby && !roomError}
	<div
		class="fixed inset-0 z-40 flex items-center justify-center bg-[#05070c]/85 backdrop-blur-md p-2 sm:p-4 select-none"
		role="dialog"
		aria-modal="true"
		aria-labelledby="online-lobby-title"
		data-testid="online-waiting-lobby"
	>
		<div
			class="w-full max-w-4xl max-h-[94vh] overflow-y-auto rounded-[16px] bg-gradient-to-b from-[#171d2b] via-[#111622] to-[#0a0d14] border-2 border-[#8c7456] p-4 sm:p-5 text-slate-100"
			style="box-shadow: 0 24px 70px rgba(0,0,0,0.9), inset 0 1px 0 rgba(255,220,150,0.18), inset 0 0 26px rgba(140,116,86,0.12);"
		>
			<!-- Top Tactical Lobby Header -->
			<div
				class="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-[#3b3226]"
			>
				<div class="flex flex-wrap items-center gap-2.5">
					<div
						class="w-9 h-9 rounded-[8px] bg-amber-500/15 border border-[#8c7456]/70 flex items-center justify-center text-amber-300 shadow-inner"
					>
						<UiIcon name="swords" class="w-4 h-4" />
					</div>
					<div>
						<div class="flex items-center gap-2">
							<h2
								id="online-lobby-title"
								class="text-base sm:text-lg font-black uppercase tracking-wide text-amber-300"
							>
								{t('online.hud.roomTitle', { code: roomCode })}
							</h2>
							<button
								type="button"
								onclick={copyCode}
								title={t('online.hud.copyCode')}
								class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[6px] bg-[#090c14] hover:bg-[#131926] border border-[#8c7456]/60 hover:border-amber-400 text-[11px] font-mono font-bold transition cursor-pointer {copied
									? 'text-emerald-300 border-emerald-400/70'
									: 'text-amber-200'}"
							>
								<span>{roomCode}</span>
								{#if copied}
									<UiIcon name="check" class="w-3 h-3 text-emerald-400" />
								{:else}
									<UiIcon name="copy" class="w-3 h-3 text-sky-400" />
								{/if}
							</button>
						</div>
						<div class="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
							<span class="inline-flex items-center gap-1 font-semibold text-sky-300">
								<span class="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
								{t('online.hud.teamWest')}
								{teamActiveCounts.west}
							</span>
							<span class="text-slate-600 font-bold">vs</span>
							<span class="inline-flex items-center gap-1 font-semibold text-rose-300">
								<span class="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
								{t('online.hud.teamEast')}
								{teamActiveCounts.east}
							</span>
							{#if roomInfo?.config?.isPrivate}
								<span
									class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-slate-800/80 border border-slate-700 text-[10px] text-slate-300"
								>
									<UiIcon name="lock" class="w-2.5 h-2.5 text-amber-300" />
									{t('online.private')}
								</span>
							{/if}
						</div>
					</div>
				</div>

				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={() => (shareOpen = !shareOpen)}
						data-testid="room-share-btn"
						class="min-h-[38px] px-2.5 py-1.5 rounded-[8px] border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition {shareOpen
							? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
							: 'bg-[#161d2b] hover:bg-[#1e273a] border-[#3b3226] text-slate-300 hover:text-white'}"
						title={t('online.hud.shareBtn')}
					>
						<UiIcon name="share2" class="w-4 h-4 text-amber-300" />
						<span class="hidden sm:inline">{t('online.hud.shareBtn')}</span>
					</button>
					{#if inviteFriends.length > 0}
						<div class="relative">
							<button
								type="button"
								onclick={() => (inviteOpen = !inviteOpen)}
								class="min-h-[38px] px-2.5 py-1.5 rounded-[8px] border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition {inviteOpen
									? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
									: 'bg-[#161d2b] hover:bg-[#1e273a] border-[#3b3226] text-slate-300 hover:text-white'}"
								title={t('social.inviteFriend')}
							>
								<UiIcon name="userPlus" class="w-4 h-4 text-emerald-400" />
								<span class="hidden sm:inline">{t('social.invite')}</span>
							</button>
							{#if inviteOpen}
								<div
									class="absolute right-0 mt-1.5 w-60 rounded-xl bg-[#0b0f18] border border-emerald-500/40 shadow-2xl p-2 space-y-1 z-50"
								>
									{#each inviteFriends.slice(0, 8) as friend (friend.uid)}
										<button
											type="button"
											onclick={async () => {
												await inviteToRoom(friend.uid, friend.name);
												inviteOpen = false;
											}}
											class="w-full flex items-center gap-2 p-1.5 rounded-lg hover:bg-slate-800 text-left text-xs text-slate-200 cursor-pointer"
										>
											<div class="relative shrink-0">
												<Avatar avatar={friend.avatar ?? 'castle:amber'} size={20} showDefault />
												{#if friend.online}
													<span
														class="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-1 ring-[#0b0f18]"
													></span>
												{/if}
											</div>
											<span class="truncate flex-1">{friend.name}</span>
											{#if friend.mutual}
												<UiIcon name="heart" class="w-3 h-3 text-amber-400 shrink-0" />
											{/if}
											<span class="text-[10px] text-emerald-400 font-bold">+</span>
										</button>
									{/each}
								</div>
							{/if}
						</div>
					{/if}
					<button
						type="button"
						onclick={() => (chatOpen = !chatOpen)}
						class="relative min-h-[38px] px-2.5 py-1.5 rounded-[8px] border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition {chatOpen
							? 'bg-sky-500/20 border-sky-400/70 text-sky-200'
							: 'bg-[#161d2b] hover:bg-[#1e273a] border-[#3b3226] text-slate-300 hover:text-white'}"
						aria-label={t('online.hud.roomChatLabel')}
					>
						<UiIcon name="messageSquare" class="w-4 h-4 text-sky-400" />
						<span class="hidden sm:inline">{t('online.hud.chatBtn')}</span>
						{#if unreadChatCount > 0}
							<span
								class="px-1.5 py-0.5 rounded-[4px] bg-amber-500 text-slate-950 text-[10px] font-black leading-none"
							>
								{unreadChatCount}
							</span>
						{:else if visibleMessages.length > 0}
							<span
								class="px-1.5 py-0.5 rounded-[4px] bg-sky-500/25 text-sky-200 text-[10px] font-mono leading-none"
							>
								{visibleMessages.length}
							</span>
						{/if}
					</button>

					{#if canSwitchToSpectator || canSwitchToPlayer}
						<button
							type="button"
							data-testid="lobby-toggle-spectator-btn"
							onclick={handleToggleSpectatorRole}
							class="min-h-[38px] px-3 py-1.5 rounded-[8px] border text-xs font-bold cursor-pointer transition flex items-center gap-1.5 {isLocalSpectator
								? 'bg-amber-500/20 border-amber-400/70 text-amber-200 hover:bg-amber-500/30'
								: 'bg-[#161d2b] hover:bg-[#1e273a] border-sky-500/45 text-sky-200'}"
						>
							<UiIcon name={isLocalSpectator ? 'logIn' : 'eye'} class="w-3.5 h-3.5" />
							<span>
								{isLocalSpectator ? t('online.hud.becomePlayer') : t('online.hud.becomeSpectator')}
							</span>
						</button>
					{/if}

					{#if localMember && localMember.role === 'player'}
						<button
							type="button"
							data-testid="lobby-ready-btn"
							onclick={handleToggleReady}
							class="min-h-[38px] px-3.5 py-1.5 rounded-[8px] border text-xs font-extrabold uppercase tracking-wide cursor-pointer transition flex items-center gap-1.5 {localMember.ready
								? 'bg-emerald-600/25 border-emerald-400 text-emerald-200 shadow-[0_0_14px_rgba(16,185,129,0.28)]'
								: 'bg-[#161d2b] hover:bg-[#1e273a] border-[#3b3226] hover:border-amber-500/60 text-slate-200'}"
						>
							{#if localMember.ready}
								<UiIcon name="check" class="w-3.5 h-3.5 text-emerald-300" />
							{:else}
								<span class="w-2 h-2 rounded-full bg-slate-500"></span>
							{/if}
							<span>{localMember.ready ? t('online.hud.ready') : t('online.hud.notReady')}</span>
						</button>
					{/if}
				</div>
			</div>

			<!-- Inline Collapsible Lobby Chat Drawer -->
			{#if chatOpen}
				<div
					class="mb-3 rounded-[10px] bg-[#0b0f18] border border-sky-500/40 p-2.5 space-y-2 shadow-inner"
				>
					<OnlineRoomChatBox
						maxH="max-h-32 pr-1"
						inputCls="bg-[#141a26] border-slate-700"
						{isPlaying}
						{isLocalSpectator}
						{localUid}
						{visibleMessages}
						bind:chatInput
						onInspectMember={(uid) => (inspectMemberUid = uid)}
						onOpenDm={(peer) => (dmPeer = peer)}
						onSendEmote={sendRoomEmote}
						onSendChat={sendChat}
					/>
				</div>
			{/if}

			<!-- Tactical Match Rules Command Strip -->
			{#if roomInfo}
				{@const roomFogEnabled = roomInfo.config?.fogOfWar !== false}
				{@const roomGold =
					typeof roomInfo.config?.startGold === 'number' ? roomInfo.config.startGold : 500}
				{@const roomModeName = GAME_MODES[roomInfo.config?.modeId]
					? localName(GAME_MODES[roomInfo.config?.modeId])
					: roomInfo.config?.modeId}
				{@const coinModeVal = roomInfo.config?.coinMode ?? 'normal'}
				<div
					class="mb-3.5 p-2 rounded-[10px] bg-[#0b0f18]/90 border border-[#3b3226] flex flex-wrap items-center justify-between gap-2"
				>
					<div class="flex flex-wrap items-center gap-1.5 text-[11px]">
						<span
							class="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[#161c2a] border border-amber-500/35 text-amber-200 font-bold"
						>
							<UiIcon name="swords" class="w-3 h-3 text-amber-400" />
							{roomModeName}
						</span>
						<span
							class="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[#161c2a] border border-emerald-500/30 text-emerald-300 font-semibold"
						>
							<UiIcon name="trophy" class="w-3 h-3 text-emerald-400" />
							{t('play.value.toWins', { n: roomInfo.config?.targetWins ?? 2 })}
						</span>
						<span
							class="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[#161c2a] border border-slate-700 text-amber-200 font-mono font-semibold"
						>
							<UiIcon name="coins" class="w-3 h-3 text-amber-400" />
							{roomGold >= 90000 ? t('online.hud.goldUnlimited') : `${roomGold}g`}
						</span>
						<span
							data-testid="lobby-fog-status"
							class="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border font-semibold {roomFogEnabled
								? 'bg-amber-500/12 border-amber-500/40 text-amber-200'
								: 'bg-emerald-500/12 border-emerald-500/40 text-emerald-200'}"
						>
							<UiIcon name="eye" class="w-3 h-3" />
							{roomFogEnabled ? t('online.fogEnabled') : t('online.fogDisabled')}
						</span>
						<span
							data-testid="lobby-spectator-policy-status"
							class="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border font-semibold {spectatorMode ===
							'none'
								? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
								: spectatorMode === 'lobby'
									? 'bg-amber-950/50 border-amber-500/40 text-amber-200'
									: 'bg-sky-950/50 border-sky-500/40 text-sky-200'}"
						>
							<UiIcon name="users" class="w-3 h-3" />
							{spectatorMode === 'none'
								? t('online.spectatorsNone')
								: spectatorMode === 'lobby'
									? t('online.spectatorsLobby')
									: t('online.spectatorsAnytime')}
						</span>
						{#if coinModeVal === 'none' || roomInfo.config?.coinCount === 0}
							<span
								class="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[#161c2a] border border-slate-700 text-slate-400"
							>
								{t('online.hud.coinsOff')}
							</span>
						{:else if coinModeVal === 'crazy'}
							<span
								class="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-purple-950/50 border border-purple-500/40 text-purple-200 font-semibold"
							>
								{t('online.hud.coinsCrazy')}
							</span>
						{/if}
						{#if bannedRacesList.length > 0}
							<span
								class="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-rose-950/60 border border-rose-500/45 text-rose-300 font-bold"
							>
								<UiIcon name="ban" class="w-3 h-3" />
								{t('online.hud.bansCount', { n: bannedRacesList.length })}
							</span>
						{/if}
					</div>
					<button
						type="button"
						onclick={() => (isConfigModalOpen = true)}
						data-testid="online-room-settings-btn"
						class="min-h-[34px] px-3 py-1 rounded-[8px] bg-gradient-to-b from-amber-500/25 to-amber-600/15 hover:from-amber-500/35 hover:to-amber-600/25 border border-[#8c7456] hover:border-amber-400 text-xs font-bold text-amber-200 flex items-center gap-1.5 cursor-pointer transition shadow-sm"
					>
						<UiIcon name="sliders" class="w-3.5 h-3.5 text-amber-300" />
						<span>{t('online.hud.settingsBtn')}</span>
					</button>
				</div>
			{/if}

			<!-- Warcraft III-style 7v7 Tactical Roster Grid -->
			<div class="grid grid-cols-1 md:grid-cols-2 gap-3.5 mb-4">
				{#each [{ id: 'west' as const, title: t('online.hud.teamWest'), panelCls: 'border-sky-500/30 bg-[#0b101b]/95', headerCls: 'text-sky-200 border-sky-500/40 bg-gradient-to-r from-sky-950/85 via-sky-900/35 to-[#121826]', badgeCls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' }, { id: 'east' as const, title: t('online.hud.teamEast'), panelCls: 'border-rose-500/30 bg-[#120c13]/95', headerCls: 'text-rose-200 border-rose-500/40 bg-gradient-to-r from-rose-950/85 via-rose-900/35 to-[#18121b]', badgeCls: 'bg-rose-500/20 text-rose-200 border-rose-400/40' }] as teamCol (teamCol.id)}
					<div class="rounded-[12px] border {teamCol.panelCls} p-2.5 space-y-1.5 shadow-inner">
						<div
							class="px-3 py-2 rounded-[8px] border text-xs font-black uppercase tracking-wider flex items-center justify-between {teamCol.headerCls}"
						>
							<span class="flex items-center gap-2">
								{#if teamCol.id === 'west'}
									<UiIcon name="shield" class="w-3.5 h-3.5 text-sky-400" />
								{:else}
									<UiIcon name="flame" class="w-3.5 h-3.5 text-rose-400" />
								{/if}
								<span>{teamCol.title}</span>
							</span>
							<span
								class="px-2 py-0.5 rounded-[5px] border font-mono text-[11px] font-bold {teamCol.badgeCls}"
							>
								{teamCol.id === 'west' ? teamActiveCounts.west : teamActiveCounts.east}/7
							</span>
						</div>

						{#each [1, 2, 3, 4, 5, 6, 7] as idx (idx)}
							{@const slotNum = getSlotNumber(teamCol.id, idx)}
							{@const slotKey = getSlotKey(teamCol.id, idx)}
							{@const slotCfg = roomSlots[slotKey]}
							{@const occupant = slotOccupants.get(slotNum) ?? null}
							{@const isSelf = Boolean(occupant && occupant.uid === localUid)}
							{@const humanColorDef =
								occupant && typeof occupant.colorId === 'number'
									? ALL_PLAYER_COLORS.find((c) => c.id === occupant.colorId)
									: undefined}
							{@const humanContention = occupant
								? getMemberContentionInfo(members, occupant.uid, occupant.colorId)
								: null}
							{@const botExplicitColorDef =
								!occupant && slotCfg.kind === 'bot' && typeof slotCfg.colorId === 'number'
									? !humanClaimedColorIds.has(slotCfg.colorId)
										? ALL_PLAYER_COLORS.find((c) => c.id === slotCfg.colorId)
										: undefined
									: undefined}
							{@const slotModeVal =
								slotCfg.kind === 'bot' ? `bot:${slotCfg.botDifficulty ?? 15}` : slotCfg.kind}
							<div
								data-testid="lobby-slot-{slotKey}"
								class="relative flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] border text-xs transition {occupant
									? isSelf
										? 'bg-gradient-to-r from-[#1b2438] to-[#131a29] border-amber-400/55 shadow-[0_0_16px_rgba(245,158,11,0.1)]'
										: 'bg-[#151c2c] border-slate-600/70'
									: slotCfg.kind === 'bot'
										? 'bg-[#151a26] border-amber-500/35'
										: slotCfg.kind === 'open'
											? 'bg-[#0e1420]/90 border-dashed border-slate-700/80 hover:border-sky-500/45'
											: 'bg-[#090c14]/75 border-slate-800/70 opacity-55'}"
							>
								<!-- Slot Color / Index Indicator Strip -->
								{#if occupant || slotCfg.kind === 'bot'}
									<span
										class="w-1 self-stretch rounded-full shrink-0"
										style="background-color: {occupant
											? (humanColorDef?.hex ?? (teamCol.id === 'west' ? '#38bdf8' : '#fb7185'))
											: (botExplicitColorDef?.hex ?? '#f59e0b')};"
									></span>
								{/if}

								<div class="flex items-center gap-2 min-w-0 flex-1">
									{#if occupant}
										{@const canPickMyColor = occupant.uid === localUid}
										<button
											type="button"
											disabled={!canPickMyColor}
											onclick={() => {
												if (canPickMyColor) {
													paletteTarget = {
														slotKey,
														isBot: false,
														currentColorId: occupant.colorId
													};
												}
											}}
											data-testid="lobby-human-color-btn-{slotKey}"
											title={humanColorDef
												? `${localName(humanColorDef)}${
														humanContention && humanContention.totalClaimants > 1
															? ` (${humanContention.probabilityPct}%)`
															: ''
													}`
												: t('online.hud.randomColor')}
											class="h-7 px-1.5 rounded-[6px] border flex items-center gap-1 shrink-0 transition {canPickMyColor
												? 'border-[#8c7456]/70 hover:border-amber-300 cursor-pointer bg-[#0a0e17]'
												: 'border-slate-700 cursor-default bg-[#0a0e17]/70'}"
										>
											{#if humanColorDef}
												<span
													class="w-3.5 h-3.5 rounded-[4px] border border-white/40 shrink-0 shadow-sm"
													style="background-color: {humanColorDef.hex};"
												></span>
												{#if humanContention && humanContention.totalClaimants > 1}
													<span class="text-[10px] font-mono font-bold text-amber-300">
														{humanContention.probabilityPct}%
													</span>
												{/if}
											{:else}
												<UiIcon name="palette" class="w-3.5 h-3.5 text-amber-300" />
											{/if}
										</button>

										<Avatar
											avatar={resolvedAvatars.get(occupant.uid) ?? occupant.avatar}
											size={26}
											showDefault
										/>

										<div class="flex max-sm:flex-wrap items-center gap-1.5 min-w-0 flex-1">
											<button
												type="button"
												onclick={() => {
													if (occupant.uid !== localUid) inspectMemberUid = occupant.uid;
												}}
												class="font-bold text-slate-100 truncate max-w-full text-left {occupant.uid !==
												localUid
													? 'hover:text-amber-300 cursor-pointer'
													: 'cursor-default'}"
											>
												{occupant.name}
											</button>
											{#if occupant.uid === roomInfo?.hostUid}
												<span title={t('online.hud.hostTitle')} class="shrink-0 text-amber-400">
													<UiIcon name="crown" class="w-3.5 h-3.5" />
												</span>
											{/if}
											{#if occupant.country}
												<Flag code={occupant.country} showCode />
											{/if}
											{#if occupant.ready}
												<span
													class="text-[9px] px-1.5 py-0.5 rounded-[4px] bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-bold shrink-0"
												>
													✓
												</span>
											{/if}
										</div>
									{:else if slotCfg.kind === 'bot'}
										<button
											type="button"
											disabled={!isEffectiveHost}
											onclick={() => {
												if (isEffectiveHost) {
													paletteTarget = {
														slotKey,
														isBot: true,
														currentColorId: botExplicitColorDef?.id
													};
												}
											}}
											data-testid="lobby-bot-color-btn-{slotKey}"
											title={botExplicitColorDef
												? localName(botExplicitColorDef)
												: t('online.hud.randomColor')}
											class="h-7 px-1.5 rounded-[6px] border flex items-center justify-center shrink-0 transition {isEffectiveHost
												? 'border-[#8c7456]/60 hover:border-amber-300 cursor-pointer bg-[#0a0e17]'
												: 'border-slate-700 cursor-default bg-[#0a0e17]/70'}"
										>
											{#if botExplicitColorDef}
												<span
													class="w-3.5 h-3.5 rounded-[4px] border border-white/40"
													style="background-color: {botExplicitColorDef.hex};"
												></span>
											{:else}
												<UiIcon name="palette" class="w-3.5 h-3.5 text-slate-300" />
											{/if}
										</button>
										<div class="flex items-center gap-1.5 min-w-0 flex-1">
											<span
												class="w-6 h-6 rounded-[6px] bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0"
											>
												<UiIcon name="bot" class="w-3.5 h-3.5 text-amber-300" />
											</span>
											<span class="text-amber-200 font-semibold truncate">
												{isEffectiveHost
													? t('online.hud.slotBot')
													: `${t('online.hud.slotBot')} (${slotCfg.botDifficulty ?? 15}%)`}
											</span>
										</div>
									{:else if slotCfg.kind === 'open'}
										<span
											class="w-6 h-6 rounded-[6px] bg-[#090c14] border border-slate-700/80 text-[10px] font-mono font-bold text-slate-500 flex items-center justify-center shrink-0"
										>
											{idx}
										</span>
										<span class="text-slate-400 font-medium truncate">
											{isEffectiveHost ? t('online.hud.slotFree') : t('online.hud.slotOpen')}
										</span>
									{:else}
										<span
											class="w-6 h-6 rounded-[6px] bg-[#070a10] border border-slate-800 text-slate-600 flex items-center justify-center shrink-0"
										>
											<UiIcon name="lock" class="w-3 h-3" />
										</span>
										<span class="text-slate-500 font-medium truncate">
											{isEffectiveHost
												? t('online.hud.slotNumber', { n: idx })
												: t('online.hud.slotClosed')}
										</span>
									{/if}
								</div>

								<div class="flex items-center gap-1.5 shrink-0">
									{#if occupant}
										{#if occupant.uid === localUid && !roomInfo?.config?.allRandom}
											<GameSelect
												ariaLabel={t('online.hud.race')}
												testId="lobby-race-select-{slotKey}"
												value={occupant.race ?? 'in_game'}
												onchange={(val) => handleChangeRace(val)}
												buttonClass="px-2 py-1 rounded-[6px] bg-[#0b0f18] border-[#8c7456]/60 text-[11px] max-w-[145px]"
												options={[
													{ value: 'in_game', label: t('online.hud.raceInGame') },
													{ value: 'random', label: t('online.hud.randomRaceBonus') },
													...availablePlayableRaces.map((r) => ({
														value: r,
														label: localizeRaceName(formatRaceName(r), getLocale())
													}))
												]}
											/>
										{:else if !roomInfo?.config?.allRandom}
											{@const occRace = occupant.race ?? 'in_game'}
											<span
												class="px-2 py-1 rounded-[6px] bg-[#0b0f18]/80 border border-slate-700/80 text-[11px] text-amber-300/95 font-medium"
											>
												{occRace === 'in_game'
													? t('online.hud.raceInGame')
													: occRace === 'random'
														? t('online.hud.randomRaceBonus')
														: localizeRaceName(formatRaceName(occRace), getLocale())}
											</span>
										{/if}
										{#if isEffectiveHost && occupant.uid !== localUid}
											<button
												type="button"
												onclick={() => handleHostSwapPlayerTeam(occupant)}
												class="p-1.5 rounded-[6px] bg-[#0b0f18] hover:bg-slate-800 border border-slate-700 hover:border-sky-400/60 text-sky-300 cursor-pointer transition"
												title={t('online.hud.swapTeam')}
											>
												<UiIcon name="swap" class="w-3.5 h-3.5" />
											</button>
											<button
												type="button"
												data-testid="lobby-kick-{occupant.uid}"
												onclick={() => handleHostKickPlayer(occupant.uid)}
												class="p-1.5 rounded-[6px] bg-[#0b0f18] hover:bg-rose-950 border border-slate-700 hover:border-rose-500/60 text-rose-300 cursor-pointer transition"
												title={t('online.hud.kickPlayer')}
											>
												<UiIcon name="userMinus" class="w-3.5 h-3.5" />
											</button>
										{/if}
									{:else}
										{#if slotCfg.kind === 'bot' && isEffectiveHost && !roomInfo?.config?.allRandom}
											<GameSelect
												ariaLabel={t('online.hud.botRace')}
												value={slotCfg.race ?? 'random'}
												onchange={(val) =>
													handleHostSetSlot(slotKey, 'bot', slotCfg.botDifficulty ?? 15, val)}
												buttonClass="px-2 py-1 rounded-[6px] bg-[#0b0f18] border-slate-700 text-[11px] max-w-[115px]"
												options={[
													{ value: 'random', label: t('online.hud.randomRaceBonus') },
													...availablePlayableRaces.map((r) => ({
														value: r,
														label: localizeRaceName(formatRaceName(r), getLocale())
													}))
												]}
											/>
										{/if}
										{#if slotCfg.kind === 'open' && localMember}
											<button
												type="button"
												data-testid="lobby-sit-{slotKey}"
												onclick={() => handleMoveToSlot(teamCol.id, slotNum)}
												class="px-2.5 py-1 rounded-[6px] bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-[11px] font-bold text-sky-200 cursor-pointer transition"
											>
												{t('online.hud.sitHere')}
											</button>
										{/if}
										{#if isEffectiveHost}
											<GameSelect
												ariaLabel={t('online.hud.slotState')}
												testId="lobby-slot-select-{slotKey}"
												value={slotModeVal}
												align="right"
												onchange={(val) => handleHostSetSlotMode(slotKey, val)}
												buttonClass="px-2 py-1 rounded-[6px] bg-[#0b0f18] border-slate-700 text-[11px] text-slate-200"
												options={[
													{ value: 'open', label: t('online.hud.slotOpen') },
													{ value: 'closed', label: t('online.hud.slotClosed') },
													{ value: 'bot:0', label: t('online.hud.botEasy') },
													{ value: 'bot:15', label: t('online.hud.botMedium') },
													{ value: 'bot:30', label: t('online.hud.botHard') },
													{ value: 'bot:80', label: t('online.hud.botInsane') }
												]}
											/>
										{/if}
									{/if}
								</div>
							</div>
						{/each}
					</div>
				{/each}
			</div>

			<!-- Lobby Spectators Strip -->
			{#if spectatorMode !== 'none' || spectatorsList.length > 0}
				<OnlineSpectatorsPanel
					{spectatorsList}
					{resolvedAvatars}
					hostUid={roomInfo?.hostUid}
					{localUid}
					{isEffectiveHost}
					{canSwitchToSpectator}
					{isLocalSpectator}
					{canSwitchToPlayer}
					onKick={handleHostKickPlayer}
					onToggleSpectatorRole={handleToggleSpectatorRole}
				/>
			{/if}

			{#if !canStartMatch && isEffectiveHost}
				<div
					class="mb-3 px-3 py-2 rounded-[8px] bg-amber-950/45 border border-amber-500/45 text-xs text-amber-200 flex items-center justify-center gap-2 font-semibold"
				>
					<UiIcon name="alertTriangle" class="w-4 h-4 text-amber-400 shrink-0" />
					<span>{t('online.hud.needBothTeams')}</span>
				</div>
			{/if}

			{#if canClaimHost}
				<div
					class="mb-3 px-3 py-2 rounded-[8px] bg-amber-950/80 border border-amber-500/50 text-xs text-amber-200 flex items-center justify-between gap-2"
				>
					<span>{t('online.hud.hostOffline')}</span>
					<button
						type="button"
						disabled={claimingHost}
						onclick={handleClaimHost}
						class="shrink-0 min-h-[34px] px-3 py-1 rounded-[6px] bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold cursor-pointer"
					>
						{t('online.hud.claimHost')}
					</button>
				</div>
			{/if}

			<!-- Footer Actions -->
			<div class="flex gap-2.5 pt-1">
				{#if isEffectiveHost}
					<button
						type="button"
						disabled={starting || !canStartMatch}
						onclick={handleStartMatch}
						class="flex-1 min-h-[46px] py-2.5 px-5 rounded-[10px] font-black text-sm uppercase tracking-wider flex items-center justify-center gap-2 transition {canStartMatch &&
						!starting
							? 'bg-gradient-to-b from-amber-400 via-amber-500 to-amber-600 hover:from-amber-300 hover:via-amber-400 hover:to-amber-500 border-2 border-amber-200/80 text-slate-950 cursor-pointer shadow-[0_0_24px_rgba(245,158,11,0.35)] active:scale-[0.99]'
							: 'bg-slate-800/80 border border-slate-700 text-slate-500 cursor-not-allowed'}"
						data-testid="online-start-battle-btn"
					>
						<UiIcon name="play" class="w-4 h-4 fill-current" />
						<span>{t('online.hud.startBattle')}</span>
					</button>
				{:else}
					<div
						class="flex-1 min-h-[46px] py-2.5 px-4 rounded-[10px] bg-[#121826] border border-[#3b3226] text-slate-300 text-xs font-semibold flex items-center justify-center"
					>
						{t('online.hud.waitingHost')}
					</div>
				{/if}

				<button
					type="button"
					onclick={handleLeaveRoom}
					class="min-h-[46px] px-4 rounded-[10px] bg-[#151c2c] hover:bg-rose-950/80 border border-[#3b3226] hover:border-rose-500/60 text-slate-300 hover:text-rose-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition"
					aria-label={t('online.hud.leaveRoom')}
				>
					<UiIcon name="logOut" class="w-4 h-4" />
					<span class="hidden sm:inline">{t('online.hud.leaveRoom')}</span>
				</button>
			</div>
		</div>
	</div>

	<ColorPaletteModal
		{paletteTarget}
		{roomSlots}
		{members}
		{humanClaimedColorIds}
		onPickColor={handlePickPaletteColor}
		onClose={() => (paletteTarget = null)}
	/>

	{#if roomInfo}
		<OnlineConfigModal
			isOpen={isConfigModalOpen}
			canEdit={isEffectiveHost}
			currentConfig={roomInfo.config}
			{activeSlotCount}
			onClose={() => (isConfigModalOpen = false)}
			onSave={handleSaveRoomConfig}
		/>
	{/if}
{/if}

<OnlineHudPill
	{roomCode}
	{isPlaying}
	{members}
	{resolvedAvatars}
	{peerOnlineCount}
	bind:chatOpen
	bind:chatInput
	{unreadChatCount}
	{roomError}
	{floatingEmote}
	{isLocalSpectator}
	{localUid}
	{visibleMessages}
	onLeaveRoom={handleLeaveRoom}
	onInspectMember={(uid) => (inspectMemberUid = uid)}
	onOpenDm={(peer) => (dmPeer = peer)}
	onSendEmote={sendRoomEmote}
	onSendChat={sendChat}
/>

{#if dmPeer && localUid}
	<DmDrawer
		peerUid={dmPeer.uid}
		peerName={dmPeer.name}
		peerAvatar={dmPeer.avatar}
		myUid={localUid}
		myName={identity.value || t('online.defaultPlayerName')}
		myAvatar={identity.avatar}
		onClose={() => (dmPeer = null)}
	/>
{/if}

{#if inspectMemberUid}
	<PublicProfileModal
		targetUid={inspectMemberUid}
		isFollowing={myFriends.some((f) => f.uid === inspectMemberUid)}
		myRoomCode={roomCode}
		onClose={() => (inspectMemberUid = null)}
		onToggleFollow={async (uid) => {
			if (myFriends.some((f) => f.uid === uid)) {
				const ok = await unfollowUser(uid);
				if (ok) myFriends = myFriends.filter((f) => f.uid !== uid);
			} else {
				const ok = await followUser(uid, myProfile);
				if (ok) {
					const lists = await loadSocialLists();
					if (!lists) return;
					myFriends = lists.following;
					myMutualFriends = lists.mutual;
				}
			}
		}}
		onOpenDm={(peer) => (dmPeer = peer)}
		onInviteRoom={async (uid) => {
			const targetName = members.find((m) => m.uid === uid)?.name || t('online.defaultPlayerName');
			await inviteToRoom(uid, targetName);
		}}
	/>
{/if}

<RoomShareModal isOpen={shareOpen} {roomCode} {shareUrl} onClose={() => (shareOpen = false)} />
