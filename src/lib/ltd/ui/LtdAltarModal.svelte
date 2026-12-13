<script lang="ts">
	import { t } from '$lib/i18n';
	import type { LtdAltarState } from '../types';

	let {
		isOpen = false,
		altar,
		onClose,
		onSelectBoost,
		onDisableAuto,
		onCancelAll
	}: {
		isOpen: boolean;
		altar: LtdAltarState;
		onClose: () => void;
		onSelectBoost: (pct: 10 | 20 | 30 | 40 | 50, auto: boolean) => void;
		onDisableAuto: () => void;
		onCancelAll: () => void;
	} = $props();

	let autoCheck = $derived(altar.autoEnabled);
	const BOOST_OPTIONS: readonly (10 | 20 | 30 | 40 | 50)[] = [10, 20, 30, 40, 50];

	function handleKeydown(e: KeyboardEvent) {
		if (isOpen && e.key === 'Escape') {
			e.stopPropagation();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if isOpen}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="ltd-altar-title"
	>
		<div
			class="w-full max-w-md rounded-2xl border-2 border-indigo-400/60 bg-slate-900 p-5 shadow-2xl text-slate-100"
		>
			<div class="flex items-center justify-between border-b border-slate-700 pb-3 mb-4">
				<h2 id="ltd-altar-title" class="text-lg font-black text-indigo-300">
					{t('ltd.altarTitle')}
				</h2>
				<button
					type="button"
					onclick={onClose}
					class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
				>
					{t('ltd.close')}
				</button>
			</div>

			<p class="text-xs text-slate-300 mb-4">{t('ltd.altarDesc')}</p>

			<label class="flex items-center gap-2 text-xs font-bold text-amber-300 mb-4 cursor-pointer">
				<input type="checkbox" bind:checked={autoCheck} class="rounded" />
				<span>{t('ltd.altarAuto')}</span>
			</label>

			<div class="grid grid-cols-5 gap-2 mb-4">
				{#each BOOST_OPTIONS as pct (pct)}
					{#if altar.nextBoostPct === 0 || altar.nextBoostPct === pct}
						<button
							type="button"
							data-testid="ltd-altar-boost-{pct}"
							onclick={() => onSelectBoost(pct, autoCheck)}
							class="py-3 rounded-xl border text-sm font-black transition cursor-pointer {altar.nextBoostPct ===
							pct
								? 'bg-indigo-500/30 border-indigo-300 text-white'
								: 'bg-slate-800 hover:bg-indigo-600/30 border-slate-700 text-indigo-200'}"
						>
							+{pct}%
						</button>
					{/if}
				{/each}
			</div>

			<div class="flex flex-wrap gap-2">
				{#if altar.autoEnabled}
					<button
						type="button"
						onclick={onDisableAuto}
						class="flex-1 py-2 px-3 rounded-lg bg-amber-600/30 hover:bg-amber-600/50 border border-amber-400/50 text-amber-200 text-xs font-bold cursor-pointer"
					>
						{t('ltd.altarDisableAuto')}
					</button>
				{/if}
				{#if altar.nextBoostPct > 0 || altar.autoEnabled}
					<button
						type="button"
						onclick={onCancelAll}
						class="flex-1 py-2 px-3 rounded-lg bg-rose-600/30 hover:bg-rose-600/50 border border-rose-400/50 text-rose-200 text-xs font-bold cursor-pointer"
					>
						{t('ltd.altarCancel')}
					</button>
				{/if}
			</div>
		</div>
	</div>
{/if}
