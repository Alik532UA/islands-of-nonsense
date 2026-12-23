<script lang="ts">
	import type { Simulation } from '$lib/engine/simulation';
	import type { PlayerState } from '$lib/engine/types';
	import type { MatchReplayData } from '$lib/engine/replaySerializer';
	import { formatRaceName } from '$lib/engine/gameData';
	import { localizeRaceName } from '$lib/i18n/entityNames';
	import { t, type Locale } from '$lib/i18n';
	import { isDesyncNotice } from '$lib/utils/desyncNotice';
	import UiIcon from '$lib/components/ui/UiIcon.svelte';

	interface Props {
		sim: Simulation;
		uiTick: number;
		matchPhase: string;
		controlledPlayer: PlayerState;
		isSpectatorView: boolean;
		isOnlineSpectator: boolean;
		isBotVsBot: boolean;
		isReplayMode: boolean;
		replayData: MatchReplayData | null;
		isBlinkTargeting: boolean;
		itemTargetingSlot: number | null;
		isRescueTargeting: boolean;
		spectatorVision: 'all' | 'west' | 'east';
		isOnline: boolean;
		localTeam: 'west' | 'east';
		peerOnline: boolean;
		peerPingMs: number | null;
		networkNotice: string | null;
		desyncLogCopied: boolean;
		locale: Locale;
		onCancelBlink: () => void;
		onCancelItemTarget: () => void;
		onCancelRescue: () => void;
		onSelectSpectatorVision: (vision: 'all' | 'west' | 'east') => void;
		onSelectBotControl: (slot: number, centerCamera: boolean) => void;
		onExitReplay: () => void;
		onCopyDesyncLog: () => void;
	}

	let {
		sim,
		uiTick,
		matchPhase,
		controlledPlayer,
		isSpectatorView,
		isOnlineSpectator,
		isBotVsBot,
		isReplayMode,
		replayData,
		isBlinkTargeting,
		itemTargetingSlot,
		isRescueTargeting,
		spectatorVision,
		isOnline,
		localTeam,
		peerOnline,
		peerPingMs,
		networkNotice,
		desyncLogCopied,
		locale,
		onCancelBlink,
		onCancelItemTarget,
		onCancelRescue,
		onSelectSpectatorVision,
		onSelectBotControl,
		onExitReplay,
		onCopyDesyncLog
	}: Props = $props();
</script>

{#if isBlinkTargeting && !isSpectatorView}
	<div
		data-testid="blink-targeting-banner"
		class="lg-hud-panel absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full border border-cyan-400/75 text-cyan-100 text-xs font-bold"
	>
		<UiIcon name="zap" class="w-4 h-4 text-cyan-300 animate-pulse shrink-0" />
		<span>{t('arena.blinkModeBanner')}</span>
		<button
			type="button"
			onclick={onCancelBlink}
			class="px-2 py-0.5 rounded bg-slate-900/90 hover:bg-slate-800 border border-slate-600 text-[11px] text-slate-200 cursor-pointer"
		>
			{t('online.cancel')}
		</button>
	</div>
{/if}

{#if itemTargetingSlot !== null}
	<div
		data-testid="item-targeting-banner"
		class="lg-hud-panel absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full border border-amber-400/75 text-amber-100 text-xs font-bold"
	>
		<UiIcon name="coins" class="w-4 h-4 text-amber-300 animate-pulse shrink-0" />
		<span>{t('arena.itemDropBanner')}</span>
		<button
			type="button"
			onclick={onCancelItemTarget}
			class="px-2 py-0.5 rounded bg-slate-900/90 hover:bg-slate-800 border border-slate-600 text-[11px] text-slate-200 cursor-pointer"
		>
			{t('online.cancel')}
		</button>
	</div>
{/if}

{#if isRescueTargeting && !isSpectatorView}
	<div
		data-testid="rescue-targeting-banner"
		class="absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-amber-950/90 border border-amber-400/75 text-amber-100 text-xs font-bold shadow-xl backdrop-blur-md"
	>
		<UiIcon name="flame" class="w-4 h-4 text-rose-400 animate-pulse shrink-0" />
		<span>{t('battle.rescueTargetingHint')}</span>
		<button
			type="button"
			onclick={onCancelRescue}
			class="px-2 py-0.5 rounded bg-slate-900/90 hover:bg-slate-800 border border-slate-600 text-[11px] text-slate-200 cursor-pointer"
		>
			{t('online.cancel')}
		</button>
	</div>
{/if}

{#snippet playerSwitcherButtons()}
	{#each sim.allPlayers as botPlayer (botPlayer.slot ?? botPlayer.team)}
		{@const botSlot = botPlayer.slot ?? (botPlayer.team === 'east' ? 2 : 1)}
		{@const isActiveBot = controlledPlayer.slot === botSlot}
		<button
			type="button"
			onclick={() => onSelectBotControl(botSlot, isOnlineSpectator)}
			data-testid="bot-switch-btn-{botSlot}"
			class="flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[11px] font-bold transition cursor-pointer touch-manipulation {isActiveBot
				? 'bg-amber-950/80 border-amber-400 text-amber-200 shadow-[0_0_8px_rgba(251,191,36,0.35)]'
				: 'bg-[#181e2c] hover:bg-[#232b3e] border-[#3b3226] text-slate-300 hover:text-white'}"
			title="{botPlayer.name} ({localizeRaceName(formatRaceName(botPlayer.race), locale)})"
		>
			<span
				class="w-2 h-2 rounded-full shrink-0"
				style="background-color: {botPlayer.color?.lightHex ??
					(botPlayer.team === 'west' ? '#3b82f6' : '#ef4444')};"
			></span>
			<span>{isOnlineSpectator ? botPlayer.name : t('arena.botSlot', { slot: botSlot })}</span>
			<span class="text-[9px] text-slate-400 font-normal">
				({localizeRaceName(formatRaceName(botPlayer.race), locale)})
			</span>
		</button>
	{/each}
{/snippet}

{#if isOnlineSpectator && matchPhase === 'BATTLE' && sim.allPlayers?.length > 0}
	<!-- Online Spectator Switcher & Vision Mode Dock -->
	<div
		data-testid="online-spectator-switcher"
		class="lg-hud-panel absolute top-14 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1 rounded-xl border border-[#544738]/80"
	>
		<div
			class="flex items-center gap-1 pr-2 mr-1 border-r border-slate-700"
			data-testid="spectator-vision-switcher"
		>
			{#each [{ id: 'all' as const, label: t('online.spectator.visionAll') }, { id: 'west' as const, label: t('online.hud.teamWest') }, { id: 'east' as const, label: t('online.hud.teamEast') }] as vOpt (vOpt.id)}
				<button
					type="button"
					onclick={() => onSelectSpectatorVision(vOpt.id)}
					data-testid="spectator-vision-{vOpt.id}-btn"
					class="px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer transition {spectatorVision ===
					vOpt.id
						? 'bg-sky-500/25 border-sky-400 text-sky-200'
						: 'bg-[#181e2c] hover:bg-[#232b3e] border-slate-700 text-slate-400'}"
				>
					{vOpt.label}
				</button>
			{/each}
		</div>
		{@render playerSwitcherButtons()}
	</div>
{:else if isBotVsBot && matchPhase === 'BATTLE' && sim.allPlayers?.length > 0}
	<!-- Bot Switcher Pill Dock for Controlling Any Bot in Bot vs Bot Matches -->
	<div
		data-testid="spectator-bot-switcher"
		class="lg-hud-panel absolute top-14 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1 rounded-xl border border-[#544738]/80"
	>
		{@render playerSwitcherButtons()}
	</div>
{/if}

{#if isReplayMode && replayData}
	{@const totalTicks = replayData.result?.totalTicks ?? sim.tick}
	{@const currentTick = uiTick >= 0 ? sim.tick : sim.tick}
	{@const running = uiTick >= 0 ? sim.isRunning : sim.isRunning}
	{@const curSpeed = uiTick >= 0 ? sim.speed : sim.speed}
	<div
		data-testid="replay-player-bar"
		class="lg-hud-panel absolute top-14 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-xl border border-emerald-500/50 text-xs text-slate-100"
	>
		<span
			class="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-black uppercase text-[10px]"
		>
			{t('replay.playerBadge')}
		</span>
		<span class="font-mono text-amber-300 tabular-nums">
			{currentTick} / {Math.max(currentTick, totalTicks)}
		</span>
		<button
			type="button"
			onclick={() => {
				sim.isRunning = !sim.isRunning;
				sim.notifyStateChanged();
			}}
			class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
		>
			{running ? t('arena.pauseShort') : t('arena.playShort')}
		</button>
		{#each [1, 2, 4] as sp (sp)}
			<button
				type="button"
				onclick={() => {
					sim.speed = sp;
					sim.notifyStateChanged();
				}}
				class="px-1.5 py-1 rounded font-mono font-bold cursor-pointer {curSpeed === sp
					? 'bg-amber-500 text-slate-950'
					: 'bg-slate-800 text-slate-300 hover:bg-slate-700'}"
			>
				{sp}x
			</button>
		{/each}
		<button
			type="button"
			onclick={onExitReplay}
			class="px-2.5 py-1 rounded bg-rose-950/80 hover:bg-rose-900 text-rose-200 font-bold cursor-pointer"
		>
			{t('replay.exit')}
		</button>
	</div>
{/if}

{#if isOnline}
	{@const desyncNotice = isDesyncNotice(networkNotice)}
	<div
		class="absolute {isOnlineSpectator
			? 'top-24'
			: 'top-16'} left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold backdrop-blur-md shadow-md border {desyncNotice
			? 'pointer-events-auto bg-rose-950/90 border-rose-500/60 text-rose-200'
			: peerOnline
				? 'pointer-events-none bg-emerald-950/80 border-emerald-500/40 text-emerald-300'
				: 'pointer-events-none bg-amber-950/80 border-amber-500/40 text-amber-300'}"
	>
		<span
			class="inline-block w-2 h-2 rounded-full {desyncNotice
				? 'bg-rose-400 animate-ping'
				: peerOnline
					? 'bg-emerald-400 animate-pulse'
					: 'bg-amber-400'}"
		></span>
		<span>
			{#if desyncNotice}
				{networkNotice}
			{:else if isOnlineSpectator}
				{t('online.spectator.badge')}{peerPingMs !== null
					? ` · ${peerPingMs} ${t('arena.msUnit')}`
					: ''}
			{:else if peerOnline}
				{t('arena.onlinePvp', {
					side: localTeam === 'west' ? t('arena.westYou') : t('arena.eastYou')
				})}{peerPingMs !== null ? ` · ${peerPingMs} ${t('arena.msUnit')}` : ''}
			{:else}
				{networkNotice ?? t('arena.waitingOpponent')}
			{/if}
		</span>
		{#if desyncNotice}
			<button
				type="button"
				onclick={onCopyDesyncLog}
				data-testid="copy-desync-log-btn"
				class="ml-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/50 text-rose-100 transition-colors cursor-pointer"
			>
				{desyncLogCopied ? t('arena.copiedTick') : t('arena.copyLog')}
			</button>
		{/if}
	</div>
{/if}
