<script lang="ts">
	import { onMount, onDestroy, setContext } from 'svelte';
	import { goto, beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Simulation, type SimulationConfig } from '$lib/engine/simulation';
	import {
		ReplaySerializer,
		type MatchReplayData,
		type ReplayAction
	} from '$lib/engine/replaySerializer';
	import { BattleLoopController } from '$lib/engine/battleLoop';
	import { resolveBattleLaunchConfig } from '$lib/engine/matchConfig';
	import { calculateDailyScore, getDailyChallengeSpec } from '$lib/config/dailyChallenge';
	import { submitDailyResult } from '$lib/net/dailyChallenge';
	import { consumePendingReplay, saveMatchReplay } from '$lib/services/replayStore.svelte';
	import { t } from '$lib/i18n';
	import type { PlayerState, Building, Unit } from '$lib/engine/types';
	import { BotAI } from '$lib/engine/botAI';
	import { ArenaRenderer, type SelectedEntity } from '$lib/renderer/ArenaRenderer';
	import { sound, music } from '$lib/services/audio';
	import { attachAudioBridge } from '$lib/services/audioBridge';
	import { formatRaceName } from '$lib/engine/gameData';
	import TopBar from '$lib/components/TopBar.svelte';
	import BottomBar from '$lib/components/BottomBar.svelte';
	import CountdownRaceOverlay from '$lib/components/CountdownRaceOverlay.svelte';
	import DesyncRecoveryModal from '$lib/components/DesyncRecoveryModal.svelte';
	import ArenaStatusBanners from '$lib/components/ArenaStatusBanners.svelte';
	import ArenaQuickDocks from '$lib/components/ArenaQuickDocks.svelte';
	import ArenaModals from '$lib/components/ArenaModals.svelte';
	import { battleAnnouncer } from '$lib/services/battleAnnouncer.svelte';
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import { storage } from '$lib/services/storage';
	import { createKeySequence, listenForSequences } from '$lib/debug/keySequence';
	import { handleArenaKeyDown, handleArenaKeyUp } from '$lib/hotkeys/arenaHotkeys';
	import { logService } from '$lib/services/logService.svelte';
	import { perfMonitor } from '$lib/debug/perfMonitor.svelte';
	import type { MatchSync } from '$lib/net/matchSync';
	import type {
		OnlineBattleSession,
		OnlineDesyncRecoveryStatus
	} from '$lib/net/onlineBattleSession';
	import { BATTLE_COMMAND_ROUTER_KEY, type BattleCommandRouter } from '$lib/net/onlineMatchSetup';
	import { settings } from '$lib/services/settings.svelte';
	import { recordFinishedMatch } from '$lib/services/matchProgress.svelte';

	let canvasEl: HTMLCanvasElement;
	let sim = $state(new Simulation({ botDifficulty: 15, startGold: 500, isRunning: false }));
	let botAI: BotAI | null = null;
	let renderer: ArenaRenderer | null = null;
	let onlineSession: OnlineBattleSession | null = null;
	let matchSync = $state<MatchSync | null>(null);
	let matchStartedAtMs = Date.now();
	let lastRecordedMatchKey = '';
	let lastEarnedScore = $state<number | null>(null);
	let lastEarnedXp = $state<number | null>(null);
	let matchInstanceSeq = 0;
	let isOnlineSpectator = $state(false);
	let isRescueTargeting = $state(false);
	let isBlinkTargeting = $state(false);
	let lastRescueHotkeyMs = 0;
	let spectatorVision = $state<'all' | 'west' | 'east'>('all');
	let isReplayMode = $state(false);
	let isDailyMode = $state(false);
	let replayData = $state<MatchReplayData | null>(null);
	let savedSerializedReplay = $state<string | null>(null);
	let recordedReplayActions: ReplayAction[] = [];
	let replayActionCursor = 0;
	let isSpectatorView = $derived(isOnlineSpectator || isReplayMode);

	function attachReplayRecorder(targetSim: Simulation) {
		recordedReplayActions = [];
		savedSerializedReplay = null;
		targetSim.onReplayAction = (action) => {
			if (recordedReplayActions.length < 2000) {
				recordedReplayActions.push(action);
			}
		};
	}

	function bindArenaAudioBridge(targetSim: Simulation) {
		if (unlistenAudio) unlistenAudio();
		unlistenAudio = attachAudioBridge(targetSim, sound, () => localTeam, {
			shouldPlayUnitSpawnVoice: (_unit: Unit, building: Building) => {
				// Spectator & Bot-vs-Bot modes play spawn voices for both sides
				if (isSpectatorView || isBotVsBot) return true;
				// Otherwise restrict to local player's own buildings (Q1 = A)
				const activeSlot = controlledPlayer?.slot;
				if (building.playerSlot != null && activeSlot != null) {
					return building.playerSlot === activeSlot;
				}
				return building.team === localTeam;
			}
		});
	}

	function startReplayPlayback(data: MatchReplayData) {
		if (countdownTimer) {
			clearInterval(countdownTimer);
			countdownTimer = null;
		}
		onlineSession?.dispose();
		onlineSession = null;
		matchSync = null;
		isOnlineSpectator = false;
		isDailyMode = false;
		isReplayMode = true;
		replayData = data;
		replayActionCursor = 0;
		savedSerializedReplay = null;
		selectedBuildingId = null;
		isRescueTargeting = false;
		selectedPlacedBuildingId = null;
		selectedUnitId = null;
		selectedEntity = null;
		isSettingsOpen = false;
		isPauseMenuOpen = false;
		matchPhase = 'BATTLE';

		const replaySim = new Simulation({
			botDifficulty: 0,
			startGold: data.gameMode === 'sandbox' ? 99999 : 500,
			modeId: data.gameMode,
			teamSize: 1,
			targetWins: 1,
			westRace: data.westRace || data.westCommander,
			eastRace: data.eastRace || data.eastCommander,
			seed: data.randomSeed || 1,
			autoStepBots: false,
			botVsBot: false,
			isRunning: true
		});
		replaySim.bots = [];
		botAI = null;
		sim = replaySim;
		controlledPlayerSlot = sim.players.west?.slot ?? 1;
		perfMonitor.attachSim(sim);
		bindArenaAudioBridge(sim);
		renderer?.setSimulation(sim);
		renderer?.resetCastleVisuals();
		uiTick = sim.stateVersion;
		settings.syncAdaptiveCursorRace(controlledPlayer.race);
	}

	$effect(() => {
		const style = settings.graphicsStyle;
		renderer?.setGraphicsStyle(style);
	});

	$effect(() => {
		const _tick = uiTick;
		if (!sim.matchWinner) {
			lastEarnedScore = null;
			lastEarnedXp = null;
			savedSerializedReplay = null;
			return;
		}
		if (!isReplayMode && !isBotVsBot && !savedSerializedReplay) {
			const replayObj: MatchReplayData = {
				version: ReplaySerializer.CURRENT_REPLAY_VERSION,
				mapId: 'classic_bridges',
				gameMode: isDailyMode ? 'daily' : matchSync ? 'online' : (sim.config.modeId ?? 'standard'),
				timestamp: Date.now(),
				randomSeed: sim.config.seed ?? sim.decorationSeed ?? 1,
				westCommander: String(sim.players.west.commander ?? 'none'),
				eastCommander: String(sim.players.east.commander ?? 'none'),
				westRace: formatRaceName(sim.players.west.race),
				eastRace: formatRaceName(sim.players.east.race),
				actions: recordedReplayActions,
				result: {
					winner: sim.matchWinner,
					totalTicks: sim.tick,
					westCastleHp: Math.max(0, Math.round(sim.castles.west.hp)),
					eastCastleHp: Math.max(0, Math.round(sim.castles.east.hp))
				}
			};
			const saved = saveMatchReplay(replayObj);
			savedSerializedReplay = saved.serialized;
		}
		if (isBotVsBot || isSpectatorView) return;
		const matchKey = `${matchSync ? 'online' : isDailyMode ? 'daily' : 'solo'}_${matchInstanceSeq}_${sim.config.seed ?? 0}_${sim.score.west}_${sim.score.east}`;
		if (matchKey === lastRecordedMatchKey) return;
		lastRecordedMatchKey = matchKey;
		const myTeam = matchSync?.localTeam ?? 'west';
		const enemyTeam = myTeam === 'west' ? 'east' : 'west';
		const myPlayer = controlledPlayer;
		const enemyPlayer = sim.players[enemyTeam];
		const mvp = sim.getMvpBuilding(myTeam);
		const durationSec = Math.max(1, Math.round((Date.now() - matchStartedAtMs) / 1000));
		const won = sim.matchWinner === myTeam;
		void recordFinishedMatch({
			matchKey,
			mode: matchSync ? 'online' : 'solo',
			won,
			unitsKilled: sim.players[myTeam].stats.unitsKilled,
			damageToCastle: sim.players[myTeam].stats.damageToCastle,
			botDifficulty: sim.config.botDifficulty,
			durationSec,
			race: myPlayer?.race,
			enemyRace: enemyPlayer?.race,
			westScore: sim.score.west,
			eastScore: sim.score.east,
			mvpBuilding: mvp?.name
		}).then((outcome) => {
			if (outcome) {
				lastEarnedScore = outcome.scoreDelta;
				lastEarnedXp = outcome.rewardSummary?.xpEarned ?? null;
			}
		});
		if (isDailyMode && won) {
			const spec = getDailyChallengeSpec();
			const hpRatio = (sim.castles.west.hp ?? 0) / Math.max(1, sim.castles.west.maxHp ?? 14000);
			const dailyScore = calculateDailyScore({
				won: true,
				durationSec,
				castleHpRatio: hpRatio,
				botDifficulty: spec.botDifficulty,
				income: sim.economySystem.calculateIncome('west', sim.players.west)
			});
			void submitDailyResult(spec, {
				score: dailyScore,
				durationSec,
				race: formatRaceName(myPlayer?.race ?? spec.westRace)
			});
		}
	});

	let uiTick = $state(0);
	let selectedBuildingId = $state<string | null>(null);
	let selectedPlacedBuildingId = $state<string | null>(null);
	let itemTargetingSlot = $state<number | null>(null);
	let selectedUnitId = $state<string | null>(null);
	let selectedEntity = $state<SelectedEntity>(null);
	let controlledPlayerSlot = $state<number>(1);
	let lastSpaceTime = 0;
	let lastEnterTime = 0;

	function selectOwnWorker(centerCamera = false) {
		const targetPlayer = controlledPlayer;
		selectedBuildingId = null;
		selectedPlacedBuildingId = null;
		selectedUnitId = null;
		selectedEntity = { type: 'worker', playerSlot: targetPlayer.slot };
		sound.playWorkerVoice(targetPlayer.race);
		if (centerCamera && targetPlayer.worker) {
			renderer?.setCamera(targetPlayer.worker.x, targetPlayer.worker.y);
		}
		uiTick = sim.stateVersion;
	}

	function selectOwnCastle(centerCamera = false) {
		const targetPlayer = controlledPlayer;
		const castle = sim.castles[targetPlayer.team];
		selectedBuildingId = null;
		selectedPlacedBuildingId = null;
		selectedUnitId = null;
		selectedEntity = { type: 'castle', team: targetPlayer.team };
		if (centerCamera && castle) {
			renderer?.setCamera(castle.x, castle.y);
		}
		uiTick = sim.stateVersion;
	}

	let onlineLocalTeam = $state<'west' | 'east'>('west');
	let onlineLocalSlot = $state<number>(1);
	let localTeam = $derived<'west' | 'east'>(matchSync ? onlineLocalTeam : 'west');
	let isBotVsBot = $derived(
		!matchSync &&
			(Boolean(sim.config.botVsBot) ||
				(sim.allPlayers?.length > 0 && sim.allPlayers.every((p) => p.isBot)))
	);

	function getControllablePlayerBySlot(slot: number | null | undefined): PlayerState | null {
		if (slot == null) return null;
		const list = sim.allPlayers?.length ? sim.allPlayers : [sim.players.west, sim.players.east];
		const found = list.find((p) => p.slot === slot);
		if (!found) return null;
		if (isBotVsBot || isSpectatorView) return found;
		if (matchSync) return found.slot === onlineLocalSlot ? found : null;
		if (found.team === localTeam) return found;
		return null;
	}

	let controlledPlayer = $derived.by(() => {
		const _tick = uiTick;
		if (matchSync && !isOnlineSpectator) {
			return (
				sim.allPlayers?.find((p) => p.slot === onlineLocalSlot) ??
				(localTeam === 'east' ? sim.players.east : sim.players.west)
			);
		}
		if (selectedEntity?.type === 'worker' && selectedEntity.playerSlot != null) {
			const match = getControllablePlayerBySlot(selectedEntity.playerSlot);
			if (match) return match;
		}
		const fromSlot = getControllablePlayerBySlot(controlledPlayerSlot);
		if (fromSlot) return fromSlot;
		return localTeam === 'east' ? sim.players.east : sim.players.west;
	});

	$effect(() => {
		const race = controlledPlayer?.race;
		if (race) {
			settings.syncAdaptiveCursorRace(race);
		}
	});

	const routeOnlineCommand: BattleCommandRouter = (type, payload = {}) => {
		if (!matchSync || isOnlineSpectator || (onlineSession && !onlineSession.isPlaying)) {
			return false;
		}
		void matchSync.dispatch(type, {
			team: controlledPlayer.team,
			playerSlot: controlledPlayer.slot,
			...payload
		});
		uiTick = sim.stateVersion;
		return true;
	};
	setContext(BATTLE_COMMAND_ROUTER_KEY, routeOnlineCommand);

	function dispatchCommand(
		type: string,
		payload: Record<string, unknown>,
		offlineAction: () => boolean,
		onSuccess?: () => void
	): boolean {
		if (isSpectatorView) return false;
		if (matchSync) {
			routeOnlineCommand(type, payload);
			onSuccess?.();
			return true;
		}
		const ok = offlineAction();
		if (ok) {
			onSuccess?.();
			uiTick = sim.stateVersion;
		}
		return ok;
	}

	function selectBotControl(slot: number, centerCamera = false) {
		const target = getControllablePlayerBySlot(slot);
		if (!target) return;
		const targetSlot = target.slot ?? slot;
		const alreadySelected =
			selectedEntity?.type === 'worker' && selectedEntity.playerSlot === targetSlot;
		controlledPlayerSlot = targetSlot;
		selectedBuildingId = null;
		isRescueTargeting = false;
		selectedPlacedBuildingId = null;
		selectedUnitId = null;
		selectedEntity = { type: 'worker', playerSlot: targetSlot };
		sound.playWorkerVoice(target.race);
		if ((centerCamera || alreadySelected) && target.worker) {
			renderer?.setCamera(target.worker.x, target.worker.y);
		}
		uiTick = sim.stateVersion;
	}
	let isRadialOpen = $state(false);
	let radialCategory = $state<'army' | 'special' | 'abilities'>('army');

	function toggleRadial(category: 'army' | 'special' | 'abilities') {
		if (isRadialOpen && radialCategory === category) {
			isRadialOpen = false;
		} else {
			radialCategory = category;
			isRadialOpen = true;
		}
	}

	// RTS Camera Viewport state
	let cameraX = $state(800);
	let cameraY = $state(1200);
	let zoom = $state(0.85);

	// Match Lifecycle Phases
	type MatchPhase = 'SETUP' | 'COUNTDOWN' | 'BATTLE';
	let matchPhase = $state<MatchPhase>('SETUP');
	let countdownSeconds = $state(10);
	let countdownTimer: ReturnType<typeof setInterval> | null = null;
	let chosenWestRace = $state<string | null>(null);
	let onlinePickedRace = $state<string | null>(null);
	let onlineRacePickError = $state<string | null>(null);
	let onlineResumeSent = false;
	let onlineCountdownTimer: ReturnType<typeof setInterval> | null = null;

	let isForgeOpen = $state(false);
	let isCommanderOpen = $state(false);
	let isGuideOpen = $state(false);
	let isShopOpen = $state(false);
	let isSettingsOpen = $state(false);
	let isPauseMenuOpen = $state(false);
	let isLeaveModalOpen = $state(false);
	let isHelpOpen = $state(false);

	function openExclusiveModal(
		target: 'forge' | 'commander' | 'guide' | 'shop' | 'help' | 'settings',
		toggle = false
	): void {
		const alreadyOpen =
			(target === 'forge' && isForgeOpen) ||
			(target === 'commander' && isCommanderOpen) ||
			(target === 'guide' && isGuideOpen) ||
			(target === 'shop' && isShopOpen) ||
			(target === 'help' && isHelpOpen) ||
			(target === 'settings' && isSettingsOpen);

		isForgeOpen = false;
		isCommanderOpen = false;
		isGuideOpen = false;
		isShopOpen = false;
		isHelpOpen = false;
		isSettingsOpen = false;

		if (toggle && alreadyOpen) return;

		if (target === 'forge') isForgeOpen = true;
		else if (target === 'commander') isCommanderOpen = true;
		else if (target === 'guide') isGuideOpen = true;
		else if (target === 'shop') isShopOpen = true;
		else if (target === 'help') isHelpOpen = true;
		else if (target === 'settings') isSettingsOpen = true;
	}
	let pendingLeaveUrl = $state<string | null>(null);
	let allowNavigation = false;

	function openPauseMenu() {
		if (!matchSync) {
			sim.isRunning = false;
		}
		isPauseMenuOpen = true;
		uiTick = sim.stateVersion;
	}

	function resumeFromPauseMenu() {
		isPauseMenuOpen = false;
		if (!matchSync) {
			sim.isRunning = true;
		}
		uiTick = sim.stateVersion;
	}

	function handleRestartMatch() {
		isPauseMenuOpen = false;
		dispatchCommand('RESTART_MATCH', {}, () => {
			handleStartNewMatch(sim.config);
			return true;
		});
	}

	function handleSurrender() {
		isPauseMenuOpen = false;
		dispatchCommand('SURRENDER', {}, () => {
			const loseTeam = isBotVsBot ? controlledPlayer.team : localTeam;
			sim.forfeitTeam(loseTeam);
			return true;
		});
		uiTick = sim.stateVersion;
	}

	let animFrameId: number;
	let unlistenSequences: (() => void) | null = null;
	let unlistenAudio: (() => void) | null = null;
	let isOnlineHost = $state(false);
	let peerOnline = $state(false);
	let peerPingMs = $state<number | null>(null);
	let networkNotice = $state<string | null>(null);
	let desyncLogCopied = $state(false);
	let isDesyncPaused = $state(false);
	let isDesyncRecoveryFailed = $state(false);
	let desyncTick = $state<number | null>(null);
	let desyncRecovery = $state<OnlineDesyncRecoveryStatus | null>(null);
	let desyncCopyTimer: ReturnType<typeof setTimeout> | null = null;
	const heldPanKeys = new Set<string>();

	function handleCopyDesyncLog() {
		const report = onlineSession?.getSyncDiagnosticLog() ?? networkNotice ?? '';
		if (!report) return;
		const markCopied = () => {
			desyncLogCopied = true;
			if (desyncCopyTimer) clearTimeout(desyncCopyTimer);
			desyncCopyTimer = setTimeout(() => {
				desyncLogCopied = false;
			}, 2500);
		};
		if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
			void navigator.clipboard
				.writeText(report)
				.then(markCopied)
				.catch(() => {});
		}
	}

	function syncKeyboardPan() {
		const allowWasd = settings.controlPreset === 'islands-of-nonsense';
		renderer?.setKeyboardPan({
			left: heldPanKeys.has('ArrowLeft') || (allowWasd && heldPanKeys.has('a')),
			right: heldPanKeys.has('ArrowRight') || (allowWasd && heldPanKeys.has('d')),
			up: heldPanKeys.has('ArrowUp') || (allowWasd && heldPanKeys.has('w')),
			down: heldPanKeys.has('ArrowDown') || (allowWasd && heldPanKeys.has('s'))
		});
	}

	function clearHeldPanKeys() {
		if (heldPanKeys.size === 0) return;
		heldPanKeys.clear();
		renderer?.clearKeyboardPan();
	}

	$effect(() => {
		if (
			isForgeOpen ||
			isCommanderOpen ||
			isShopOpen ||
			isSettingsOpen ||
			isPauseMenuOpen ||
			isLeaveModalOpen ||
			isHelpOpen ||
			matchPhase !== 'BATTLE'
		) {
			clearHeldPanKeys();
		}
	});

	function handleKeyUp(e: KeyboardEvent) {
		handleArenaKeyUp(e, heldPanKeys, syncKeyboardPan);
	}

	function handleKeyDown(e: KeyboardEvent) {
		const isWorkerGridActive =
			selectedEntity?.type === 'worker' &&
			!selectedPlacedBuildingId &&
			!(
				isForgeOpen ||
				isCommanderOpen ||
				isGuideOpen ||
				isShopOpen ||
				isSettingsOpen ||
				isHelpOpen
			);
		handleArenaKeyDown(e, {
			isDesyncBlocked: isDesyncPaused && !isLeaveModalOpen,
			isSpectatorView,
			isBattlePhase: matchPhase === 'BATTLE',
			controlPreset: settings.controlPreset,
			heldPanKeys,
			isBlinkTargeting,
			isRescueTargeting,
			isRadialOpen,
			isHelpOpen,
			isPauseMenuOpen,
			isForgeOpen,
			isCommanderOpen,
			isGuideOpen,
			isShopOpen,
			isSettingsOpen,
			isLeaveModalOpen,
			hasActiveSelectionOrItemTarget:
				selectedBuildingId !== null ||
				selectedPlacedBuildingId !== null ||
				selectedUnitId !== null ||
				selectedEntity !== null ||
				itemTargetingSlot !== null,
			isWorkerGridActive,
			canDoubleTapSpace: () => {
				const now = Date.now();
				const dbl = now - lastSpaceTime < 350;
				lastSpaceTime = now;
				return dbl;
			},
			canDoubleTapEnter: () => {
				const now = Date.now();
				const dbl = now - lastEnterTime < 350;
				lastEnterTime = now;
				return dbl;
			},
			syncKeyboardPan,
			cancelBlink: () => {
				isBlinkTargeting = false;
			},
			cancelRescue: () => {
				isRescueTargeting = false;
			},
			closeRadial: () => {
				isRadialOpen = false;
			},
			closeHelp: () => {
				isHelpOpen = false;
			},
			resumeFromPauseMenu,
			clearAllSelectionsAndModals: () => {
				selectedBuildingId = null;
				selectedPlacedBuildingId = null;
				selectedUnitId = null;
				selectedEntity = null;
				itemTargetingSlot = null;
				isForgeOpen = false;
				isCommanderOpen = false;
				isGuideOpen = false;
				isShopOpen = false;
				isSettingsOpen = false;
				isHelpOpen = false;
			},
			openPauseMenu,
			openExclusiveModal,
			fireCastleCannon: (mode) => {
				const activePlayer = controlledPlayer;
				const activeTeam = activePlayer.team;
				if (sim.canFireCastleCannon(activeTeam, mode, activePlayer)) {
					dispatchCommand(
						'CASTLE_SHOT',
						{ targetId: mode },
						() => sim.fireCastleCannon(activeTeam, mode, activePlayer).fired
					);
				} else {
					sound.playErrorResource();
				}
			},
			selectOwnWorker,
			selectOwnCastle,
			togglePause: () => {
				if (isOnlineSpectator) return false;
				if (matchSync) {
					if (onlineSession && !onlineSession.isPlaying) return true;
					void matchSync.dispatch(sim.isRunning ? 'PAUSE' : 'RESUME');
					battleAnnouncer.announce(
						sim.isRunning ? t('arena.pauseSent') : t('arena.resumeSent'),
						'polite'
					);
				} else {
					sim.isRunning = !sim.isRunning;
					battleAnnouncer.announce(
						sim.isRunning ? t('arena.resumed') : t('arena.paused'),
						'polite'
					);
				}
				uiTick = sim.stateVersion;
				return true;
			},
			activateBlinkTargeting,
			castRaceSkill: () => {
				const targetPlayer = controlledPlayer;
				const activeTeam = targetPlayer.team;
				if (sim.canUseRaceSkill(activeTeam)) {
					dispatchCommand(
						'USE_ABILITY',
						{},
						() => sim.useRaceSkill(activeTeam, targetPlayer),
						() => sound.playUpgrade()
					);
				} else {
					sound.playErrorResource();
				}
			},
			activateRescueTargeting: () => activateRescueStrikeTargeting(true),
			toggleRadial,
			tryRepairSelected: () => {
				if (selectedPlacedBuildingId) {
					const bld = sim.buildings.find((b) => b.instanceId === selectedPlacedBuildingId);
					if (bld && (isBotVsBot || bld.team === localTeam) && bld.hp < bld.maxHp) {
						const owner = getControllablePlayerBySlot(bld.playerSlot) ?? sim.players[bld.team];
						dispatchCommand(
							'REPAIR',
							{ team: bld.team, targetId: selectedPlacedBuildingId },
							() => sim.repairBuilding(bld.team, selectedPlacedBuildingId!, owner),
							() => {
								sound.playRepair();
								sound.playWorkerVoice(owner.race);
							}
						);
						return true;
					}
				}
				if (
					selectedEntity?.type === 'castle' &&
					(isBotVsBot || selectedEntity.team === localTeam)
				) {
					const cTeam = selectedEntity.team;
					if (sim.castles[cTeam].hp < sim.castles[cTeam].maxHp) {
						const owner = controlledPlayer.team === cTeam ? controlledPlayer : sim.players[cTeam];
						dispatchCommand(
							'REPAIR',
							{ team: cTeam, targetId: `castle_${cTeam}` },
							() => sim.repairBuilding(cTeam, `castle_${cTeam}`, owner),
							() => {
								sound.playRepair();
								sound.playWorkerVoice(owner.race);
							}
						);
						return true;
					}
				}
				return false;
			}
		});
	}

	function activateBlinkTargeting() {
		if (isSpectatorView) return;
		const activePlayer = controlledPlayer;
		if (!sim.canTeleportWorker(activePlayer.team, activePlayer)) {
			isBlinkTargeting = false;
			sound.playErrorResource();
			return;
		}
		isRescueTargeting = false;
		selectedBuildingId = null;
		isBlinkTargeting = !isBlinkTargeting;
	}

	function executeBlinkAtWorld(worldX: number, worldY: number) {
		if (isSpectatorView) return;
		const activePlayer = controlledPlayer;
		const activeTeam = activePlayer.team;
		isBlinkTargeting = false;
		if (!sim.canTeleportWorker(activeTeam, activePlayer)) {
			sound.playErrorResource();
			return;
		}
		dispatchCommand(
			'ORDER_WORKER_MOVE',
			{ team: activeTeam, playerSlot: activePlayer.slot, targetId: 'blink', worldX, worldY },
			() => sim.teleportWorker(activeTeam, worldX, worldY, activePlayer),
			() => {
				sound.playUpgrade();
				sound.playWorkerVoice(activePlayer.race);
			}
		);
	}

	function executeRescueStrikeAtWorld(worldX: number, worldY: number) {
		if (isSpectatorView) return;
		const activePlayer = controlledPlayer;
		const activeTeam = activePlayer.team;
		if (!sim.canUseRescueStrike(activeTeam, activePlayer)) {
			isRescueTargeting = false;
			sound.playErrorResource();
			return;
		}
		if (!sim.isPointOnIsland(activeTeam, worldX, worldY, 0)) {
			sim.addFloatingText(t('arena.onlyOwnIsland'), worldX, worldY - 25, '#ef4444');
			sound.playErrorResource();
			uiTick = sim.stateVersion;
			return;
		}
		isRescueTargeting = false;
		const wx = Math.round(worldX);
		const wy = Math.round(worldY);
		const workerDist = activePlayer.worker
			? Math.hypot(activePlayer.worker.x - wx, activePlayer.worker.y - wy)
			: 0;
		dispatchCommand(
			'RESCUE_STRIKE',
			{ worldX: wx, worldY: wy },
			() => Boolean(sim.triggerRescueStrike(activeTeam, activePlayer, wx, wy)),
			() => (workerDist <= 500 ? sound.playRescueStrike() : sound.playWorkerAck())
		);
	}

	function activateRescueStrikeTargeting(allowDoubleTapSelfCast = false) {
		if (isSpectatorView) return;
		const activePlayer = controlledPlayer;
		const activeTeam = activePlayer.team;
		if (!sim.canUseRescueStrike(activeTeam, activePlayer)) {
			isRescueTargeting = false;
			sound.playErrorResource();
			return;
		}
		const now = Date.now();
		if (allowDoubleTapSelfCast && (isRescueTargeting || now - lastRescueHotkeyMs < 400)) {
			lastRescueHotkeyMs = 0;
			const castle = sim.castles[activeTeam];
			executeRescueStrikeAtWorld(castle.x, castle.y);
			return;
		}
		lastRescueHotkeyMs = now;
		selectedBuildingId = null;
		isRescueTargeting = true;
	}

	function handleUpgradeBuilding(instanceId: string, targetDefId: string) {
		const bld = sim.buildings.find((b) => b.instanceId === instanceId);
		const targetTeam = bld?.team ?? controlledPlayer.team;
		const owner =
			(bld?.playerSlot ? getControllablePlayerBySlot(bld.playerSlot) : null) ??
			(controlledPlayer.team === targetTeam ? controlledPlayer : sim.players[targetTeam]);
		const ok = dispatchCommand(
			'UPGRADE',
			{ targetId: instanceId, buildingType: targetDefId },
			() => sim.upgradeBuilding(targetTeam, instanceId, targetDefId, owner),
			() => sound.playUpgrade()
		);
		if (!ok) {
			sound.playErrorResource();
		}
	}

	function handleSellBuilding(instanceId: string) {
		const bld = sim.buildings.find((b) => b.instanceId === instanceId);
		const targetTeam = bld?.team ?? controlledPlayer.team;
		const owner =
			(bld?.playerSlot ? getControllablePlayerBySlot(bld.playerSlot) : null) ??
			(controlledPlayer.team === targetTeam ? controlledPlayer : sim.players[targetTeam]);
		dispatchCommand(
			'SELL',
			{ targetId: instanceId },
			() => sim.sellBuilding(targetTeam, instanceId, owner),
			() => {
				sound.playCoin();
				selectedPlacedBuildingId = null;
				selectedEntity = { type: 'worker', playerSlot: owner.slot };
			}
		);
	}

	function handleContinueConstruction(instanceId: string) {
		const bld = sim.buildings.find((b) => b.instanceId === instanceId);
		const targetTeam = bld?.team ?? controlledPlayer.team;
		const owner =
			(bld?.playerSlot ? getControllablePlayerBySlot(bld.playerSlot) : null) ??
			(controlledPlayer.team === targetTeam ? controlledPlayer : sim.players[targetTeam]);
		dispatchCommand(
			'CONTINUE_BUILD',
			{ targetId: instanceId },
			() => sim.continueConstruction(targetTeam, instanceId, owner),
			() => {
				sound.playWorkerAck();
				sound.playWorkerVoice(owner.race);
			}
		);
	}

	onMount(async () => {
		perfMonitor.attachSim(sim);
		botAI = new BotAI(sim);
		bindArenaAudioBridge(sim);
		const searchParams =
			typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
		const urlMode = searchParams?.get('mode');
		const urlRoom = searchParams?.get('room');
		const isReplayParam = searchParams?.get('replay') === '1';
		isDailyMode = urlMode === 'daily';

		if (isReplayParam) {
			const consumed = consumePendingReplay();
			if (consumed.data) {
				startReplayPlayback(consumed.data);
			} else {
				const saved = storage.getJSON<Partial<SimulationConfig>>('match_settings', {});
				handleStartNewMatch(resolveBattleLaunchConfig(urlMode, saved));
			}
		} else if (urlRoom) {
			isSettingsOpen = false;
			matchPhase = 'BATTLE';
			const { startOnlineBattleSession } = await import('$lib/net/onlineBattleSession');
			onlineSession = await startOnlineBattleSession(urlRoom, searchParams?.get('host') === '1', {
				sim,
				onSimInitialized: (nextSim, init) => {
					sim = nextSim;
					isOnlineSpectator = init.isSpectator;
					onlineLocalTeam = init.localTeam;
					onlineLocalSlot = init.localSlot;
					controlledPlayerSlot = init.localSlot;
					cameraX = init.cameraX;
					cameraY = init.cameraY;
					if (!init.isSpectator) attachReplayRecorder(sim);
					perfMonitor.attachSim(sim);
					bindArenaAudioBridge(sim);
					if (init.isPlaying && nextSim.allPlayers.some((p) => !p.isBot && p.pendingRacePick)) {
						startOnlineCountdown();
					} else {
						clearOnlineCountdownTimer();
						matchPhase = 'BATTLE';
					}
					uiTick = sim.stateVersion;
				},
				onSimResynced: (nextSim) => {
					sim = nextSim;
					if (!isOnlineSpectator) attachReplayRecorder(sim);
					perfMonitor.attachSim(sim);
					bindArenaAudioBridge(sim);
					renderer?.setSimulation(sim);
					if (networkNotice?.includes('розсинхронізація')) {
						networkNotice = null;
					}
					uiTick = sim.stateVersion;
				},
				onHostChange: (host) => {
					isOnlineHost = host;
				},
				onPeerStatusChange: (status) => {
					peerOnline = status.peerOnline;
					if (status.notice !== undefined) {
						networkNotice = status.notice;
					}
				},
				onPeerPing: (rtt) => {
					peerPingMs = rtt;
				},
				onDesync: (tick) => {
					desyncTick = tick;
					networkNotice = t('arena.desyncWarn', { tick });
				},
				onDesyncPauseChange: (paused, failed) => {
					isDesyncPaused = paused;
					isDesyncRecoveryFailed = failed;
					if (!paused) desyncRecovery = null;
					uiTick = sim.stateVersion;
				},
				onDesyncRecoveryChange: (status) => {
					desyncRecovery = status;
					desyncTick = status.tick;
					isDesyncPaused = status.phase !== 'resumed';
					isDesyncRecoveryFailed = status.phase === 'failed';
					uiTick = sim.stateVersion;
				},
				onGone: (reason) => {
					clearOnlineCountdownTimer();
					networkNotice = t('arena.netEnded', { reason });
				},
				onCommandApplied: (move) => {
					if (move.type === 'SET_RACE' && matchPhase === 'COUNTDOWN') {
						if (
							onlinePickedRace &&
							controlledPlayer.pendingRacePick &&
							move.payload?.playerSlot === controlledPlayer.slot
						) {
							onlinePickedRace = null;
							onlineRacePickError = t('arena.raceTakenUr');
							sound.playErrorResource();
						} else if (!sim.allPlayers.some((p) => !p.isBot && p.pendingRacePick)) {
							void finalizeOnlineCountdown();
						}
					} else if (move.type === 'RESUME' && matchPhase === 'COUNTDOWN') {
						clearOnlineCountdownTimer();
						matchPhase = 'BATTLE';
						onlinePickedRace = null;
						onlineRacePickError = null;
						sim.isRunning = true;
						sound.playHorn();
						renderer?.resetCastleVisuals();
					} else if (move.type === 'NEXT_ROUND' || move.type === 'RESTART_MATCH') {
						if (move.type === 'RESTART_MATCH') {
							matchInstanceSeq++;
							matchStartedAtMs = Date.now();
							recordedReplayActions = [];
							savedSerializedReplay = null;
						}
						selectedBuildingId = null;
						selectedPlacedBuildingId = null;
						selectedUnitId = null;
						selectedEntity = null;
						isCommanderOpen = false;
						isForgeOpen = false;
						isShopOpen = false;
						renderer?.resetCastleVisuals();
						if (
							!isReplayMode &&
							!sim.gameModeConfig?.allRandom &&
							!sim.config.allRandom &&
							!sim.config.botVsBot
						) {
							for (const p of sim.allPlayers) {
								if (!p.isBot) {
									p.pendingRacePick = true;
								}
							}
							sim.syncCastleRaces();
							startOnlineCountdown(15);
						}
					}
					uiTick = sim.stateVersion;
				},
				onMatchStarted: (nextSim, localSlot, isSpectator, nextLocalTeam) => {
					sim = nextSim;
					isOnlineSpectator = isSpectator;
					onlineLocalTeam = nextLocalTeam;
					onlineLocalSlot = localSlot;
					controlledPlayerSlot = localSlot;
					if (!isSpectator) {
						cameraX = nextLocalTeam === 'east' ? 5600 : 1600;
						cameraY = 1200;
						renderer?.setCamera(cameraX, cameraY);
					}
					if (!isSpectator) attachReplayRecorder(sim);
					perfMonitor.attachSim(sim);
					bindArenaAudioBridge(sim);
					renderer?.setSimulation(sim);
					renderer?.resetCastleVisuals();
					if (nextSim.allPlayers.some((p) => !p.isBot && p.pendingRacePick)) {
						startOnlineCountdown();
					} else {
						clearOnlineCountdownTimer();
						matchPhase = 'BATTLE';
						sim.isRunning = true;
						sound.playHorn();
					}
					uiTick = sim.stateVersion;
				},
				onErrorNotice: (msg) => {
					networkNotice = msg;
				}
			});
			matchSync = onlineSession?.matchSync ?? null;
			if (!onlineSession && searchParams?.get('host') !== '1') {
				cameraX = 5600;
				cameraY = 1200;
			}
		} else {
			isSettingsOpen = false;
			const saved = storage.getJSON<Partial<SimulationConfig>>('match_settings', {});
			handleStartNewMatch(resolveBattleLaunchConfig(urlMode, saved));
		}

		if (!canvasEl) return;
		renderer = new ArenaRenderer({
			canvas: canvasEl,
			sim,
			graphicsStyle: settings.graphicsStyle,
			onCameraChange: (cx: number, cy: number, cz: number) => {
				cameraX = cx;
				cameraY = cy;
				zoom = cz;
			},
			onWorkerCommand: (cmd) => {
				if (!matchSync || isOnlineSpectator) return false;
				if (cmd.type === 'MOVE_WORKER' || cmd.type === 'ORDER_WORKER_MOVE') {
					return routeOnlineCommand(cmd.type, {
						worldX: Math.round(cmd.worldX),
						worldY: Math.round(cmd.worldY)
					});
				}
				return routeOnlineCommand(cmd.type, { targetId: cmd.targetId });
			},
			onTileClick: (tileX: number, tileY: number, shiftKey = false) => {
				if (selectedBuildingId && !isSpectatorView) {
					const shouldQueue = settings.buildQueueMode === 'convenient' ? !shiftKey : shiftKey;

					if (matchSync) {
						if (onlineSession && !onlineSession.isPlaying) return;
						void matchSync.dispatch('BUILD', {
							buildingType: selectedBuildingId,
							x: tileX,
							y: tileY,
							shiftKey: shouldQueue
						});
						sound.playBuild();
						sound.playWorkerVoice(controlledPlayer.race);
						if (!shiftKey) {
							selectedBuildingId = null;
							selectedPlacedBuildingId = null;
							selectedEntity = { type: 'worker', playerSlot: controlledPlayer.slot };
						}
					} else {
						const activeP = controlledPlayer;
						const success = sim.build(
							activeP.team,
							selectedBuildingId,
							tileX,
							tileY,
							'top',
							activeP,
							shouldQueue
						);
						if (success) {
							sound.playBuild();
							sound.playWorkerVoice(activeP.race);
							if (!shiftKey) {
								selectedBuildingId = null;
								selectedPlacedBuildingId = null;
								selectedEntity = { type: 'worker', playerSlot: activeP.slot };
							}
							uiTick = sim.stateVersion;
						} else {
							sound.playErrorResource();
						}
					}
				} else {
					const existing = sim.buildings.find((b) => b.tileX === tileX && b.tileY === tileY);
					selectedPlacedBuildingId = existing ? existing.instanceId : null;
					selectedEntity = existing ? { type: 'building', instanceId: existing.instanceId } : null;
					if (existing && (isBotVsBot || isSpectatorView)) {
						controlledPlayerSlot =
							existing.playerSlot ??
							sim.players[existing.team].slot ??
							(existing.team === 'east' ? 2 : 1);
					}
					uiTick = sim.stateVersion;
				}
			},
			onSelectEntity: (entity: SelectedEntity) => {
				selectedEntity = entity;
				if (entity?.type === 'building') {
					selectedPlacedBuildingId = entity.instanceId;
					selectedUnitId = null;
					selectedBuildingId = null;
					if (isBotVsBot || isSpectatorView) {
						const b = sim.buildings.find((bld) => bld.instanceId === entity.instanceId);
						if (b) {
							controlledPlayerSlot =
								b.playerSlot ?? sim.players[b.team].slot ?? (b.team === 'east' ? 2 : 1);
						}
					}
				} else if (entity?.type === 'unit') {
					selectedUnitId = entity.instanceId;
					selectedPlacedBuildingId = null;
					selectedBuildingId = null;
					const selectedUnit = sim.units.find((u) => u.instanceId === entity.instanceId);
					if (selectedUnit) {
						sound.playUnitVoice(selectedUnit.defId);
					}
				} else if (entity?.type === 'worker') {
					selectedPlacedBuildingId = null;
					selectedUnitId = null;
					const workerOwner =
						(entity.playerSlot != null ? getControllablePlayerBySlot(entity.playerSlot) : null) ??
						controlledPlayer;
					if (entity.playerSlot != null && getControllablePlayerBySlot(entity.playerSlot)) {
						controlledPlayerSlot = entity.playerSlot;
					}
					sound.playWorkerVoice(workerOwner.race);
				} else if (entity?.type === 'castle') {
					selectedPlacedBuildingId = null;
					selectedUnitId = null;
					if (isBotVsBot || isSpectatorView) {
						controlledPlayerSlot =
							sim.players[entity.team].slot ?? (entity.team === 'east' ? 2 : 1);
					}
				} else {
					selectedPlacedBuildingId = null;
					selectedUnitId = null;
				}
				uiTick = sim.stateVersion;
			},
			getSelectedEntity: () => selectedEntity,
			getSelectedBuildingDefId: () => selectedBuildingId,
			getSelectedPlacedBuildingId: () => selectedPlacedBuildingId,
			getActiveControlPlayer: () => controlledPlayer,
			getControllableSlots: () => {
				if (isBotVsBot || isSpectatorView) return null;
				if (matchSync) return new Set([onlineLocalSlot]);
				return new Set(
					(sim.allPlayers?.length ? sim.allPlayers : [sim.players.west, sim.players.east])
						.filter((p) => p.team === localTeam && typeof p.slot === 'number')
						.map((p) => p.slot as number)
				);
			},
			getIsRescueTargeting: () => isRescueTargeting,
			getSpectatorVision: () => (isSpectatorView ? spectatorVision : null),
			onRescueTargetClick: (worldX: number, worldY: number) => {
				executeRescueStrikeAtWorld(worldX, worldY);
			},
			onCancelRescueTargeting: () => {
				isRescueTargeting = false;
			},
			getIsBlinkTargeting: () => isBlinkTargeting,
			onBlinkTargetClick: (worldX: number, worldY: number) => {
				executeBlinkAtWorld(worldX, worldY);
			},
			onCancelBlinkTargeting: () => {
				isBlinkTargeting = false;
			},
			getIsItemTargeting: () => itemTargetingSlot !== null,
			onItemTargetClick: (worldX: number, worldY: number, alliedWorkerSlot: number | null) => {
				if (isSpectatorView || itemTargetingSlot === null) return;
				const slotIdx = itemTargetingSlot;
				itemTargetingSlot = null;
				const activeP = controlledPlayer;
				if (alliedWorkerSlot !== null) {
					dispatchCommand(
						'TRANSFER_ITEM',
						{
							team: activeP.team,
							playerSlot: activeP.slot,
							slotIdx,
							targetPlayerSlot: alliedWorkerSlot
						},
						() => sim.transferWorkerItem(activeP.team, slotIdx, alliedWorkerSlot, activeP),
						() => sound.playWorkerAck()
					);
				} else {
					dispatchCommand(
						'DROP_ITEM',
						{ team: activeP.team, playerSlot: activeP.slot, slotIdx, worldX, worldY },
						() => sim.dropWorkerItem(activeP.team, slotIdx, worldX, worldY, activeP),
						() => sound.playWorkerAck()
					);
				}
			},
			onGroundItemClick: (groundItemId: string) => {
				if (isSpectatorView) return;
				const activeP = controlledPlayer;
				dispatchCommand(
					'PICKUP_ITEM',
					{ team: activeP.team, playerSlot: activeP.slot, targetId: groundItemId },
					() => sim.pickupGroundItem(activeP.team, groundItemId, activeP),
					() => sound.playWorkerAck()
				);
			}
		});

		await renderer.init(canvasEl);
		if (!canvasEl) return;
		if (urlRoom) {
			renderer.setCamera(cameraX, cameraY);
		}

		const loopController = new BattleLoopController(
			{
				getSim: () => sim,
				getMatchSync: () => matchSync,
				getServerTargetTick: () => onlineSession?.getTargetTick() ?? null,
				isOnlineSpectator: () => isOnlineSpectator,
				isSettingsOpen: () => isSettingsOpen,
				isReplayMode: () => isReplayMode,
				getReplayData: () => replayData,
				getReplayCursor: () => replayActionCursor,
				setReplayCursor: (next) => {
					replayActionCursor = next;
				},
				stepOfflineBots: (botDt) => {
					if (sim.bots && sim.bots.length > 0) {
						sim.updateBots(botDt);
					} else {
						botAI?.update(botDt);
					}
				},
				onStepsExecuted: (activeSim) => {
					battleAnnouncer.updateFromSimulation(activeSim, localTeam);
				},
				onUiSync: (nextUiTick) => {
					uiTick = nextUiTick;
				}
			},
			performance.now()
		);

		function gameLoop(now: number) {
			loopController.stepFrame(now);
			animFrameId = requestAnimationFrame(gameLoop);
		}

		animFrameId = requestAnimationFrame(gameLoop);

		unlistenSequences = listenForSequences(
			createKeySequence({
				letter: 'l',
				threshold: 5,
				windowMs: 2500,
				onComplete: handleCopyEntityLog
			})
		);
		music.setScene('battle');
	});

	onDestroy(() => {
		music.setScene('menu');
		perfMonitor.detachSim();
		onlineSession?.dispose();
		onlineSession = null;
		if (animFrameId) cancelAnimationFrame(animFrameId);
		if (countdownTimer) clearInterval(countdownTimer);
		if (unlistenSequences) unlistenSequences();
		if (unlistenAudio) unlistenAudio();
		renderer?.destroy();
	});

	function handleCopyEntityLog() {
		const result = logService.getEntityReport(
			sim,
			selectedEntity,
			selectedPlacedBuildingId,
			selectedUnitId
		);

		if (!result) {
			sound.playErrorResource();
			sim.addFloatingText(t('arena.selectObjectFirst'), cameraX, cameraY, '#f87171');
			uiTick = sim.stateVersion;
			return;
		}

		const { report, title } = result;

		if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
			navigator.clipboard.writeText(report).catch(() => {
				const textarea = document.createElement('textarea');
				textarea.value = report;
				document.body.appendChild(textarea);
				textarea.select();
				document.execCommand('copy');
				document.body.removeChild(textarea);
			});
		} else if (typeof document !== 'undefined') {
			const textarea = document.createElement('textarea');
			textarea.value = report;
			document.body.appendChild(textarea);
			textarea.select();
			document.execCommand('copy');
			document.body.removeChild(textarea);
		}

		let fx = cameraX;
		let fy = cameraY - 40;
		if (selectedUnitId || selectedEntity?.type === 'unit') {
			const u = sim.units.find(
				(x) =>
					x.instanceId === (selectedUnitId || (selectedEntity as { instanceId: string }).instanceId)
			);
			if (u) {
				fx = u.x;
				fy = u.y - 35;
			}
		} else if (selectedPlacedBuildingId || selectedEntity?.type === 'building') {
			const b = sim.buildings.find(
				(x) =>
					x.instanceId ===
					(selectedPlacedBuildingId || (selectedEntity as { instanceId: string }).instanceId)
			);
			if (b) {
				fx = b.x + 32;
				fy = b.y - 20;
			}
		} else if (selectedEntity?.type === 'worker') {
			const targetPlayer =
				getControllablePlayerBySlot(selectedEntity.playerSlot) ?? controlledPlayer;
			const w = targetPlayer?.worker;
			if (w) {
				fx = w.x;
				fy = w.y - 30;
			}
		} else if (selectedEntity?.type === 'castle') {
			const c = sim.castles[selectedEntity.team];
			if (c) {
				fx = c.x;
				fy = c.y - 80;
			}
		}

		sound.playCoin();
		sim.addFloatingText(t('arena.logCopied', { title }), fx, fy, '#38bdf8');
		logService.info('ui', `Copied diagnostic log for ${title}`);
		uiTick = sim.stateVersion;
	}

	function handleNextRound() {
		if (isSpectatorView) return;
		if (matchSync) {
			if (sim.matchWinner) {
				void matchSync.dispatch('RESTART_MATCH');
			} else {
				void matchSync.dispatch('NEXT_ROUND', { round: sim.round });
			}
			return;
		}
		if (sim.matchWinner) {
			matchInstanceSeq++;
			matchStartedAtMs = Date.now();
			recordedReplayActions = [];
			savedSerializedReplay = null;
			sim.startNewMatch();
		} else {
			sim.round++;
			sim.resetRound();
		}
		selectedBuildingId = null;
		isRescueTargeting = false;
		selectedPlacedBuildingId = null;
		selectedUnitId = null;
		selectedEntity = null;
		isCommanderOpen = false;
		isForgeOpen = false;
		isShopOpen = false;
		renderer?.resetCastleVisuals();

		if (
			!sim.gameModeConfig?.allRandom &&
			!sim.config.allRandom &&
			!sim.config.botVsBot &&
			!controlledPlayer.isBot
		) {
			controlledPlayer.pendingRacePick = true;
			sim.syncCastleRaces();
			sim.isRunning = false;
			matchPhase = 'COUNTDOWN';
			chosenWestRace = null;
			countdownSeconds = 15;
			if (countdownTimer) clearInterval(countdownTimer);
			countdownTimer = setInterval(() => {
				countdownSeconds--;
				if (countdownSeconds <= 0) {
					finishCountdownAndStartBattle();
				}
			}, 1000);
		} else {
			sim.isRunning = true;
			settings.syncAdaptiveCursorRace(controlledPlayer.race);
		}
		uiTick = sim.stateVersion;
	}

	function handleStartNewMatch(newConfig: SimulationConfig) {
		if (countdownTimer) {
			clearInterval(countdownTimer);
			countdownTimer = null;
		}
		selectedBuildingId = null;
		isRescueTargeting = false;
		selectedPlacedBuildingId = null;
		selectedUnitId = null;
		selectedEntity = null;
		isSettingsOpen = false;
		isPauseMenuOpen = false;
		isCommanderOpen = false;
		isGuideOpen = false;
		isForgeOpen = false;
		isShopOpen = false;

		sim = new Simulation(newConfig);
		isReplayMode = false;
		replayData = null;
		attachReplayRecorder(sim);
		matchInstanceSeq++;
		matchStartedAtMs = Date.now();
		controlledPlayerSlot = sim.players.west?.slot ?? 1;
		sim.isRunning = false;
		perfMonitor.attachSim(sim);
		bindArenaAudioBridge(sim);
		botAI = new BotAI(sim);
		renderer?.setSimulation(sim);
		renderer?.resetCastleVisuals();
		uiTick = sim.stateVersion;

		if (sim.gameModeConfig.allRandom || newConfig.allRandom || newConfig.botVsBot) {
			matchPhase = 'BATTLE';
			sim.isRunning = true;
			sound.playHorn();
		} else if (newConfig.westRace && newConfig.westRace !== 'in_game') {
			if (
				newConfig.westRace !== 'random' &&
				formatRaceName(sim.players.west.race) !== formatRaceName(newConfig.westRace)
			) {
				sim.setPlayerRace('west', newConfig.westRace);
			}
			matchPhase = 'BATTLE';
			sim.isRunning = true;
			sound.playHorn();
		} else {
			if (sim.players.west && !sim.players.west.isBot) {
				sim.players.west.pendingRacePick = true;
				sim.syncCastleRaces();
			}
			matchPhase = 'COUNTDOWN';
			chosenWestRace = null;
			countdownSeconds = 15;
			if (countdownTimer) clearInterval(countdownTimer);
			countdownTimer = setInterval(() => {
				countdownSeconds--;
				if (countdownSeconds <= 0) {
					finishCountdownAndStartBattle();
				}
			}, 1000);
		}
	}

	function handleRequestLeave(targetUrl: string): boolean {
		if (matchPhase === 'BATTLE' && sim.castles.west.hp > 0 && sim.castles.east.hp > 0) {
			if (!matchSync) sim.isRunning = false;
			pendingLeaveUrl = targetUrl;
			isPauseMenuOpen = false;
			isLeaveModalOpen = true;
			uiTick = sim.stateVersion;
			return false;
		}
		return true;
	}

	function handleConfirmLeave() {
		allowNavigation = true;
		isLeaveModalOpen = false;
		const target = pendingLeaveUrl || resolve('/play');
		goto(target);
	}

	function handleCancelLeave() {
		isLeaveModalOpen = false;
		pendingLeaveUrl = null;
		if (
			!matchSync &&
			matchPhase === 'BATTLE' &&
			sim.castles.west.hp > 0 &&
			sim.castles.east.hp > 0
		) {
			sim.isRunning = true;
		}
		uiTick = sim.stateVersion;
	}

	beforeNavigate(({ cancel, to }) => {
		if (allowNavigation) return;
		if (matchPhase === 'BATTLE' && sim.castles.west.hp > 0 && sim.castles.east.hp > 0) {
			cancel();
			if (!matchSync) sim.isRunning = false;
			pendingLeaveUrl = to?.url.pathname || resolve('/play');
			isPauseMenuOpen = false;
			isLeaveModalOpen = true;
			uiTick = sim.stateVersion;
		}
	});

	$effect(() => {
		const handleBeforeUnload = (e: BeforeUnloadEvent) => {
			if (matchPhase === 'BATTLE' && sim.castles.west.hp > 0 && sim.castles.east.hp > 0) {
				e.preventDefault();
				e.returnValue = '';
				return '';
			}
		};
		window.addEventListener('beforeunload', handleBeforeUnload);
		return () => {
			window.removeEventListener('beforeunload', handleBeforeUnload);
		};
	});

	function clearOnlineCountdownTimer() {
		if (onlineCountdownTimer) {
			clearInterval(onlineCountdownTimer);
			onlineCountdownTimer = null;
		}
	}

	async function finalizeOnlineCountdown() {
		const isCoordinator = onlineSession ? onlineSession.isCountdownCoordinator : isOnlineHost;
		if (
			!matchSync ||
			!isCoordinator ||
			onlineResumeSent ||
			(onlineSession && !onlineSession.isPlaying)
		) {
			return;
		}
		onlineResumeSent = true;
		clearOnlineCountdownTimer();
		const pendingHumans = sim.allPlayers.filter((p) => !p.isBot && p.pendingRacePick);
		for (const p of pendingHumans) {
			await matchSync.dispatch('SET_RACE', {
				team: p.team,
				playerSlot: p.slot,
				race: 'random'
			});
			// Fallback spacing only when transport doesn't provide paceOutbound()
			if (!matchSync.transport.paceOutbound) {
				await new Promise((resolveWait) => setTimeout(resolveWait, 90));
			}
		}
		await matchSync.dispatch('RESUME', { tick: 0 });
	}

	function startOnlineCountdown(forceFreshSec?: number) {
		clearOnlineCountdownTimer();
		matchPhase = 'COUNTDOWN';
		onlinePickedRace = null;
		onlineRacePickError = null;
		onlineResumeSent = false;
		countdownSeconds = forceFreshSec ?? onlineSession?.getCountdownRemainingSec() ?? 15;
		sim.isRunning = false;
		const fallbackStartMs = Date.now();
		const fallbackInitialSec = countdownSeconds;

		onlineCountdownTimer = setInterval(() => {
			if (!matchSync || matchPhase !== 'COUNTDOWN' || (onlineSession && !onlineSession.isPlaying)) {
				clearOnlineCountdownTimer();
				return;
			}
			const rem = forceFreshSec === undefined ? onlineSession?.getCountdownRemainingSec() : null;
			if (rem !== null && rem !== undefined) {
				countdownSeconds = rem;
			} else {
				const elapsedSec = Math.floor((Date.now() - fallbackStartMs) / 1000);
				countdownSeconds = Math.max(0, fallbackInitialSec - elapsedSec);
			}
			const allReady = !sim.allPlayers.some((p) => !p.isBot && p.pendingRacePick);
			if (allReady || countdownSeconds <= 0) {
				void finalizeOnlineCountdown();
			}
		}, 250);
	}

	function selectRaceAndStart(race: string) {
		if (matchSync) {
			if (
				(onlineSession && !onlineSession.isPlaying) ||
				!controlledPlayer.pendingRacePick ||
				onlinePickedRace !== null
			) {
				return;
			}
			onlinePickedRace = race;
			onlineRacePickError = null;
			sound.playUpgrade();
			void matchSync.dispatch('SET_RACE', {
				team: controlledPlayer.team,
				playerSlot: controlledPlayer.slot,
				race
			});
			return;
		}
		chosenWestRace = race;
		sound.playUpgrade();
		finishCountdownAndStartBattle();
	}

	function finishCountdownAndStartBattle() {
		if (countdownTimer) {
			clearInterval(countdownTimer);
			countdownTimer = null;
		}
		const finalRace = chosenWestRace || controlledPlayer.race || 'Альянс';
		sim.setPlayerRace(controlledPlayer.team, finalRace, controlledPlayer);
		matchPhase = 'BATTLE';
		sim.isRunning = true;
		sound.playHorn();
		uiTick = sim.stateVersion;
		settings.syncAdaptiveCursorRace(controlledPlayer.race);
	}
</script>

<svelte:window onkeydown={handleKeyDown} onkeyup={handleKeyUp} onblur={clearHeldPanKeys} />

<main class="h-screen w-screen overflow-hidden relative bg-slate-950 select-none">
	<!-- Arena Viewport: Fullscreen Responsive with Pan & Zoom -->
	<div class="w-full h-full bg-[#090d16] flex items-center justify-center relative overflow-hidden">
		<canvas bind:this={canvasEl} class="w-full h-full block cursor-crosshair select-none"></canvas>

		<!-- Top Modular HUD Docks -->
		<TopBar
			{sim}
			{uiTick}
			isOnline={Boolean(matchSync)}
			isSpectator={isSpectatorView}
			activePlayer={controlledPlayer}
			onOpenGuide={() => openExclusiveModal('guide')}
			onOpenSettings={openPauseMenu}
			onBeforeLeave={handleRequestLeave}
		/>

		{#if !isSpectatorView && matchPhase === 'BATTLE'}
			<ArenaQuickDocks
				{sim}
				{uiTick}
				{controlledPlayer}
				{selectedEntity}
				{selectedBuildingId}
				{isBlinkTargeting}
				{isRescueTargeting}
				locale={settings.locale}
				onCastRaceAbility={() => {
					if (
						!routeOnlineCommand('USE_ABILITY', {
							team: controlledPlayer.team,
							playerSlot: controlledPlayer.slot
						})
					) {
						sim.useRaceSkill(controlledPlayer.team, controlledPlayer);
					}
				}}
				onActivateRescue={() => activateRescueStrikeTargeting(false)}
				onActivateBlink={activateBlinkTargeting}
				onSelectWorker={() => selectOwnWorker(true)}
				onToggleRadial={(category) => toggleRadial(category)}
				onSelectQuickBuilding={(bldId) => {
					selectedBuildingId = selectedBuildingId === bldId ? null : bldId;
					selectedPlacedBuildingId = null;
					selectedUnitId = null;
					selectedEntity = {
						type: 'worker',
						playerSlot: controlledPlayer.slot
					};
					uiTick = sim.stateVersion;
				}}
				onSelectCastle={() => selectOwnCastle(true)}
				onFireCannon={(mode) => {
					if (
						!routeOnlineCommand('CASTLE_SHOT', {
							team: controlledPlayer.team,
							playerSlot: controlledPlayer.slot,
							targetId: mode
						})
					) {
						sim.fireCastleCannon(controlledPlayer.team, mode, controlledPlayer);
					}
				}}
				onHoverCannon={(mode) => renderer?.setHoveredCastleCannonMode(mode)}
				onOpenModal={(target) => openExclusiveModal(target)}
			/>
		{/if}

		<ArenaStatusBanners
			{sim}
			{uiTick}
			{matchPhase}
			{controlledPlayer}
			{isSpectatorView}
			{isOnlineSpectator}
			{isBotVsBot}
			{isReplayMode}
			{replayData}
			{isBlinkTargeting}
			{itemTargetingSlot}
			{isRescueTargeting}
			{spectatorVision}
			isOnline={Boolean(matchSync)}
			{localTeam}
			{peerOnline}
			{peerPingMs}
			{networkNotice}
			{desyncLogCopied}
			locale={settings.locale}
			onCancelBlink={() => (isBlinkTargeting = false)}
			onCancelItemTarget={() => (itemTargetingSlot = null)}
			onCancelRescue={() => (isRescueTargeting = false)}
			onSelectSpectatorVision={(vision) => (spectatorVision = vision)}
			onSelectBotControl={selectBotControl}
			onExitReplay={() => {
				allowNavigation = true;
				void goto(resolve('/account'));
			}}
			onCopyDesyncLog={handleCopyDesyncLog}
		/>

		<!-- Desync Recovery Pause Modal -->
		{#if matchSync && isDesyncPaused && !isLeaveModalOpen}
			<DesyncRecoveryModal
				status={desyncRecovery}
				failed={isDesyncRecoveryFailed}
				tick={desyncTick ?? sim.tick}
				copied={desyncLogCopied}
				onRetry={() => matchSync?.retryDesyncRecovery()}
				onCopy={handleCopyDesyncLog}
				onLeave={() => {
					const target = resolve('/play');
					if (handleRequestLeave(target)) void goto(target);
				}}
			/>
		{/if}

		<!-- Pre-Match 15s Countdown & Race Selection Overlay -->
		{#if matchPhase === 'COUNTDOWN'}
			<CountdownRaceOverlay
				{sim}
				{uiTick}
				{controlledPlayer}
				isOnline={Boolean(matchSync)}
				{isOnlineSpectator}
				{onlinePickedRace}
				{onlineRacePickError}
				{countdownSeconds}
				locale={settings.locale}
				onSelectRace={selectRaceAndStart}
			/>
		{/if}

		<!-- Floating Bottom Bar: Buildings Grid, Tooltip, Portrait & Minimap HUD -->
		<BottomBar
			{sim}
			{uiTick}
			{cameraX}
			{cameraY}
			{zoom}
			{selectedEntity}
			{touchControls}
			localTeam={controlledPlayer.team}
			activePlayer={controlledPlayer}
			allowAllTeamsControl={isBotVsBot || isSpectatorView}
			isSpectator={isSpectatorView}
			selectedGroup={selectedEntity?.type === 'group' ? selectedEntity.unitIds : null}
			bind:selectedBuildingId
			bind:selectedPlacedBuildingId
			bind:selectedUnitId
			onSelectBuilding={(id: string | null) => {
				selectedBuildingId = id;
				if (id) {
					selectedPlacedBuildingId = null;
					selectedUnitId = null;
					selectedEntity = { type: 'worker', playerSlot: controlledPlayer.slot };
				}
			}}
			onUpgradeBuilding={handleUpgradeBuilding}
			onSellBuilding={handleSellBuilding}
			onContinueConstruction={handleContinueConstruction}
			onOpenCommander={() => (isCommanderOpen = true)}
			{isBlinkTargeting}
			bind:itemTargetingSlot
			onStartBlinkTargeting={() => activateBlinkTargeting()}
			onQuickDropItem={(slotIdx: number) => {
				if (isSpectatorView) return;
				const activeP = controlledPlayer;
				const w = activeP.worker;
				if (!w) return;
				const wx = Math.round(w.x);
				const wy = Math.round(w.y + 24);
				dispatchCommand(
					'DROP_ITEM',
					{ team: activeP.team, playerSlot: activeP.slot, slotIdx, worldX: wx, worldY: wy },
					() => sim.dropWorkerItem(activeP.team, slotIdx, wx, wy, activeP),
					() => sound.playWorkerAck()
				);
			}}
			onSwapInventorySlots={(fromSlot: number, toSlot: number) => {
				if (isSpectatorView) return;
				const activeP = controlledPlayer;
				dispatchCommand(
					'SWAP_ITEM',
					{ team: activeP.team, playerSlot: activeP.slot, slotIdx: fromSlot, toSlotIdx: toSlot },
					() => sim.swapWorkerInventorySlots(activeP.team, fromSlot, toSlot, activeP)
				);
			}}
			onUseWorkerItem={(slotIdx: number) => {
				if (isSpectatorView) return;
				const activeP = controlledPlayer;
				dispatchCommand('USE_ITEM', { team: activeP.team, playerSlot: activeP.slot, slotIdx }, () =>
					sim.useWorkerItem(activeP.team, slotIdx, activeP)
				);
			}}
			onMinimapClick={(ax: number, ay: number) => renderer?.setCamera(ax, ay)}
			onHoverCastleRange={(mode: 'short' | 'long' | null) =>
				renderer?.setHoveredCastleCannonMode(mode)}
			onClearSelection={() => {
				selectedEntity = null;
				selectedBuildingId = null;
				selectedPlacedBuildingId = null;
				selectedUnitId = null;
				uiTick = sim.stateVersion;
			}}
		/>
	</div>

	{#snippet touchControls()}
		<!-- Viewport & Help Controls under minimap (WCAG 44px touch target) -->
		<div
			class="flex items-center gap-1.5 select-none touch-manipulation"
			data-testid="arena-touch-controls"
		>
			<button
				type="button"
				onclick={() => {
					const nz = Math.min(1.5, zoom + 0.15);
					renderer?.setCamera(cameraX, cameraY, nz);
				}}
				class="min-w-[44px] min-h-[44px] rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow transition active:scale-95 cursor-pointer touch-manipulation"
				title={t('arena.zoomInTitle')}
				aria-label={t('arena.zoomInAria')}
				data-testid="arena-zoom-in"
			>
				<UiIcon name="zoomIn" class="w-4 h-4" />
			</button>
			<button
				type="button"
				onclick={() => {
					const nz = Math.max(0.4, zoom - 0.15);
					renderer?.setCamera(cameraX, cameraY, nz);
				}}
				class="min-w-[44px] min-h-[44px] rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow transition active:scale-95 cursor-pointer touch-manipulation"
				title={t('arena.zoomOutTitle')}
				aria-label={t('arena.zoomOutAria')}
				data-testid="arena-zoom-out"
			>
				<UiIcon name="zoomOut" class="w-4 h-4" />
			</button>
			<button
				type="button"
				onclick={() => {
					const activeCastle = sim.castles[controlledPlayer.team];
					renderer?.setCamera(activeCastle.x, activeCastle.y);
				}}
				class="min-w-[44px] min-h-[44px] rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow transition active:scale-95 cursor-pointer touch-manipulation"
				title={t('arena.centerCastle')}
				aria-label={t('arena.centerCastle')}
				data-testid="arena-center-base"
			>
				<UiIcon name="compass" class="w-4 h-4" />
			</button>
			<button
				type="button"
				onclick={() => (isHelpOpen = true)}
				class="min-w-[44px] min-h-[44px] rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow transition active:scale-95 cursor-pointer touch-manipulation"
				title={t('arena.hotkeysTitle')}
				aria-label={t('arena.hotkeysAria')}
				data-testid="arena-help-btn"
			>
				<UiIcon name="helpCircle" class="w-4 h-4" />
			</button>
		</div>
	{/snippet}

	<ArenaModals
		{sim}
		{uiTick}
		{controlledPlayer}
		{localTeam}
		isOnline={Boolean(matchSync)}
		{isOnlineHost}
		{matchPhase}
		earnedScore={lastEarnedScore}
		earnedXp={lastEarnedXp}
		serializedReplay={savedSerializedReplay}
		bind:isRadialOpen
		{radialCategory}
		bind:isForgeOpen
		bind:isCommanderOpen
		bind:isShopOpen
		bind:isSettingsOpen
		bind:isPauseMenuOpen
		{isLeaveModalOpen}
		bind:isHelpOpen
		bind:isGuideOpen
		onSelectBuildingFromModalOrRadial={(defId, closeTargets) => {
			selectedBuildingId = defId;
			selectedPlacedBuildingId = null;
			selectedUnitId = null;
			selectedEntity = { type: 'worker', playerSlot: controlledPlayer.slot };
			if (closeTargets.radial) isRadialOpen = false;
			if (closeTargets.forge) isForgeOpen = false;
			if (closeTargets.commander) isCommanderOpen = false;
			if (closeTargets.shop) isShopOpen = false;
			uiTick = sim.stateVersion;
		}}
		onStartRescueTargeting={() => activateRescueStrikeTargeting(false)}
		onUpgradeForge={(type) => {
			const activeP = controlledPlayer;
			const ok = dispatchCommand(
				'UPGRADE_FORGE',
				{ forgeType: type },
				() => sim.upgradeForge(activeP.team, type, activeP),
				() => sound.playForgeUpgrade()
			);
			if (!ok) {
				sound.playErrorResource();
			}
		}}
		onSelectCommander={(choice) => {
			if (matchSync) {
				const check = sim.canSelectOrChangeCommander(controlledPlayer.team, controlledPlayer);
				if (!check.allowed) {
					sound.playErrorResource();
					return false;
				}
			}
			return dispatchCommand(
				'SELECT_COMMANDER',
				{ commanderId: choice },
				() => sim.selectPlayerCommander(controlledPlayer.team, choice, controlledPlayer).ok,
				() => sound.playUpgrade()
			);
		}}
		onBuyItem={(itemId) => {
			const activeP = controlledPlayer;
			const ok = dispatchCommand(
				'BUY_ITEM',
				{ itemId },
				() => sim.buyCastleItem(activeP.team, itemId, activeP),
				() => sound.playCoin()
			);
			if (!ok) {
				sound.playErrorResource();
			}
		}}
		onNextRound={handleNextRound}
		onWatchReplay={() => {
			if (!savedSerializedReplay) return;
			const decoded = ReplaySerializer.deserialize(savedSerializedReplay);
			if (decoded.success && decoded.data) {
				startReplayPlayback(decoded.data);
			}
		}}
		onStartNewMatch={handleStartNewMatch}
		onResumeFromPause={resumeFromPauseMenu}
		onRestartMatch={handleRestartMatch}
		onSurrender={handleSurrender}
		onRequestLeave={handleRequestLeave}
		onConfirmLeave={handleConfirmLeave}
		onCancelLeave={handleCancelLeave}
	/>
</main>
