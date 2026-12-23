<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { localName, t } from '$lib/i18n';
	import { settings } from '$lib/services/settings.svelte';
	import { logService } from '$lib/services/logService.svelte';
	import { sound } from '$lib/services/audio';
	import UnitSilhouette from '$lib/components/ui/UnitSilhouette.svelte';
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import {
		LTD_ECONOMY,
		LTD_BUILDERS,
		LTD_BUILDERS_MAP,
		LTD_FIGHTERS_MAP,
		LTD_HEROES,
		LTD_HEROES_MAP,
		LTD_MERCENARIES,
		LTD_WAVES_MAP,
		resolveFighterStats,
		LtdBotAI,
		LtdSimulation,
		LtdMatchSync,
		LtdArenaRenderer
	} from '../entry';
	import { resolveUnitVisualArchetype } from '../renderer/ltdVisualRegistry';
	import type { LtdPickMode, LtdSimulationConfig } from '../types';
	import LtdTopBar from './LtdTopBar.svelte';
	import LtdQuickDocks from './LtdQuickDocks.svelte';
	import LtdMinimap from './LtdMinimap.svelte';
	import LtdAltarModal from './LtdAltarModal.svelte';
	import LtdKingModal from './LtdKingModal.svelte';
	import LtdRewardModal from './LtdRewardModal.svelte';

	let {
		pickMode = 'pr',
		teamSize = 2,
		botDifficulty = 15,
		roomCode = null
	}: {
		pickMode?: LtdPickMode;
		teamSize?: number;
		botDifficulty?: number;
		roomCode?: string | null;
	} = $props();

	let canvasEl: HTMLCanvasElement;
	let renderer: LtdArenaRenderer | null = null;
	let botAI = new LtdBotAI();
	let ltdSync: LtdMatchSync | null = null;
	let rafId = 0;

	function buildInitialConfig(): LtdSimulationConfig {
		const countPerSide = Math.max(1, Math.min(4, teamSize));
		const slots: LtdSimulationConfig['slots'] = [];
		let slotNum = 1;
		for (let i = 0; i < countPerSide; i++) {
			slots.push({
				slot: slotNum,
				team: 'west',
				name: i === 0 ? t('online.defaultPlayerName') : t('ltd.allyName', { n: i }),
				isBot: i > 0,
				botDifficulty
			});
			slotNum++;
		}
		for (let i = 0; i < countPerSide; i++) {
			slots.push({
				slot: slotNum,
				team: 'east',
				name: t('ltd.botName', { n: i + 1 }),
				isBot: true,
				botDifficulty
			});
			slotNum++;
		}
		return {
			pickMode,
			modifiers: { cc: true, hg: true, gg: true },
			slots
		};
	}

	let sim = $state(new LtdSimulation(buildInitialConfig()));
	let localSlot = $state(1);
	let uiVersion = $state(0);
	let camX = $state(600);
	let camY = $state(900);
	let camZoom = $state(0.72);
	let selectedFighterDefId = $state<string | null>(null);
	let selectedPlacedId = $state<string | null>(null);
	let isTeleportTargeting = $state(false);
	let bottomTab = $state<'fighters' | 'mercs' | 'heroes' | 'builders'>('fighters');
	let isAltarOpen = $state(false);
	let isKingOpen = $state(false);
	let isEventsOpen = $state(false);
	let lastPhaseSound = '';
	let lastObservedPhase = '';

	const localPlayer = $derived.by(() => {
		void uiVersion;
		const p = sim.getPlayerBySlot(localSlot) ?? sim.allPlayers[0];
		return p
			? {
					...p,
					altar: { ...p.altar },
					builderPos: { ...p.builderPos },
					builderQueue: [...p.builderQueue],
					fighters: p.fighters.map((f) => ({ ...f }))
				}
			: undefined;
	});

	const simWave = $derived(uiVersion >= 0 ? sim.wave : 1);
	const simPhase = $derived(uiVersion >= 0 ? sim.phase : sim.phase);
	const simChatLog = $derived(uiVersion >= 0 ? [...sim.chatLog] : []);
	const simWinner = $derived(uiVersion >= 0 ? sim.winner : null);
	const simPickMode = $derived(uiVersion >= 0 ? sim.pickMode : sim.pickMode);
	const simAllowBuilderSwap = $derived(
		uiVersion >= 0 && sim.pickMode !== 'pr' && (sim.wave === 1 || sim.modifiers.cb)
	);
	const localKing = $derived(
		uiVersion >= 0 && localPlayer ? { ...sim.kings[localPlayer.team] } : sim.kings.west
	);
	const pendingRewardWave = $derived(
		uiVersion >= 0 && sim.pendingReward && !sim.pendingReward.resolvedBySlot[localSlot]
			? sim.pendingReward.wave
			: null
	);
	const pendingFinalSolo = $derived(uiVersion >= 0 ? sim.pendingFinalSoloChoice : false);
	const allPlayersView = $derived(
		uiVersion >= 0
			? sim.allPlayers.map((p) => ({ ...p, assignedTitles: [...p.assignedTitles] }))
			: []
	);

	const localBuilderDef = $derived.by(() => {
		if (!localPlayer) return null;
		return LTD_BUILDERS_MAP.get(localPlayer.builderId) ?? null;
	});

	const availableFighterDefs = $derived.by(() => {
		void uiVersion;
		if (!localPlayer) return [];
		return sim
			.getAvailableFightersForPlayer(localPlayer)
			.map((id) => LTD_FIGHTERS_MAP.get(id))
			.filter((d): d is NonNullable<typeof d> => Boolean(d));
	});

	const selectedPlaced = $derived.by(() => {
		void uiVersion;
		if (!localPlayer || !selectedPlacedId) return null;
		return localPlayer.fighters.find((f) => f.instanceId === selectedPlacedId) ?? null;
	});

	const selectedPlacedDef = $derived.by(() => {
		if (!selectedPlaced) return null;
		return LTD_FIGHTERS_MAP.get(selectedPlaced.defId) ?? null;
	});

	const selectedPlacedHero = $derived.by(() => {
		if (!selectedPlaced) return null;
		return LTD_HEROES_MAP.get(selectedPlaced.defId) ?? null;
	});

	const currentWaveDef = $derived.by(() => {
		void uiVersion;
		return LTD_WAVES_MAP.get(sim.wave);
	});

	const activeCup = $derived.by(() => {
		void uiVersion;
		return sim.getActiveCup();
	});

	function dispatchCmd(type: string, payload: Record<string, unknown>, localExec: () => boolean) {
		if (ltdSync) {
			void ltdSync.dispatch(type, payload);
			return;
		}
		const ok = localExec();
		if (ok) {
			uiVersion = sim.stateVersion;
		} else {
			sound.playErrorResource();
		}
	}

	async function initOnlineIfRoom(): Promise<void> {
		if (!roomCode) return;
		try {
			const { liveNet } = await import('$lib/net/roomNet');
			const uid = await liveNet.me();
			const info = await liveNet.peekRoom(roomCode);
			const members = (await liveNet.peekMembers(roomCode)) ?? [];
			if (!info) return;

			const players = members.filter((m) => m.role === 'player').sort((a, b) => a.order - b.order);
			const westHumans = players.filter((m) => m.team !== 'east');
			const eastHumans = players.filter((m) => m.team === 'east');
			const targetPerSide = Math.max(
				1,
				Math.min(4, info.config.teamSize ?? 2, Math.max(westHumans.length, eastHumans.length, 1))
			);

			const botDiff =
				typeof info.config.botDifficulty === 'number' ? info.config.botDifficulty : 15;
			const slots: LtdSimulationConfig['slots'] = [];
			const uidToSlot: Record<string, number> = {};
			let sNum = 1;
			for (let i = 0; i < targetPerSide; i++) {
				const h = westHumans[i];
				if (h) uidToSlot[h.uid] = sNum;
				slots.push({
					slot: sNum,
					team: 'west',
					name: h ? h.name : `Bot W${i + 1}`,
					isBot: !h,
					botDifficulty: botDiff
				});
				sNum++;
			}
			for (let i = 0; i < targetPerSide; i++) {
				const h = eastHumans[i];
				if (h) uidToSlot[h.uid] = sNum;
				slots.push({
					slot: sNum,
					team: 'east',
					name: h ? h.name : `Bot E${i + 1}`,
					isBot: !h,
					botDifficulty: botDiff
				});
				sNum++;
			}

			const nextSim = new LtdSimulation({
				seed: info.seed,
				pickMode: info.config.ltdPickMode ?? pickMode,
				modifiers: { cc: true, hg: true, gg: true },
				slots
			});
			sim = nextSim;
			localSlot = uidToSlot[uid] ?? 1;
			renderer?.setSimulation(nextSim);
			uiVersion = nextSim.stateVersion;

			const transport = await liveNet.roomTransport(roomCode);
			ltdSync = new LtdMatchSync({
				sim: nextSim,
				transport,
				localUid: uid,
				localSlot,
				uidToSlot
			});
		} catch {
			// Fallback to local if room unavailable
		}
	}

	onMount(() => {
		logService.info('ltd', 'Legion TD match mounted', {
			pickMode,
			teamSize,
			botDifficulty,
			roomCode
		});
		void initOnlineIfRoom();
		renderer = new LtdArenaRenderer({
			canvas: canvasEl,
			sim,
			getLocalSlot: () => localSlot,
			getSelectedFighterDefId: () => selectedFighterDefId,
			getIsTeleportTargeting: () => isTeleportTargeting,
			onGridClick: (gx, gy) => {
				if (!selectedFighterDefId) return;
				const defId = selectedFighterDefId;
				if (LTD_HEROES_MAP.has(defId)) {
					dispatchCmd('LTD_HIRE_HERO', { itemId: defId, x: gx, y: gy }, () => {
						const ok = sim.hireHero(localSlot, defId, gx, gy);
						if (ok) {
							sound.playBuild();
							selectedFighterDefId = null;
							logService.info('ltd', 'Hero queued for builder', { defId, gx, gy });
						}
						return ok;
					});
					return;
				}
				dispatchCmd('LTD_BUY_FIGHTER', { itemId: defId, x: gx, y: gy }, () => {
					const ok = sim.buyFighter(localSlot, defId, gx, gy);
					if (ok) {
						sound.playBuild();
						logService.info('ltd', 'Fighter queued for builder', { defId, gx, gy });
					}
					return ok;
				});
			},
			onSelectPlacedFighter: (id) => {
				selectedPlacedId = id;
				renderer?.setSelectedInstanceId(id);
				if (id) selectedFighterDefId = null;
			},
			onTeleportClick: (lx, ly) => {
				isTeleportTargeting = false;
				dispatchCmd('LTD_TELEPORT_BUILDER', { worldX: lx, worldY: ly }, () =>
					sim.teleportBuilder(localSlot, lx, ly)
				);
			},
			onCancelSelection: () => {
				selectedFighterDefId = null;
				selectedPlacedId = null;
				isTeleportTargeting = false;
			},
			onAltarClick: () => {
				isAltarOpen = true;
			},
			onKingShopClick: () => {
				isKingOpen = true;
			}
		});

		let lastTime = performance.now();
		let uiTimer = 0;
		lastObservedPhase = sim.phase;
		const loop = (now: number) => {
			const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
			lastTime = now;

			try {
				if (ltdSync) {
					ltdSync.flushTick(sim.tick);
				}
				sim.step(dt);
				botAI.stepBots(sim, dt * sim.speed);
			} catch (err) {
				logService.error('ltd', 'Simulation loop tick error', err);
			}

			if (sim.phase !== lastObservedPhase) {
				const prevPhase = lastObservedPhase;
				lastObservedPhase = sim.phase;
				logService.info('ltd', 'Phase transitioned', {
					from: prevPhase,
					to: sim.phase,
					wave: sim.wave
				});
				if (
					sim.phase === 'EVENT_FIGHT' ||
					sim.phase === 'BOSS_FIGHT' ||
					sim.phase === 'FINAL_FIGHT'
				) {
					renderer?.focusArena();
				} else if (sim.phase === 'PREP_INITIAL' && prevPhase !== '') {
					renderer?.focusLocalLane();
				}
			}

			if (sim.phase !== lastPhaseSound) {
				lastPhaseSound = sim.phase;
				if (sim.phase === 'BOSS_FIGHT') sound.playBossSpawn();
				else if (sim.phase === 'MATCH_OVER') {
					if (sim.winner === localPlayer?.team) sound.playVictory();
					else sound.playDefeat();
				}
			}

			uiTimer += dt;
			if (uiTimer >= 0.14) {
				uiTimer = 0;
				uiVersion = sim.stateVersion + sim.tick;
				if (renderer) {
					camX = renderer.cameraX;
					camY = renderer.cameraY;
					camZoom = renderer.zoom;
				}
			}
			rafId = requestAnimationFrame(loop);
		};
		rafId = requestAnimationFrame(loop);
	});

	onDestroy(() => {
		cancelAnimationFrame(rafId);
		ltdSync?.dispose();
		renderer?.destroy();
	});

	function handleGlobalKeydown(e: KeyboardEvent) {
		if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
		if (e.key === 'd' || e.key === 'D') {
			isTeleportTargeting = !isTeleportTargeting;
		} else if (e.key === 'Escape') {
			if (isAltarOpen || isKingOpen || isEventsOpen) {
				isAltarOpen = false;
				isKingOpen = false;
				isEventsOpen = false;
				return;
			}
			selectedFighterDefId = null;
			selectedPlacedId = null;
			renderer?.setSelectedInstanceId(null);
			isTeleportTargeting = false;
			renderer?.focusLocalLane();
		} else if (e.key >= '1' && e.key <= '6') {
			const idx = Number(e.key) - 1;
			const target = availableFighterDefs[idx];
			if (target) {
				bottomTab = 'fighters';
				selectedPlacedId = null;
				renderer?.setSelectedInstanceId(null);
				selectedFighterDefId = selectedFighterDefId === target.id ? null : target.id;
			}
		}
	}

	const temperCost = $derived(
		LTD_ECONOMY.temper.goldCostBase * ((localPlayer?.temperLevel ?? 0) + 1)
	);
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<div class="relative w-full h-dvh overflow-hidden bg-[#012e4a] select-none">
	<canvas bind:this={canvasEl} class="w-full h-full block"></canvas>

	<!-- Modular Top Bar matching Castle Fight TopBar -->
	<LtdTopBar
		{sim}
		uiTick={uiVersion}
		{localPlayer}
		{currentWaveDef}
		{activeCup}
		isOnline={Boolean(roomCode)}
		eventsCount={simChatLog.length}
		{isEventsOpen}
		onToggleEvents={() => (isEventsOpen = !isEventsOpen)}
		onStartWaveEarly={() => {
			if (sim.startWaveEarly()) {
				uiVersion = sim.stateVersion + sim.tick + 1;
			}
		}}
	/>

	<!-- Left & Right Floating Quick Action Docks (matching ArenaQuickDocks) -->
	{#if localPlayer}
		<LtdQuickDocks
			{localPlayer}
			wave={simWave}
			{temperCost}
			{isTeleportTargeting}
			eventsCount={simChatLog.length}
			onFocusLane={() => renderer?.focusLocalLane()}
			onFocusArena={() => renderer?.focusArena()}
			onFocusKing={(team) => renderer?.focusKing(team)}
			onToggleTeleport={() => (isTeleportTargeting = !isTeleportTargeting)}
			onBuildFarm={() => dispatchCmd('LTD_BUILD_FARM', {}, () => sim.buildFarm(localSlot))}
			onHireLumber={() => dispatchCmd('LTD_HIRE_LUMBER', {}, () => sim.hireLumberWorker(localSlot))}
			onTemperArmy={() => dispatchCmd('LTD_TEMPER_ARMY', {}, () => sim.temperArmy(localSlot))}
			onOpenAltar={() => (isAltarOpen = true)}
			onOpenKingShop={() => (isKingOpen = true)}
			onToggleEvents={() => (isEventsOpen = !isEventsOpen)}
		/>
	{/if}

	<!-- Status Banner when placing or teleporting -->
	{#if isTeleportTargeting || selectedFighterDefId}
		<div class="absolute top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
			<div
				class="lg-hud-panel rounded-full border border-amber-400/70 px-4 py-1 text-xs font-bold text-amber-200 shadow-xl"
			>
				{#if isTeleportTargeting}
					{t('ltd.teleportTargeting')}
				{:else}
					{@const pickDef = selectedFighterDefId
						? LTD_FIGHTERS_MAP.get(selectedFighterDefId)
						: null}
					{@const pickHero = selectedFighterDefId ? LTD_HEROES_MAP.get(selectedFighterDefId) : null}
					{#if pickDef}
						{settings.locale === 'en' ? pickDef.nameEn : pickDef.nameUk} ({pickDef.cost}g) · {t(
							'ltd.buildHint'
						)}
					{:else if pickHero}
						{settings.locale === 'en' ? pickHero.nameEn : pickHero.nameUk} ({pickHero.costGold}g /
						{pickHero.costLumber}w) · {t('ltd.buildHint')}
					{/if}
				{/if}
			</div>
		</div>
	{/if}

	<!-- Events / Match Log Drawer -->
	{#if isEventsOpen}
		<div
			class="lg-hud-modal absolute top-16 left-3 z-30 w-80 max-h-72 rounded-xl border border-[#544738]/80 p-3 text-[11px] text-slate-200 overflow-y-auto space-y-1.5 shadow-2xl"
		>
			<div class="flex items-center justify-between border-b border-[#3b3226] pb-1.5 mb-1">
				<span class="font-bold text-amber-300">{t('ltd.eventsLog')}</span>
				<button
					type="button"
					onclick={() => (isEventsOpen = false)}
					class="text-slate-400 hover:text-white px-1.5 cursor-pointer"
					aria-label={t('ltd.close')}
				>
					✕
				</button>
			</div>
			{#each [...simChatLog].reverse().slice(0, 30) as msg (msg.id)}
				<div class="border-b border-slate-800/80 pb-1 leading-snug">
					<span class="text-amber-400/80 font-mono mr-1">[{Math.floor(msg.timeSec)}s]</span>
					<span>{settings.locale === 'en' ? msg.textEn : msg.textUk}</span>
				</div>
			{/each}
		</div>
	{/if}

	<!-- Warcraft 3 / Castle Fight Modular Bottom HUD (Portrait/Inspector + Minimap + Command Card) -->
	{#if localPlayer}
		<div
			class="absolute bottom-0 left-0 right-0 z-20 px-16 pb-0 flex items-end justify-center gap-2 pointer-events-none"
		>
			<!-- 1. LEFT-CENTER: Portrait & Selection/Inspector Module (clear of v0.1.x ServiceBadge) -->
			<div
				class="hidden lg:flex lg-hud-panel pointer-events-auto rounded-t-xl rounded-b-none border-t-2 border-x-2 border-b-0 border-[#544738]/80 w-[265px] h-[126px] p-2.5 flex-col justify-between shrink-0"
			>
				{#if selectedPlaced && (selectedPlacedDef || selectedPlacedHero)}
					{@const isHeroSel = Boolean(selectedPlacedHero)}
					{@const pStats = selectedPlacedDef ? resolveFighterStats(selectedPlacedDef) : null}
					{@const pArch = selectedPlacedDef
						? resolveUnitVisualArchetype(
								selectedPlacedDef.id,
								selectedPlacedDef.raceTheme,
								selectedPlacedDef.role,
								selectedPlacedDef.tier
							)
						: resolveUnitVisualArchetype(
								selectedPlacedHero!.id,
								selectedPlacedHero!.raceTheme,
								'ranged',
								6,
								false,
								true
							)}
					<div class="flex items-center gap-2.5">
						<div
							class="w-12 h-12 rounded-lg bg-[#0d111a] border border-amber-500/60 flex items-center justify-center shrink-0"
						>
							<UnitSilhouette
								kind={pArch.silhouetteKind}
								accentColor={localPlayer.color.hex}
								size={38}
							/>
						</div>
						<div class="min-w-0 flex-1">
							<div class="font-bold text-xs text-amber-300 truncate">
								{#if selectedPlacedDef}
									{settings.locale === 'en' ? selectedPlacedDef.nameEn : selectedPlacedDef.nameUk}
								{:else if selectedPlacedHero}
									{settings.locale === 'en' ? selectedPlacedHero.nameEn : selectedPlacedHero.nameUk}
								{/if}
							</div>
							<div class="text-[10px] text-slate-300 font-mono mt-0.5">
								{#if pStats}
									HP {pStats.hp} · {pStats.damageMin}-{pStats.damageMax} dmg
								{:else if selectedPlacedHero}
									HP {selectedPlacedHero.hp} · {selectedPlacedHero.damageMin}-{selectedPlacedHero.damageMax}
									dmg
								{/if}
								{#if selectedPlaced.isUnderConstruction}
									· {Math.round(
										((selectedPlaced.buildProgress ?? 0) /
											Math.max(0.1, selectedPlaced.maxBuildProgress ?? 0.8)) *
											100
									)}%
								{/if}
							</div>
						</div>
					</div>
					<div class="flex items-center gap-1.5 flex-wrap">
						{#if !isHeroSel && selectedPlacedDef && !selectedPlaced.isUnderConstruction}
							{#each selectedPlacedDef.upgradesTo as nextId (nextId)}
								{@const nextDef = LTD_FIGHTERS_MAP.get(nextId)}
								{#if nextDef}
									{@const upCost =
										nextDef.upgradeCost > 0
											? nextDef.upgradeCost
											: Math.max(0, nextDef.cost - selectedPlacedDef.cost)}
									<button
										type="button"
										onclick={() =>
											dispatchCmd(
												'LTD_UPGRADE_FIGHTER',
												{ targetId: selectedPlaced.instanceId, itemId: nextId },
												() => {
													const ok = sim.upgradeFighter(
														localSlot,
														selectedPlaced.instanceId,
														nextId
													);
													if (ok) sound.playUpgrade();
													return ok;
												}
											)}
										class="flex-1 px-2 py-1 rounded bg-emerald-700/80 hover:bg-emerald-600 border border-emerald-400/50 text-[10px] text-white font-bold truncate cursor-pointer"
										title={settings.locale === 'en' ? nextDef.nameEn : nextDef.nameUk}
									>
										↑ {settings.locale === 'en' ? nextDef.nameEn : nextDef.nameUk} ({upCost}g)
									</button>
								{/if}
							{/each}
						{/if}
						<button
							type="button"
							onclick={() =>
								dispatchCmd('LTD_SELL_FIGHTER', { targetId: selectedPlaced.instanceId }, () => {
									const ok = sim.sellFighter(localSlot, selectedPlaced.instanceId);
									if (ok) {
										selectedPlacedId = null;
										renderer?.setSelectedInstanceId(null);
									}
									return ok;
								})}
							class="px-2 py-1 rounded bg-rose-800/80 hover:bg-rose-700 border border-rose-400/50 text-[10px] text-white font-bold cursor-pointer"
						>
							{t('ltd.sellBtn')}
						</button>
					</div>
				{:else}
					{@const bArch = resolveUnitVisualArchetype(localPlayer.builderId, 'Альянс', 'support', 2)}
					<div class="flex items-center gap-2.5">
						<div
							class="w-12 h-12 rounded-lg bg-[#0d111a] border border-[#544738] flex items-center justify-center shrink-0"
						>
							<UnitSilhouette
								kind={bArch.silhouetteKind}
								accentColor={localPlayer.color.hex}
								size={38}
							/>
						</div>
						<div class="min-w-0 flex-1">
							<div class="font-bold text-xs text-amber-300 truncate">
								{localBuilderDef
									? settings.locale === 'en'
										? localBuilderDef.nameEn
										: localBuilderDef.nameUk
									: localPlayer.name}
							</div>
							<div class="text-[10px] text-slate-300 font-mono">
								{t('ltd.value')}:
								<span class="text-amber-300 font-bold" data-testid="ltd-army-val">
									{localPlayer.armyValue}g
								</span>
							</div>
						</div>
					</div>
					<p class="text-[10px] text-slate-300 leading-snug line-clamp-2">
						{t('ltd.buildHint')}
					</p>
				{/if}
			</div>

			<!-- 2. CENTER: Interactive Minimap (matching Castle Fight Minimap) -->
			<LtdMinimap
				{sim}
				cameraX={camX}
				cameraY={camY}
				zoom={camZoom}
				onMinimapClick={(wx, wy) => renderer?.setCamera(wx, wy)}
				onZoomIn={() =>
					renderer?.setCamera(renderer.cameraX, renderer.cameraY, renderer.zoom + 0.14)}
				onZoomOut={() =>
					renderer?.setCamera(renderer.cameraX, renderer.cameraY, renderer.zoom - 0.14)}
				onFocusLane={() => renderer?.focusLocalLane()}
			/>

			<!-- 3. RIGHT: Warcraft 3 Command Deck (6-Card Icon Grid with Silhouettes & Tooltips) -->
			<div
				class="lg-hud-panel pointer-events-auto rounded-t-xl rounded-b-none border-t-2 border-x-2 border-b-0 border-[#544738]/80 px-2.5 pt-2 pb-2 shrink-0"
				data-testid="ltd-bottombar"
			>
				<!-- Tabs -->
				<div class="flex items-center gap-1 mb-1.5">
					<button
						type="button"
						onclick={() => (bottomTab = 'fighters')}
						class="px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer {bottomTab ===
						'fighters'
							? 'bg-amber-500 text-slate-950'
							: 'bg-[#181d28] text-slate-300 hover:text-white border border-[#3b3226]'}"
					>
						{t('ltd.armyTab')}
					</button>
					<button
						type="button"
						onclick={() => (bottomTab = 'mercs')}
						class="px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer {bottomTab ===
						'mercs'
							? 'bg-rose-500 text-white'
							: 'bg-[#181d28] text-slate-300 hover:text-white border border-[#3b3226]'}"
					>
						{t('ltd.mercsBtn')}
					</button>
					<button
						type="button"
						onclick={() => (bottomTab = 'heroes')}
						class="px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer {bottomTab ===
						'heroes'
							? 'bg-purple-500 text-white'
							: 'bg-[#181d28] text-slate-300 hover:text-white border border-[#3b3226]'}"
					>
						{t('ltd.heroesBtn')}
					</button>
					{#if simAllowBuilderSwap && simPickMode !== 'pr'}
						<button
							type="button"
							onclick={() => (bottomTab = 'builders')}
							class="px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer {bottomTab ===
							'builders'
								? 'bg-sky-500 text-slate-950'
								: 'bg-[#181d28] text-slate-300 hover:text-white border border-[#3b3226]'}"
						>
							{t('ltd.buildersBtn')}
						</button>
					{/if}
				</div>

				<!-- Command Grid Cards -->
				{#if bottomTab === 'fighters'}
					<div class="grid grid-cols-6 gap-1.5">
						{#each availableFighterDefs as f, idx (f.id)}
							{@const fStats = resolveFighterStats(f)}
							{@const arch = resolveUnitVisualArchetype(f.id, f.raceTheme, f.role, f.tier)}
							{@const canAfford = localPlayer.gold >= f.cost}
							<div class="relative group/tip">
								<button
									type="button"
									data-testid="ltd-fighter-{f.id}"
									onclick={() => {
										selectedPlacedId = null;
										renderer?.setSelectedInstanceId(null);
										selectedFighterDefId = selectedFighterDefId === f.id ? null : f.id;
									}}
									aria-label={`${settings.locale === 'en' ? f.nameEn : f.nameUk} (${f.cost}g)`}
									class="relative w-[62px] h-[64px] rounded-lg border-2 flex flex-col items-center justify-center pb-2.5 transition cursor-pointer {selectedFighterDefId ===
									f.id
										? 'bg-amber-500/25 border-amber-300 ring-2 ring-amber-400/50'
										: canAfford
											? 'bg-[#141923] hover:bg-[#1f2636] border-[#544738] hover:border-amber-400/80'
											: 'bg-[#0e121a] border-slate-800 opacity-65'}"
								>
									<UnitSilhouette
										kind={arch.silhouetteKind}
										accentColor={localPlayer.color.hex}
										size={34}
									/>
								</button>
								<span
									aria-hidden="true"
									class="pointer-events-none absolute top-1 left-1 text-[8px] font-mono font-bold text-slate-400 leading-none"
								>
									T{f.tier}
								</span>
								<span
									aria-hidden="true"
									class="pointer-events-none absolute top-0.5 right-0.5 px-1 rounded-bl-[5px] rounded-tr-[6px] bg-black/75 text-[8px] font-mono font-bold text-amber-300 leading-none border-l border-b border-[#544738]"
								>
									{idx + 1}
								</span>
								<span
									aria-hidden="true"
									class="pointer-events-none absolute bottom-1 inset-x-0 text-center text-[9px] font-mono font-black leading-none {canAfford
										? 'text-amber-300'
										: 'text-rose-400'}"
								>
									{f.cost}g
								</span>

								<div
									class="lg-hud-tooltip pointer-events-none absolute bottom-full right-0 mb-2 z-50 w-56 rounded-lg border border-[#544738]/90 p-2.5 text-[11px] opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150"
								>
									<div class="font-bold text-amber-300">
										T{f.tier} · {settings.locale === 'en' ? f.nameEn : f.nameUk}
									</div>
									<div class="text-[10px] text-slate-300 mt-1 font-mono">
										{f.cost}g · {f.food} food · HP {fStats.hp} · {fStats.damageMin}-{fStats.damageMax}
										dmg
									</div>
									<div class="text-[10px] text-sky-300 mt-0.5">
										{f.role} · {f.raceTheme}
									</div>
								</div>
							</div>
						{/each}
					</div>
				{:else if bottomTab === 'mercs'}
					<div class="grid grid-cols-6 gap-1.5 max-h-[82px] overflow-y-auto pr-0.5">
						{#each LTD_MERCENARIES as m (m.id)}
							<div class="relative group/tip">
								<button
									type="button"
									disabled={localPlayer.lumber < m.lumberCost}
									onclick={() =>
										dispatchCmd('LTD_SEND_MERC', { itemId: m.id }, () =>
											sim.sendMercenary(localSlot, m.id)
										)}
									class="relative w-[62px] h-[64px] rounded-lg border-2 border-[#544738] bg-[#1c1318] hover:border-rose-400 disabled:opacity-45 flex flex-col items-center justify-center px-1 cursor-pointer"
								>
									<UiIcon name="skull" class="w-5 h-5 text-rose-400 mb-0.5" />
									<span class="text-[9px] font-mono font-bold text-emerald-300 leading-none">
										{m.lumberCost}w
									</span>
									<span class="text-[8px] font-mono text-amber-300 leading-none mt-0.5">
										+{m.incomeBonus} BI
									</span>
								</button>
								<div
									class="lg-hud-tooltip pointer-events-none absolute bottom-full right-0 mb-2 z-50 w-48 rounded-lg border border-[#544738] p-2 text-[11px] opacity-0 group-hover/tip:opacity-100"
								>
									<div class="font-bold text-rose-300">
										{settings.locale === 'en' ? m.nameEn : m.nameUk}
									</div>
									<div class="text-[10px] text-emerald-300">
										{m.lumberCost}w · +{m.incomeBonus} BI
									</div>
								</div>
							</div>
						{/each}
					</div>
				{:else if bottomTab === 'heroes'}
					<div class="grid grid-cols-5 gap-1.5 max-h-[82px] overflow-y-auto pr-0.5">
						{#each LTD_HEROES as h (h.id)}
							{@const hArch = resolveUnitVisualArchetype(
								h.id,
								h.raceTheme,
								'ranged',
								6,
								false,
								true
							)}
							<div class="relative group/tip">
								<button
									type="button"
									data-testid="ltd-hero-{h.id}"
									onclick={() => {
										selectedPlacedId = null;
										renderer?.setSelectedInstanceId(null);
										selectedFighterDefId = selectedFighterDefId === h.id ? null : h.id;
									}}
									class="relative w-[72px] h-[64px] rounded-lg border-2 flex flex-col items-center justify-center cursor-pointer {selectedFighterDefId ===
									h.id
										? 'bg-purple-500/30 border-purple-300 ring-2 ring-purple-400/60'
										: 'border-purple-500/50 bg-[#191428] hover:border-purple-300'}"
								>
									<UnitSilhouette kind={hArch.silhouetteKind} accentColor="#c084fc" size={32} />
									<span class="text-[8px] font-mono font-bold text-amber-300 leading-none">
										{h.costGold}g/{h.costLumber}w
									</span>
								</button>
								<div
									class="lg-hud-tooltip pointer-events-none absolute bottom-full right-0 mb-2 z-50 w-52 rounded-lg border border-[#544738] p-2 text-[11px] opacity-0 group-hover/tip:opacity-100"
								>
									<div class="font-bold text-purple-300">
										{settings.locale === 'en' ? h.nameEn : h.nameUk}
									</div>
									<div class="text-[10px] text-slate-300">
										{h.costGold}g · {h.costLumber}w · {h.food} food
									</div>
								</div>
							</div>
						{/each}
					</div>
				{:else if bottomTab === 'builders'}
					<div class="grid grid-cols-6 gap-1.5 max-h-[82px] overflow-y-auto pr-0.5">
						{#each LTD_BUILDERS.filter((b) => !b.isProphet && !b.isHybrid) as b (b.id)}
							<button
								type="button"
								onclick={() =>
									dispatchCmd('LTD_PICK_BUILDER', { itemId: b.id }, () =>
										sim.pickBuilder(localSlot, b.id)
									)}
								class="px-1.5 py-1 rounded border text-[9px] font-bold truncate cursor-pointer {localPlayer.builderId ===
								b.id
									? 'bg-sky-500/25 border-sky-300 text-sky-200'
									: 'bg-[#141923] hover:bg-[#1f2636] border-[#544738] text-slate-300'}"
								title={settings.locale === 'en' ? b.nameEn : b.nameUk}
							>
								{settings.locale === 'en' ? b.nameEn : b.nameUk}
							</button>
						{/each}
					</div>
				{/if}
			</div>
		</div>

		<LtdAltarModal
			isOpen={isAltarOpen}
			altar={localPlayer.altar}
			onClose={() => (isAltarOpen = false)}
			onSelectBoost={(pct, auto) => {
				dispatchCmd('LTD_ALTAR_SET', { slotIdx: pct / 10, shiftKey: auto }, () =>
					sim.setAltarBoost(localSlot, pct, auto)
				);
				isAltarOpen = false;
			}}
			onDisableAuto={() =>
				dispatchCmd('LTD_ALTAR_SET', { slotIdx: 0, targetId: 'disable_auto' }, () =>
					sim.disableAltarAuto(localSlot)
				)}
			onCancelAll={() => {
				dispatchCmd('LTD_ALTAR_SET', { slotIdx: 0, shiftKey: false }, () =>
					sim.setAltarBoost(localSlot, 0, false)
				);
				isAltarOpen = false;
			}}
		/>

		<LtdKingModal
			isOpen={isKingOpen}
			king={localKing}
			player={localPlayer}
			onClose={() => (isKingOpen = false)}
			onBuyShopItem={(itemId) =>
				dispatchCmd('LTD_KING_SHOP_BUY', { itemId }, () => sim.buyKingShop(localSlot, itemId))}
			onBuyUpgrade={(kind) =>
				dispatchCmd('LTD_KING_UPGRADE', { targetId: kind }, () =>
					sim.buyKingUpgrade(localSlot, kind)
				)}
			onCastSkill={(skill) =>
				dispatchCmd('LTD_KING_SKILL', { targetId: skill }, () =>
					sim.castKingSkill(localSlot, skill)
				)}
		/>

		<LtdRewardModal
			pendingWave={pendingRewardWave}
			{pendingFinalSolo}
			onChooseReward={(choice) =>
				dispatchCmd('LTD_CHOOSE_REWARD', { targetId: choice }, () =>
					sim.chooseWaveReward(localSlot, choice)
				)}
			onChooseFinal={(decision) =>
				dispatchCmd('LTD_FINAL_DECISION', { targetId: decision }, () =>
					sim.chooseFinalSoloDecision(decision)
				)}
		/>
	{/if}

	{#if simPhase === 'MATCH_OVER'}
		<div
			class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
			role="dialog"
			aria-modal="true"
			aria-labelledby="ltd-over-title"
		>
			<div
				class="lg-hud-modal w-full max-w-lg rounded-2xl border-2 border-amber-400 p-6 text-slate-100 shadow-2xl space-y-4"
			>
				<h2 id="ltd-over-title" class="text-2xl font-black text-center text-amber-300">
					{simWinner === localPlayer?.team ? t('ltd.victory') : t('ltd.defeat')}
				</h2>
				<div class="space-y-1.5 text-xs">
					{#each allPlayersView as pl (pl.slot)}
						{@const builder = LTD_BUILDERS_MAP.get(pl.builderId)}
						<div
							class="flex items-center justify-between rounded-lg bg-[#141923] border border-[#3b3226] px-3 py-2"
						>
							<span class="font-bold" style="color: {pl.color.lightHex}">
								{pl.name} ({builder ? localName(builder) : pl.builderId})
							</span>
							<span class="text-amber-300">
								Wins: {pl.eventWins} · {pl.assignedTitles.slice(-1)[0] ?? ''}
							</span>
						</div>
					{/each}
				</div>
				<button
					type="button"
					onclick={() => goto(resolve('/play'))}
					class="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm cursor-pointer"
				>
					{t('ltd.backToModes')}
				</button>
			</div>
		</div>
	{/if}
</div>
