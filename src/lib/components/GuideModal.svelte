<script lang="ts">
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import { DAMAGE_MULTIPLIERS } from '$lib/engine/damageMatrix';
	import { t } from '$lib/i18n';
	let {
		isOpen = $bindable(false)
	}: {
		isOpen: boolean;
	} = $props();

	const RULES = [
		['income', 'text-amber-300'],
		['bounty', 'text-amber-300'],
		['commanders', 'text-indigo-300'],
		['lumber', 'text-emerald-300'],
		['food', 'text-amber-300']
	] as const;

	const MATRIX = [
		{ attack: 'normal', color: 'text-amber-300', armor: ['small', 'medium', 'fort'] },
		{ attack: 'pierce', color: 'text-emerald-300', armor: ['small', 'none', 'fort'] },
		{ attack: 'magic', color: 'text-blue-300', armor: ['large', 'small', 'fort'] },
		{ attack: 'siege', color: 'text-rose-300', armor: ['fort', 'none', 'medium'] }
	] as const;

	const HOTKEYS = $derived([
		['Q..V', 'build'],
		['C', 'commander'],
		['F', 'forge'],
		['B', 'shop'],
		['R', 'ability'],
		['E', 'rescue'],
		[t('guide.space'), 'worker'],
		['P', 'pause'],
		['F9 / H', 'help'],
		['Esc', 'esc']
	]);
</script>

{#if isOpen}
	<div
		role="dialog"
		aria-modal="true"
		aria-label={t('guide.title')}
		data-testid="guide-modal"
		class="lg-hud-backdrop fixed inset-0 flex items-center justify-center z-50 p-4 select-none"
	>
		<div
			class="lg-hud-modal border-2 border-[#544738]/80 rounded-2xl w-full max-w-3xl p-6 text-white relative flex flex-col max-h-[85vh] overflow-hidden"
		>
			<button
				type="button"
				onclick={() => (isOpen = false)}
				data-testid="guide-close-btn"
				class="absolute top-4 right-4 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition cursor-pointer"
				aria-label={t('guide.close')}
			>
				<UiIcon name="x" class="w-5 h-5" />
			</button>

			<!-- Header -->
			<div class="flex items-center gap-3 border-b border-[#3b3226] pb-3.5 mb-4 shrink-0">
				<div class="p-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400">
					<UiIcon name="bookOpen" class="w-5 h-5" />
				</div>
				<div>
					<h2 class="text-base font-bold text-amber-200 flex items-center gap-2">
						<span>{t('guide.title')}</span>
						<span
							class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/50 border border-amber-500/40 text-amber-300"
						>
							F9
						</span>
					</h2>
					<p class="text-xs text-slate-400">{t('guide.subtitle')}</p>
				</div>
			</div>

			<!-- Content -->
			<div class="overflow-y-auto pr-2 space-y-4 text-xs text-slate-300 flex-1">
				<!-- Economy & Rules -->
				<div class="lg-hud-subcard p-3.5 rounded-xl border border-slate-700/70">
					<h3 class="font-bold text-sm text-emerald-300 flex items-center gap-1.5 mb-2">
						<UiIcon name="coins" class="w-4 h-4 text-emerald-400" />
						{t('guide.economy')}
					</h3>
					<ul class="space-y-1.5 leading-relaxed">
						{#each RULES as [rule, color] (rule)}
							<li>
								• <strong class={color}>{t(`guide.${rule}`)}</strong>
								{t(`guide.${rule}Text`)}
							</li>
						{/each}
					</ul>
				</div>

				<!-- Damage & Armor Matrix -->
				<div class="bg-[#181d28] p-3.5 rounded-xl border border-slate-800">
					<h3 class="font-bold text-sm text-blue-300 flex items-center gap-1.5 mb-2">
						<UiIcon name="shield" class="w-4 h-4 text-blue-400" />
						{t('guide.matrix')}
					</h3>
					<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] text-center font-mono">
						{#each MATRIX as { attack, color, armor } (attack)}
							<div class="p-2 bg-slate-900 rounded-lg border border-slate-700">
								<strong class="{color} block mb-1">{t(`combat.attack.${attack}`)}</strong>
								{#each armor as type (type)}
									<div>
										{t(`combat.armor.${type}`)}: {Math.round(
											DAMAGE_MULTIPLIERS[attack][type] * 100
										)}%
									</div>
								{/each}
							</div>
						{/each}
					</div>
				</div>

				<!-- Hotkeys Section -->
				<div class="bg-[#181d28] p-3.5 rounded-xl border border-slate-800">
					<h3 class="font-bold text-sm text-amber-300 flex items-center gap-1.5 mb-2">
						<UiIcon name="keyboard" class="w-4 h-4 text-amber-400" />
						{t('guide.hotkeys')}
					</h3>
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
						{#each HOTKEYS as [key, action] (action)}
							<div>
								<kbd
									class="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700 text-amber-300 font-mono"
								>
									{key}
								</kbd>
								— {t(`guide.key.${action}`)}
							</div>
						{/each}
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}
