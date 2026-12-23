<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { settings } from '$lib/services/settings.svelte';
	import { fullscreen, canFullscreen } from '$lib/services/fullscreen.svelte';
	import { createHoverMenu, hoverMenuContainer } from '$lib/ui/hoverMenu.svelte';
	import { t } from '$lib/i18n';
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import type { LtdSimulation } from '../engine/ltdSimulation';
	import type { LtdCupDef, LtdPlayerState, LtdWaveDef } from '../types';

	let {
		sim,
		uiTick = 0,
		localPlayer,
		currentWaveDef = undefined,
		activeCup = null,
		isOnline = false,
		eventsCount = 0,
		isEventsOpen = false,
		onToggleEvents,
		onStartWaveEarly
	}: {
		sim: LtdSimulation;
		uiTick?: number;
		localPlayer: LtdPlayerState | undefined;
		currentWaveDef?: LtdWaveDef;
		activeCup?: LtdCupDef | null;
		isOnline?: boolean;
		eventsCount?: number;
		isEventsOpen?: boolean;
		onToggleEvents: () => void;
		onStartWaveEarly: () => void;
	} = $props();

	onMount(() => fullscreen.watch());

	const speedMenu = createHoverMenu({ closeDelayMs: 300 });
	const availableSpeeds = [1, 2, 4];

	const dockClass =
		'lg-hud-panel rounded-b-xl rounded-t-none border-b-2 border-x-2 border-t-0 border-[#544738]/80 px-0.5 sm:px-1.5 py-1 pointer-events-auto flex items-center gap-0.5 sm:gap-1 shrink-0';
	const baseBtnClass =
		'relative flex items-center justify-center w-8 h-8 [@media(pointer:coarse)]:min-w-[44px] [@media(pointer:coarse)]:min-h-[44px] rounded-lg border text-xs font-semibold transition-all duration-150 cursor-pointer active:scale-95 shadow-sm shrink-0 touch-manipulation';
	const neutralBtnClass = `${baseBtnClass} lg-hud-pill border-white/15 hover:border-amber-400/75 text-slate-100 hover:text-amber-300`;
	const tipBoxClass =
		'lg-hud-tooltip absolute top-full mt-2 opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150 pointer-events-none z-50 whitespace-nowrap border border-[#544738]/80 px-2.5 py-1 rounded-md text-[11px]';

	let simWave = $derived(uiTick >= 0 ? sim.wave : 1);
	let simMaxWave = $derived(uiTick >= 0 ? sim.maxWave : 20);
	let simPhase = $derived(uiTick >= 0 ? sim.phase : sim.phase);
	let isCombatPhase = $derived(
		uiTick >= 0 &&
			(simPhase === 'WAVE_ACTIVE' ||
				simPhase === 'EVENT_FIGHT' ||
				simPhase === 'BOSS_FIGHT' ||
				simPhase === 'FINAL_FIGHT')
	);
	let phaseTimerSec = $derived(
		uiTick >= 0
			? simPhase === 'WAVE_ACTIVE'
				? Math.floor(Math.max(0, sim.waveElapsedSec))
				: isCombatPhase
					? Math.floor(Math.max(0, sim.activeArenaSession?.elapsedSec ?? 0))
					: Math.ceil(Math.max(0, sim.phaseTimer))
			: 80
	);
	let pGold = $derived(uiTick >= 0 && localPlayer ? Math.floor(localPlayer.gold) : 0);
	let pLumber = $derived(uiTick >= 0 && localPlayer ? Math.floor(localPlayer.lumber) : 0);
	let pFoodUsed = $derived(uiTick >= 0 && localPlayer ? localPlayer.foodUsed : 0);
	let pFoodMax = $derived(uiTick >= 0 && localPlayer ? localPlayer.foodMax : 10);
	let pIncome = $derived(uiTick >= 0 && localPlayer ? localPlayer.income : 0);

	let westHp = $derived(uiTick >= 0 ? Math.max(0, Math.round(sim.kings.west.hp)) : 9800);
	let eastHp = $derived(uiTick >= 0 ? Math.max(0, Math.round(sim.kings.east.hp)) : 9800);
	let westHeals = $derived(uiTick >= 0 ? sim.kings.west.healsRemaining : 5);
	let eastHeals = $derived(uiTick >= 0 ? sim.kings.east.healsRemaining : 5);
	let westHpPct = $derived(
		uiTick >= 0
			? Math.max(
					0,
					Math.min(100, Math.round((sim.kings.west.hp / Math.max(1, sim.kings.west.maxHp)) * 100))
				)
			: 100
	);
	let eastHpPct = $derived(
		uiTick >= 0
			? Math.max(
					0,
					Math.min(100, Math.round((sim.kings.east.hp / Math.max(1, sim.kings.east.maxHp)) * 100))
				)
			: 100
	);
	let simSpeed = $derived(uiTick >= 0 ? sim.speed : 1);
</script>

<header
	class="absolute top-0 left-0 right-0 px-1 sm:px-2 {isOnline
		? 'pr-[245px] sm:pr-[315px]'
		: ''} flex flex-wrap xl:flex-nowrap items-start justify-between gap-1.5 text-white select-none z-30 pointer-events-none min-w-0 overflow-visible"
	style:z-index={speedMenu.isOpen ? speedMenu.zIndex : undefined}
	data-testid="ltd-topbar"
>
	<!-- 1. LEFT: Navigation & Preferences (identical to Castle Fight TopBar) -->
	<div
		class="flex flex-wrap sm:flex-nowrap items-start gap-1.5 max-w-full sm:max-w-none sm:shrink-0 pointer-events-none"
	>
		<div class={dockClass}>
			<div class="relative group/tip flex items-center">
				<a
					href={resolve('/play')}
					class={neutralBtnClass}
					aria-label={t('topbar.backToModes')}
					data-testid="ltd-back-link"
				>
					<UiIcon name="arrowLeft" class="w-4 h-4" />
				</a>
				<div class="{tipBoxClass} left-0 text-amber-100">{t('topbar.backToModes')}</div>
			</div>

			<div class="relative group/tip flex items-center">
				<a href={resolve('/')} class={neutralBtnClass} aria-label={t('topbar.mainMenu')}>
					<UiIcon name="house" class="w-4 h-4" />
				</a>
				<div class="{tipBoxClass} left-0 text-amber-100">{t('topbar.mainMenu')}</div>
			</div>

			<div class="relative group/tip flex items-center">
				<button
					type="button"
					onclick={onToggleEvents}
					class="{neutralBtnClass} {isEventsOpen ? 'border-amber-400 text-amber-300' : ''}"
					aria-label={t('ltd.eventsLog')}
					aria-expanded={isEventsOpen}
				>
					<UiIcon name="bookOpen" class="w-4 h-4 text-amber-400" />
				</button>
				{#if eventsCount > 0}
					<span
						aria-hidden="true"
						class="pointer-events-none absolute -bottom-1 -right-1 bg-amber-500 text-slate-950 text-[8px] font-mono font-black px-1 rounded-full leading-tight"
					>
						{Math.min(99, eventsCount)}
					</span>
				{/if}
				<div class="{tipBoxClass} left-1/2 -translate-x-1/2 text-amber-100">
					{t('ltd.eventsLog')}
				</div>
			</div>
		</div>

		<div class={dockClass}>
			<div class="relative group/tip flex items-center">
				<button
					type="button"
					onclick={() => settings.toggleMute()}
					class={neutralBtnClass}
					aria-label={settings.isAudioActive ? t('topbar.soundOn') : t('topbar.soundOff')}
				>
					{#if settings.isAudioActive}
						<UiIcon name="volume2" class="w-4 h-4 text-emerald-400" />
					{:else}
						<UiIcon name="volumeX" class="w-4 h-4 text-slate-500" />
					{/if}
				</button>
				<div class="{tipBoxClass} left-1/2 -translate-x-1/2 text-amber-100">
					{settings.isAudioActive ? t('topbar.soundOn') : t('topbar.soundOff')}
				</div>
			</div>

			{#if canFullscreen()}
				<div class="relative group/tip flex items-center">
					<button
						type="button"
						onclick={() => fullscreen.toggle()}
						class={neutralBtnClass}
						aria-label={fullscreen.active
							? t('topbar.fullscreenExit')
							: t('topbar.fullscreenEnter')}
					>
						{#if fullscreen.active}
							<UiIcon name="minimize2" class="w-4 h-4 text-amber-400" />
						{:else}
							<UiIcon name="maximize2" class="w-4 h-4 text-slate-300" />
						{/if}
					</button>
					<div class="{tipBoxClass} left-1/2 -translate-x-1/2 text-amber-100">
						{fullscreen.active ? t('topbar.fullscreenExit') : t('topbar.fullscreenEnter')}
					</div>
				</div>
			{/if}

			<div class="relative group/tip flex items-center">
				<button
					type="button"
					onclick={() => settings.setLocale(settings.locale === 'uk' ? 'en' : 'uk')}
					class="{neutralBtnClass} font-mono font-bold text-cyan-300"
					aria-label={`${t('topbar.langBadge')} — ${t('topbar.langSwitchAria')}`}
				>
					<span>{t('topbar.langBadge')}</span>
				</button>
				<div class="{tipBoxClass} left-1/2 -translate-x-1/2 text-cyan-200">
					{t('topbar.langTooltip')}
				</div>
			</div>

			<div class="relative group/tip flex items-center">
				<button
					type="button"
					onclick={() => settings.openSettings()}
					class={neutralBtnClass}
					aria-label={t('topbar.globalSettings')}
				>
					<UiIcon name="settings" class="w-4 h-4 text-amber-300" />
				</button>
				<div class="{tipBoxClass} left-1/2 -translate-x-1/2 text-amber-100">
					{t('topbar.globalSettings')}
				</div>
			</div>
		</div>
	</div>

	<!-- 2. CENTER: Resources + Wave/Phase Clock Dock -->
	<div
		class="flex flex-wrap sm:flex-nowrap items-start gap-1.5 max-w-full sm:max-w-none sm:shrink-0 pointer-events-none"
	>
		{#if localPlayer}
			<div
				class="lg-hud-panel rounded-b-xl rounded-t-none border-b-2 border-x-2 border-t-0 border-[#544738]/80 px-2.5 py-1 pointer-events-auto flex items-center gap-2 shrink-0"
			>
				<div class="flex items-center gap-2 h-8">
					<div
						class="flex items-center gap-1 font-bold text-amber-400 shrink-0"
						title={t('ltd.gold')}
					>
						<UiIcon name="coins" class="w-3.5 h-3.5 text-amber-400 shrink-0" />
						<span class="text-xs font-mono tabular-nums" data-testid="ltd-gold-val">{pGold}</span>
					</div>

					<div
						class="flex items-center gap-1 text-xs border-l border-[#3b3226] pl-2 text-emerald-300 shrink-0"
						title={t('ltd.lumber')}
					>
						<UiIcon name="treePine" class="w-3.5 h-3.5 text-emerald-400 shrink-0" />
						<span class="font-mono font-bold tabular-nums">{pLumber}</span>
					</div>

					<div
						class="flex items-center gap-1 text-xs border-l border-[#3b3226] pl-2 text-amber-300 shrink-0"
						title={t('ltd.food')}
					>
						<UiIcon name="crown" class="w-3.5 h-3.5 text-amber-400 shrink-0" />
						<span class="font-mono font-bold tabular-nums" data-testid="ltd-food-val">
							{pFoodUsed}/{pFoodMax}
						</span>
					</div>

					<div
						class="flex items-center gap-1 text-xs border-l border-[#3b3226] pl-2 text-purple-300 shrink-0"
						title={t('ltd.income')}
					>
						<UiIcon name="sparkles" class="w-3.5 h-3.5 text-purple-400 shrink-0" />
						<span class="font-mono font-bold tabular-nums">+{pIncome}</span>
					</div>
				</div>
			</div>
		{/if}

		<!-- Wave Dial & Match Phase Pill -->
		<div
			class="lg-hud-panel rounded-b-xl rounded-t-none border-b-2 border-x-2 border-t-0 border-[#544738]/80 px-2.5 py-1 pointer-events-auto flex items-center gap-2 shrink-0 select-none"
		>
			<div class="flex items-center gap-1.5 h-8 shrink-0">
				<div
					class="relative w-7 h-7 rounded-full border-2 border-[#8c7456] bg-[#0c1017] flex items-center justify-center shadow-lg shrink-0"
				>
					{#if isCombatPhase}
						<UiIcon name="swords" class="w-3.5 h-3.5 text-rose-400" />
					{:else}
						<UiIcon name="sun" class="w-3.5 h-3.5 text-amber-400" />
					{/if}
				</div>
				<span
					class="text-xs font-mono font-bold text-slate-100 tabular-nums whitespace-nowrap"
					data-testid="ltd-phase-timer"
				>
					{phaseTimerSec}s
				</span>
			</div>

			<div class="h-4 w-px bg-[#544738]/60 shrink-0"></div>

			<div class="flex items-center gap-1.5 h-8 shrink-0 whitespace-nowrap">
				<div
					class="flex items-center gap-1 px-1.5 h-6 rounded-md bg-[#181d28] border border-[#3b3226]"
				>
					<span
						class="text-[11px] font-mono font-black text-amber-300"
						data-testid="ltd-wave-badge"
					>
						{t('ltd.wave', { wave: simWave, max: simMaxWave })}
					</span>
				</div>

				<span
					class="px-1.5 h-6 flex items-center rounded-md text-[10px] font-bold bg-[#0a0d14] border border-[#544738]/80 text-sky-300"
					data-testid="ltd-phase-badge"
				>
					{t(`ltd.phase.${simPhase}`)}
				</span>

				{#if currentWaveDef}
					<span
						class="hidden 2xl:flex items-center px-1.5 h-6 rounded-md text-[10px] font-medium bg-[#181d28] border border-[#3b3226] text-slate-300 max-w-[140px] truncate"
						title={settings.locale === 'en'
							? currentWaveDef.traitNameEn
							: currentWaveDef.traitNameUk}
					>
						{settings.locale === 'en' ? currentWaveDef.traitNameEn : currentWaveDef.traitNameUk}
					</span>
				{/if}

				{#if activeCup}
					<span
						class="px-1.5 h-6 flex items-center gap-1 rounded-md text-[10px] font-bold bg-amber-950/70 border border-amber-500/60 text-amber-300"
					>
						<UiIcon name="trophy" class="w-3 h-3 text-amber-400" />
						#{activeCup.cupNumber}
					</span>
				{/if}
			</div>
		</div>
	</div>

	<!-- 3. RIGHT: Speed, Early Wave Start & West vs East King HP Meters -->
	<div
		class="flex flex-wrap sm:flex-nowrap items-start gap-1.5 max-w-full sm:max-w-none sm:shrink-0 pointer-events-none"
	>
		{#if !isOnline}
			<div
				class="relative {dockClass}"
				style:z-index={speedMenu.isOpen ? speedMenu.zIndex : undefined}
			>
				{#if simPhase === 'PREP_INITIAL'}
					<button
						type="button"
						data-testid="ltd-start-wave-btn"
						onclick={onStartWaveEarly}
						class="h-8 px-2 rounded-lg border border-emerald-400/70 bg-emerald-600/90 hover:bg-emerald-500 text-slate-950 text-[11px] font-black transition cursor-pointer active:scale-95 flex items-center gap-1 shadow whitespace-nowrap"
					>
						<UiIcon name="play" class="w-3 h-3" />
						<span>{t('ltd.startWave')}</span>
					</button>
				{/if}

				<div class="relative flex items-center" use:hoverMenuContainer={speedMenu}>
					<button
						type="button"
						onclick={() => speedMenu.togglePin()}
						class="relative flex items-center justify-center h-8 min-w-[40px] px-1.5 rounded-lg border text-[11px] font-mono font-bold transition cursor-pointer bg-[#181d28] hover:bg-[#242c3d] {speedMenu.isOpen
							? 'border-amber-400'
							: 'border-amber-500/50 hover:border-amber-400'} text-amber-300 gap-1"
						aria-label={`${t('ltd.speed')} ${simSpeed}x`}
						aria-expanded={speedMenu.isOpen}
						aria-haspopup="menu"
					>
						<span>{simSpeed}x</span>
						<span aria-hidden="true" class="text-[8px] text-amber-400/80">▾</span>
					</button>

					<div
						class="absolute top-full -right-2 pt-2 px-2 pb-2 transition-all duration-150 z-50 {speedMenu.isOpen
							? 'opacity-100 translate-y-0 pointer-events-auto visible'
							: 'opacity-0 -translate-y-1 pointer-events-none invisible'}"
						role="menu"
					>
						<div
							class="lg-hud-modal flex flex-col gap-0.5 border border-[#544738]/80 rounded-lg p-1 min-w-[68px]"
						>
							{#each availableSpeeds as spd (spd)}
								<button
									type="button"
									role="menuitemradio"
									aria-checked={simSpeed === spd}
									onclick={() => {
										sim.speed = spd;
										speedMenu.closeNow();
									}}
									class="px-2 py-1 rounded text-[10px] font-mono font-bold transition flex items-center justify-between cursor-pointer {simSpeed ===
									spd
										? 'bg-amber-500/25 text-amber-300 border border-amber-500/60'
										: 'text-slate-300 hover:text-white hover:bg-[#1f2637]'}"
								>
									<span>{spd}x</span>
									{#if simSpeed === spd}<span class="text-[9px] text-amber-400">✓</span>{/if}
								</button>
							{/each}
						</div>
					</div>
				</div>
			</div>
		{/if}

		<!-- West & East King HP Bars -->
		<div
			class="lg-hud-panel rounded-b-xl rounded-t-none border-b-2 border-x-2 border-t-0 border-[#544738]/80 px-2.5 py-1 pointer-events-auto flex items-center gap-2 shrink-0"
		>
			<div
				class="w-16 sm:w-20 2xl:w-28 h-8 flex flex-col justify-center"
				title="{t('ltd.westKing')}: {westHp} · {t('ltd.healsLeft', { n: westHeals })}"
			>
				<div class="flex justify-between items-center text-[9px] font-bold mb-0.5 gap-1">
					<span class="text-blue-400 flex items-center gap-0.5 truncate">
						<UiIcon name="shield" class="w-2.5 h-2.5 text-blue-400 shrink-0" />
						<span class="truncate">{t('ltd.westKing')}</span>
					</span>
					<span class="text-slate-300 font-mono shrink-0">{westHp}</span>
				</div>
				<div class="h-1.5 w-full bg-[#0c1017] rounded-full overflow-hidden border border-[#3b3226]">
					<div
						class="h-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all duration-200"
						style="width: {westHpPct}%"
					></div>
				</div>
			</div>

			<div
				class="w-16 sm:w-20 2xl:w-28 h-8 flex flex-col justify-center"
				title="{t('ltd.eastKing')}: {eastHp} · {t('ltd.healsLeft', { n: eastHeals })}"
			>
				<div class="flex justify-between items-center text-[9px] font-bold mb-0.5 gap-1">
					<span class="text-slate-300 font-mono shrink-0">{eastHp}</span>
					<span class="text-rose-400 flex items-center gap-0.5 truncate">
						<span class="truncate">{t('ltd.eastKing')}</span>
						<UiIcon name="shield" class="w-2.5 h-2.5 text-rose-400 shrink-0" />
					</span>
				</div>
				<div class="h-1.5 w-full bg-[#0c1017] rounded-full overflow-hidden border border-[#3b3226]">
					<div
						class="h-full bg-gradient-to-l from-red-600 to-orange-400 transition-all duration-200"
						style="width: {eastHpPct}%"
					></div>
				</div>
			</div>
		</div>
	</div>
</header>
