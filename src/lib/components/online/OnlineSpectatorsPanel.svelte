<script lang="ts">
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import Avatar from '$lib/components/ui/Avatar.svelte';
	import Flag from '$lib/components/ui/Flag.svelte';
	import { MAX_ROOM_SPECTATORS, type Member } from '$lib/net/roomTypes';
	import { t } from '$lib/i18n';

	interface Props {
		spectatorsList: Member[];
		resolvedAvatars: Map<string, string | undefined>;
		hostUid: string | undefined;
		localUid: string | null;
		isEffectiveHost: boolean;
		canSwitchToSpectator: boolean;
		isLocalSpectator: boolean;
		canSwitchToPlayer: boolean;
		onKick: (uid: string) => Promise<void> | void;
		onToggleSpectatorRole: () => Promise<void> | void;
	}

	let {
		spectatorsList,
		resolvedAvatars,
		hostUid,
		localUid,
		isEffectiveHost,
		canSwitchToSpectator,
		isLocalSpectator,
		canSwitchToPlayer,
		onKick,
		onToggleSpectatorRole
	}: Props = $props();
</script>

<div
	data-testid="lobby-spectators-panel"
	class="mb-4 px-3 py-2.5 rounded-[10px] border border-sky-500/25 bg-[#0b101b]/90 flex flex-wrap items-center justify-between gap-2 text-xs"
>
	<div class="flex flex-wrap items-center gap-2 min-w-0">
		<span class="font-bold text-sky-300 flex items-center gap-1.5 shrink-0">
			<UiIcon name="eye" class="w-3.5 h-3.5" />
			<span>
				{t('online.hud.spectatorsTitle', {
					count: spectatorsList.length,
					max: MAX_ROOM_SPECTATORS
				})}
			</span>
		</span>
		{#if spectatorsList.length === 0}
			<span class="text-slate-500 italic">{t('online.hud.noSpectators')}</span>
		{:else}
			{#each spectatorsList as spec (spec.uid)}
				<div
					class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#151c2c] border {spec.uid ===
					hostUid
						? 'border-amber-500/60 text-amber-100'
						: 'border-slate-700 text-slate-200'}"
				>
					<Avatar avatar={resolvedAvatars.get(spec.uid) ?? spec.avatar} size={18} showDefault />
					<span class="font-semibold truncate max-w-[120px]">{spec.name}</span>
					{#if spec.uid === hostUid}
						<UiIcon name="crown" class="w-3 h-3 text-amber-400 shrink-0" />
					{/if}
					{#if spec.country}
						<Flag code={spec.country} />
					{/if}
					{#if isEffectiveHost && spec.uid !== localUid}
						<button
							type="button"
							onclick={() => void onKick(spec.uid)}
							class="text-rose-400 hover:text-rose-200 ml-0.5 cursor-pointer"
							title={t('online.hud.kickPlayer')}
							aria-label={t('online.hud.kickPlayer')}
						>
							✕
						</button>
					{/if}
				</div>
			{/each}
		{/if}
	</div>
	<div class="flex items-center gap-2 shrink-0">
		{#if canSwitchToSpectator}
			<button
				type="button"
				data-testid="lobby-sit-spectator-btn"
				onclick={onToggleSpectatorRole}
				class="px-2.5 py-1 rounded-[6px] bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-[11px] font-bold text-sky-200 cursor-pointer transition"
			>
				{t('online.hud.sitHere')}
			</button>
		{:else if isLocalSpectator && canSwitchToPlayer}
			<button
				type="button"
				data-testid="lobby-spectators-become-player-btn"
				onclick={onToggleSpectatorRole}
				class="px-2.5 py-1 rounded-[6px] bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-[11px] font-bold text-amber-200 cursor-pointer transition"
			>
				{t('online.hud.becomePlayer')}
			</button>
		{/if}
	</div>
</div>
