<script lang="ts">
	import { t } from '$lib/i18n';
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import { LTD_TEMPER_UNLOCK_WAVE } from '../constants';
	import type { LtdPlayerState } from '../types';

	let {
		localPlayer,
		wave,
		temperCost,
		isTeleportTargeting = false,
		eventsCount = 0,
		onFocusLane,
		onFocusArena,
		onFocusKing,
		onToggleTeleport,
		onBuildFarm,
		onHireLumber,
		onTemperArmy,
		onOpenAltar,
		onOpenKingShop,
		onToggleEvents
	}: {
		localPlayer: LtdPlayerState;
		wave: number;
		temperCost: number;
		isTeleportTargeting: boolean;
		eventsCount: number;
		onFocusLane: () => void;
		onFocusArena: () => void;
		onFocusKing: (team: 'west' | 'east') => void;
		onToggleTeleport: () => void;
		onBuildFarm: () => void;
		onHireLumber: () => void;
		onTemperArmy: () => void;
		onOpenAltar: () => void;
		onOpenKingShop: () => void;
		onToggleEvents: () => void;
	} = $props();

	let isEastSide = $derived(localPlayer.team === 'east');
	let leftTipClass =
		'lg-hud-tooltip pointer-events-none absolute top-1/2 -translate-y-1/2 left-full ml-2.5 z-50 w-max max-w-[260px] whitespace-normal text-left leading-snug rounded-md border border-[#544738]/80 px-2.5 py-1.5 text-[11px] opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150';
	let rightTipClass =
		'lg-hud-tooltip pointer-events-none absolute top-1/2 -translate-y-1/2 right-full mr-2.5 z-50 w-max max-w-[260px] whitespace-normal text-left leading-snug rounded-md border border-[#544738]/80 px-2.5 py-1.5 text-[11px] opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150';
</script>

<!-- Left Floating Quick Dock (Lane, Teleport, Farm, Lumberjack, Temper) -->
<div
	data-testid="ltd-left-dock"
	class="lg-hud-panel absolute top-1/2 -translate-y-1/2 left-0 rounded-r-2xl rounded-l-none border-y-2 border-r-2 border-l-0 z-20 flex flex-col items-center gap-1.5 border-[#544738]/80 p-1.5 pointer-events-auto"
>
	<!-- Focus My Lane -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={onFocusLane}
			aria-label={t('ltd.camLane')}
			class="relative w-12 h-12 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#1a2030] hover:bg-[#232b40] border-sky-500/60 hover:border-sky-400 text-sky-300"
		>
			<UiIcon name="compass" class="w-6 h-6" />
		</button>
		<span
			aria-hidden="true"
			class="pointer-events-none absolute top-0 right-0 px-1 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-sky-500/50 text-sky-300"
		>
			Esc
		</span>
		<div class="{leftTipClass} text-sky-200 font-bold">{t('ltd.camLane')}</div>
	</div>

	<!-- Teleport Builder (D) -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={onToggleTeleport}
			aria-label={t('ltd.teleportBtn')}
			aria-keyshortcuts="d"
			class="relative w-12 h-12 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md {isTeleportTargeting
				? 'bg-sky-500/30 border-sky-300 text-sky-100 ring-2 ring-sky-400/50 animate-pulse'
				: 'bg-[#1a2030] hover:bg-[#232b40] border-slate-700 hover:border-sky-400 text-sky-300'}"
		>
			<UiIcon name="footprints" class="w-5 h-5" />
		</button>
		<span
			aria-hidden="true"
			class="pointer-events-none absolute top-0 right-0 px-1 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-sky-500/50 text-sky-300"
		>
			D
		</span>
		<div class="{leftTipClass} text-sky-200 flex flex-col gap-0.5">
			<span class="font-bold">{t('ltd.teleportBtn')}</span>
			<span class="text-[10px] text-slate-300 font-normal">{t('ltd.teleportTargeting')}</span>
		</div>
	</div>

	<div class="w-8 h-px bg-[#544738]/70 my-0.5"></div>

	<!-- Build Farm (+8 food) -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={onBuildFarm}
			aria-label={t('ltd.farmBtn')}
			class="relative w-12 h-12 rounded-xl border-2 flex flex-col items-center justify-center transition cursor-pointer shadow-md bg-[#16271d] hover:bg-[#1d3828] border-emerald-600/60 hover:border-emerald-400 text-emerald-300"
		>
			<UiIcon name="sprout" class="w-5 h-5" />
		</button>
		<span
			aria-hidden="true"
			class="pointer-events-none absolute bottom-1 inset-x-0 text-center text-[8px] font-mono font-bold leading-none text-emerald-200"
		>
			+8
		</span>
		<div class="{leftTipClass} text-emerald-200 flex flex-col gap-0.5">
			<span class="font-bold">{t('ltd.farmBtn')}</span>
			<span class="text-[10px] text-slate-300 font-normal">{t('ltd.farmTip')}</span>
		</div>
	</div>

	<!-- Hire Lumberjack -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={onHireLumber}
			aria-label={t('ltd.lumberBtn')}
			class="relative w-12 h-12 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#15242b] hover:bg-[#1c333d] border-teal-500/60 hover:border-teal-400 text-teal-300"
		>
			<UiIcon name="axe" class="w-5 h-5" />
		</button>
		<span
			aria-hidden="true"
			class="pointer-events-none absolute -bottom-1 -right-1 bg-teal-600 text-white text-[9px] min-w-[16px] h-4 px-1 rounded-full font-mono font-bold flex items-center justify-center leading-none border border-teal-300/60"
		>
			{localPlayer.lumberWorkersCount}
		</span>
		<div class="{leftTipClass} text-teal-200 flex flex-col gap-0.5">
			<span class="font-bold">{t('ltd.lumberBtn')} ({localPlayer.lumberWorkersCount})</span>
			<span class="text-[10px] text-slate-300 font-normal">{t('ltd.lumberTip')}</span>
		</div>
	</div>

	<!-- Temper Army (unlocks Wave 8) -->
	<div class="relative group/tip">
		<button
			type="button"
			disabled={wave < LTD_TEMPER_UNLOCK_WAVE}
			onclick={onTemperArmy}
			aria-label={t('ltd.temperBtn', { cost: temperCost })}
			class="relative w-12 h-12 rounded-xl border-2 flex items-center justify-center transition shadow-md {wave >=
			LTD_TEMPER_UNLOCK_WAVE
				? 'bg-[#2a1a12] hover:bg-[#3c2416] border-orange-500/70 hover:border-orange-400 text-orange-300 cursor-pointer'
				: 'bg-[#121620] border-slate-800 text-slate-600 opacity-50 cursor-not-allowed'}"
		>
			<UiIcon name="flame" class="w-5 h-5" />
		</button>
		{#if localPlayer.temperLevel > 0}
			<span
				aria-hidden="true"
				class="pointer-events-none absolute -bottom-1 -left-1 bg-orange-500 text-slate-950 text-[9px] w-4 h-4 rounded-full font-bold flex items-center justify-center leading-none"
			>
				{localPlayer.temperLevel}
			</span>
		{/if}
		<div class="{leftTipClass} text-orange-200 flex flex-col gap-0.5">
			<span class="font-bold">{t('ltd.temperBtn', { cost: temperCost })}</span>
			<span class="text-[10px] text-slate-300 font-normal">{t('ltd.temperTip')}</span>
		</div>
	</div>
</div>

<!-- Right Floating Quick Dock (Wave Altar, King Shop, Arena Focus, Kings, Events Log) -->
<div
	data-testid="ltd-right-dock"
	class="lg-hud-panel absolute top-1/2 -translate-y-1/2 right-0 rounded-l-2xl rounded-r-none border-y-2 border-l-2 border-r-0 z-20 flex flex-col items-center gap-1.5 border-[#544738]/80 p-1.5 pointer-events-auto"
>
	<!-- Wave Altar -->
	<div class="relative group/tip">
		<button
			type="button"
			data-testid="ltd-altar-open-btn"
			onclick={onOpenAltar}
			aria-label={t('ltd.altarBtn')}
			class="relative w-14 h-14 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#16192b] hover:bg-[#222745] border-indigo-500/70 hover:border-indigo-400 text-indigo-200"
		>
			<UiIcon name="sparkles" class="w-7 h-7 text-indigo-300" />
		</button>
		{#if localPlayer.altar.nextBoostPct > 0}
			<span
				aria-hidden="true"
				class="pointer-events-none absolute -bottom-1 -right-1 text-[9px] font-mono bg-indigo-600 px-1 py-0.5 rounded text-white font-bold leading-none border border-indigo-300/60"
			>
				+{localPlayer.altar.nextBoostPct}%
			</span>
		{/if}
		<div class="{rightTipClass} text-indigo-200 flex flex-col gap-0.5">
			<span class="font-bold">{t('ltd.altarBtn')}</span>
			<span class="text-[10px] text-slate-300 font-normal">{t('ltd.altarTip')}</span>
		</div>
	</div>

	<!-- King Shop & Upgrades -->
	<div class="relative group/tip">
		<button
			type="button"
			data-testid="ltd-king-open-btn"
			onclick={onOpenKingShop}
			aria-label={t('ltd.kingShopBtn')}
			class="relative w-14 h-14 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#211b10] hover:bg-[#312716] border-amber-500/70 hover:border-amber-400 text-amber-300"
		>
			<UiIcon name="crown" class="w-7 h-7 text-amber-400" />
		</button>
		<div class="{rightTipClass} text-amber-200 flex flex-col gap-0.5">
			<span class="font-bold">{t('ltd.kingShopBtn')}</span>
			<span class="text-[10px] text-slate-300 font-normal">{t('ltd.kingShopTip')}</span>
		</div>
	</div>

	<div class="w-8 h-px bg-[#544738]/70 my-0.5"></div>

	<!-- Focus Event Arena -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={onFocusArena}
			aria-label={t('ltd.camArena')}
			class="relative w-12 h-12 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#1a2030] hover:bg-[#232b40] border-cyan-500/60 hover:border-cyan-400 text-cyan-300"
		>
			<UiIcon name="swords" class="w-5 h-5" />
		</button>
		<div class="{rightTipClass} text-cyan-200 font-bold">{t('ltd.camArena')}</div>
	</div>

	<!-- Focus Own King / Enemy King -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={() => onFocusKing(isEastSide ? 'east' : 'west')}
			aria-label={isEastSide ? t('ltd.camEastKing') : t('ltd.camWestKing')}
			class="relative w-12 h-12 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#1a2030] hover:bg-[#232b40] border-slate-700 hover:border-amber-400 text-amber-300"
		>
			<UiIcon name="castle" class="w-5 h-5" />
		</button>
		<div class="{rightTipClass} text-amber-200 font-bold">
			{isEastSide ? t('ltd.camEastKing') : t('ltd.camWestKing')}
		</div>
	</div>

	<!-- Events Log Toggle -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={onToggleEvents}
			aria-label={t('ltd.eventsLog')}
			class="relative w-12 h-12 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#1a2030] hover:bg-[#232b40] border-slate-700 hover:border-amber-400 text-slate-200"
		>
			<UiIcon name="scroll" class="w-5 h-5 text-amber-300" />
		</button>
		{#if eventsCount > 0}
			<span
				aria-hidden="true"
				class="pointer-events-none absolute -bottom-1 -right-1 bg-amber-500 text-slate-950 text-[9px] min-w-[16px] h-4 px-1 rounded-full font-bold flex items-center justify-center leading-none"
			>
				{Math.min(99, eventsCount)}
			</span>
		{/if}
		<div class="{rightTipClass} text-amber-200 font-bold">{t('ltd.eventsLog')}</div>
	</div>
</div>
