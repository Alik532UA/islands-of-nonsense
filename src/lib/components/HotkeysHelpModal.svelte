<script lang="ts">
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import { t } from '$lib/i18n';
	import { focusTrap } from '$lib/utils/focusTrap';

	let {
		isOpen = false,
		onClose
	}: {
		isOpen: boolean;
		onClose: () => void;
	} = $props();

	let shortcuts = $derived([
		{ key: 'Q..V', desc: t('hotkeysModal.desc.buildGrid') },
		{ key: t('hotkeysModal.key.space'), desc: t('hotkeysModal.desc.selectBuilder') },
		{ key: 'Enter', desc: t('hotkeysModal.desc.selectCastle') },
		{ key: 'P', desc: t('hotkeysModal.desc.pause') },
		{ key: 'Esc', desc: t('hotkeysModal.desc.esc') },
		{ key: 'C', desc: t('hotkeysModal.desc.commanders') },
		{ key: 'K', desc: t('hotkeysModal.desc.forge') },
		{ key: 'F', desc: t('hotkeysModal.desc.blink') },
		{ key: 'B', desc: t('hotkeysModal.desc.shop') },
		{ key: '1 – 6', desc: t('hotkeysModal.desc.quickBuy') },
		{ key: 'E / R / Q', desc: t('hotkeysModal.desc.radial') },
		{ key: 'X', desc: t('hotkeysModal.desc.rescue') },
		{ key: 'Z', desc: t('hotkeysModal.desc.raceSkill') },
		{ key: t('hotkeysModal.key.castleShots'), desc: t('hotkeysModal.desc.castleCannon') },
		{ key: 'T / G', desc: t('hotkeysModal.desc.quickCannon') },
		{ key: 'F9', desc: t('hotkeysModal.desc.guide') },
		{ key: t('hotkeysModal.key.shiftClick'), desc: t('hotkeysModal.desc.batchBuild') },
		{ key: t('hotkeysModal.key.arrows'), desc: t('hotkeysModal.desc.panCamera') },
		{ key: t('hotkeysModal.key.wheel'), desc: t('hotkeysModal.desc.zoom') }
	]);

	function handleKeydown(e: KeyboardEvent) {
		if (!isOpen) return;
		if (e.key === 'Escape') {
			e.stopPropagation();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if isOpen}
	<div
		class="lg-hud-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 select-none animate-in fade-in duration-150"
		role="dialog"
		aria-modal="true"
		aria-label={t('hotkeysModal.ariaLabel')}
		use:focusTrap
	>
		<div
			class="lg-hud-modal relative w-full max-w-lg max-h-[90vh] flex flex-col border border-amber-400/45 rounded-2xl p-5 text-slate-200 overflow-hidden"
		>
			<!-- Header -->
			<div class="flex items-center justify-between pb-3 border-b border-slate-800 shrink-0">
				<div class="flex items-center gap-2.5">
					<div class="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400">
						<UiIcon name="keyboard" class="w-5 h-5" />
					</div>
					<div>
						<h2 class="text-base font-bold text-amber-200">{t('hotkeysModal.title')}</h2>
						<p class="text-xs text-slate-400">{t('hotkeysModal.subtitle')}</p>
					</div>
				</div>
				<button
					type="button"
					onclick={onClose}
					class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
					aria-label={t('hotkeysModal.closeAria')}
					data-testid="hotkeys-close-btn"
				>
					<UiIcon name="x" class="w-5 h-5" />
				</button>
			</div>

			<!-- Shortcuts list -->
			<div class="mt-4 flex-1 overflow-y-auto space-y-2 pr-1">
				{#each shortcuts as s}
					<div
						class="lg-hud-subcard flex items-center justify-between py-1.5 px-3 rounded-xl border border-slate-700/70 hover:border-amber-400/50 transition"
					>
						<span class="text-xs text-slate-300">{s.desc}</span>
						<kbd
							class="px-2.5 py-1 text-xs font-mono font-bold bg-[#1a2130] text-amber-300 border border-amber-500/30 rounded-lg shadow-inner"
						>
							{s.key}
						</kbd>
					</div>
				{/each}
			</div>

			<!-- Footer -->
			<div class="mt-4 pt-3 border-t border-slate-800 flex justify-end shrink-0">
				<button
					type="button"
					onclick={onClose}
					class="px-5 py-2 text-xs font-bold text-slate-900 bg-amber-400 hover:bg-amber-300 rounded-xl transition cursor-pointer shadow-md"
				>
					{t('hotkeysModal.gotIt')}
				</button>
			</div>
		</div>
	</div>
{/if}
