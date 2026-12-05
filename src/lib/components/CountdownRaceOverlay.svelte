<script lang="ts">
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import type { Simulation } from '$lib/engine/simulation';
	import type { PlayerState } from '$lib/engine/types';
	import { RACES_LIST, PLAYABLE_RACES, formatRaceName } from '$lib/engine/gameData';
	import { t, type Locale } from '$lib/i18n';
	import { localizeRaceName } from '$lib/i18n/entityNames';

	let {
		sim,
		uiTick,
		controlledPlayer,
		isOnline,
		isOnlineSpectator,
		onlinePickedRace,
		onlineRacePickError,
		countdownSeconds,
		locale,
		onSelectRace
	}: {
		sim: Simulation;
		uiTick: number;
		controlledPlayer: PlayerState;
		isOnline: boolean;
		isOnlineSpectator: boolean;
		onlinePickedRace: string | null;
		onlineRacePickError: string | null;
		countdownSeconds: number;
		locale: Locale;
		onSelectRace: (race: string) => void;
	} = $props();

	let humanPlayersList = $derived.by(() => {
		void uiTick;
		return sim.allPlayers.filter((p) => !p.isBot);
	});
	let pickedHumansCount = $derived(humanPlayersList.filter((p) => !p.pendingRacePick).length);
	let waitingForOthersOnline = $derived.by(() => {
		void uiTick;
		return (
			isOnline &&
			(isOnlineSpectator || !controlledPlayer.pendingRacePick || onlinePickedRace !== null)
		);
	});
	let availablePlayableCount = $derived.by(() => {
		void uiTick;
		return PLAYABLE_RACES.filter((r) => !sim.isRaceBanned(r)).length;
	});
	let teamScopedUr = $derived.by(() => {
		void uiTick;
		return sim.allPlayers.length > availablePlayableCount;
	});
	let playableRaceDefs = $derived(
		RACES_LIST.filter((r) => (PLAYABLE_RACES as readonly string[]).includes(r.race))
	);
</script>

<div
	class="lg-hud-backdrop absolute inset-0 flex flex-col items-center justify-center z-30 p-4 select-none"
>
	<div
		class="lg-hud-modal border-2 border-[#8c7456]/80 rounded-3xl p-5 max-w-xl w-full text-center space-y-3"
	>
		{#if waitingForOthersOnline}
			<div class="py-4 px-2 space-y-3">
				<div
					class="inline-flex items-center gap-2 px-4 py-2 bg-amber-500/20 border-2 border-amber-400/80 rounded-2xl animate-pulse"
				>
					<span class="text-2xl font-mono font-black text-amber-300">
						{countdownSeconds}
					</span>
					<span class="text-xs text-amber-200 font-bold uppercase">{t('commander.sec')}</span>
				</div>
				<div class="text-sm font-bold text-slate-100">
					{onlinePickedRace ? t('arena.raceLockedWait') : t('arena.waitingRacePickers')}
				</div>
				<div class="text-xs text-slate-400">
					{t('arena.readyCount')}
					<strong class="text-emerald-300 font-mono">
						{pickedHumansCount}/{Math.max(1, humanPlayersList.length)}
					</strong>
					{t('arena.racesHidden')}
				</div>
			</div>
		{:else}
			{#if onlineRacePickError}
				<div
					class="px-3 py-2 rounded-xl bg-rose-950/90 border border-rose-500/50 text-xs text-rose-200 font-semibold"
				>
					{onlineRacePickError}
				</div>
			{/if}
			<!-- Top Button: Random Race (+30% Gold) with countdown timer -->
			<button
				type="button"
				onclick={() => onSelectRace('random')}
				class="w-full py-2.5 px-4 rounded-2xl border transition cursor-pointer flex items-center justify-between gap-3 shadow-lg bg-gradient-to-r from-purple-950/70 via-purple-900/50 to-[#181e2b] border-purple-500/60 hover:border-purple-400 hover:bg-purple-900/60 text-purple-200 active:scale-[0.99]"
			>
				<div class="flex items-center gap-2.5">
					<UiIcon name="dices" class="w-6 h-6 text-purple-300 shrink-0" />
					<span class="text-sm font-bold tracking-wide">{t('arena.randomRace')}</span>
				</div>
				<div class="flex items-center gap-2">
					<span
						class="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-xs text-amber-300 font-black"
					>
						{t('arena.bonusGold30')}
					</span>
					<div
						class="px-2.5 py-1 bg-amber-500/20 border-2 border-amber-400/80 rounded-xl flex items-center gap-1.5 animate-pulse"
					>
						<span class="text-base font-mono font-black text-amber-300">
							{countdownSeconds}
						</span>
						<span class="text-[10px] text-amber-200 font-bold uppercase">
							{t('commander.sec')}
						</span>
					</div>
				</div>
			</button>

			{#if isOnline && humanPlayersList.length > 1}
				<div class="text-[11px] text-slate-400">
					{t('arena.readyCount')}
					<span class="text-emerald-300 font-mono font-bold">
						{pickedHumansCount}/{humanPlayersList.length}
					</span>
					{t('arena.opponentHidden')}
				</div>
			{/if}

			<!-- Race pick chips (Only the playable races) -->
			<div class="grid grid-cols-3 sm:grid-cols-4 gap-2 text-xs">
				{#each playableRaceDefs as raceDef}
					{@const isBanned = sim.isRaceBanned(raceDef.race)}
					{@const isOpponentOccupied =
						sim.gameModeConfig.uniqueRaces &&
						sim.allPlayers.some(
							(p) =>
								p !== controlledPlayer &&
								!p.pendingRacePick &&
								(!teamScopedUr || p.team === controlledPlayer.team) &&
								formatRaceName(p.race) === formatRaceName(raceDef.race)
						)}
					{@const isDisabled = isBanned || isOpponentOccupied}
					<button
						type="button"
						disabled={isDisabled}
						onclick={() => {
							if (!isDisabled) {
								onSelectRace(raceDef.race);
							}
						}}
						class="p-2.5 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 {isDisabled
							? 'bg-slate-900/40 border-red-950/60 text-slate-500 opacity-50 cursor-not-allowed'
							: 'bg-[#181e2b] border-[#3b3226] hover:border-amber-400/80 hover:bg-[#202738] text-slate-200 hover:text-white cursor-pointer active:scale-95'}"
					>
						<span class="text-xs font-bold {isBanned ? 'line-through text-red-400/80' : ''}">
							{localizeRaceName(raceDef.race, locale)}
						</span>
						{#if isBanned}
							<span
								class="text-[9px] text-red-400 font-bold flex items-center justify-center gap-1"
							>
								<UiIcon name="circleSlash" class="w-3 h-3 text-red-400 shrink-0" />
								<span>{t('arena.banTag')}</span>
							</span>
						{:else if isOpponentOccupied}
							<span class="text-[9px] text-amber-400/80 font-bold">
								{t('arena.takenUrTag')}
							</span>
						{/if}
					</button>
				{/each}
			</div>
		{/if}
	</div>
</div>
