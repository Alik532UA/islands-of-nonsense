<script lang="ts">
	import { onMount } from 'svelte';
	import type { Component } from 'svelte';
	import type { LtdPickMode } from '$lib/ltd/types';

	let ArenaComp = $state<Component<{
		pickMode?: LtdPickMode;
		teamSize?: number;
		botDifficulty?: number;
		roomCode?: string | null;
	}> | null>(null);
	let loadError = $state<string | null>(null);

	let pickMode = $state<LtdPickMode>('pr');
	let teamSize = $state(2);
	let botDifficulty = $state(15);
	let roomCode = $state<string | null>(null);

	onMount(() => {
		const params = new URLSearchParams(window.location.search);
		const pm = params.get('pick');
		if (pm === 'ap' || pm === 'pr' || pm === 'ar' || pm === 'sd' || pm === 'hp' || pm === 'ph') {
			pickMode = pm;
		}
		const ts = Number(params.get('teamSize'));
		if (Number.isInteger(ts) && ts >= 1 && ts <= 4) {
			teamSize = ts;
		}
		const diff = Number(params.get('diff'));
		if (Number.isFinite(diff) && diff >= 0 && diff <= 80) {
			botDifficulty = diff;
		}
		const rm = params.get('room');
		if (rm) {
			roomCode = rm.trim().toUpperCase();
		}

		let cancelled = false;
		import('$lib/ltd/ui/LtdArenaView.svelte')
			.then((mod) => {
				if (!cancelled) {
					ArenaComp = mod.default;
				}
			})
			.catch((err: unknown) => {
				if (!cancelled) {
					loadError = err instanceof Error ? err.message : String(err);
				}
			});
		return () => {
			cancelled = true;
		};
	});
</script>

<svelte:head>
	<title>Islands of Nonsense — Legion TD X20</title>
</svelte:head>

{#if loadError}
	<div class="min-h-dvh bg-[#012e4a] flex items-center justify-center p-6 text-red-200">
		{loadError}
	</div>
{:else if ArenaComp}
	<ArenaComp {pickMode} {teamSize} {botDifficulty} {roomCode} />
{:else}
	<div class="min-h-dvh bg-[#012e4a] flex items-center justify-center text-amber-200/80 text-sm">
		Loading Legion TD X20...
	</div>
{/if}
