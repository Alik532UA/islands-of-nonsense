<script lang="ts">
	import { t } from '$lib/i18n';
	import { LTD_ECONOMY } from '../data/ltdData';

	let {
		pendingWave = null,
		pendingFinalSolo = false,
		onChooseReward,
		onChooseFinal
	}: {
		pendingWave: number | null;
		pendingFinalSolo: boolean;
		onChooseReward: (choice: 'gold' | 'lumber' | 'kingHeal' | 'gamble') => void;
		onChooseFinal: (decision: 'finish' | 'continue') => void;
	} = $props();
</script>

{#if pendingWave !== null}
	{@const goldAmt = LTD_ECONOMY.rewardChoices.goldByWave[String(pendingWave)] ?? 150}
	{@const lumberAmt = LTD_ECONOMY.rewardChoices.lumberByWave[String(pendingWave)] ?? 180}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="ltd-reward-title"
	>
		<div
			class="w-full max-w-md rounded-2xl border-2 border-amber-400/70 bg-slate-900 p-5 text-slate-100 shadow-2xl"
		>
			<h2 id="ltd-reward-title" class="text-lg font-black text-amber-300 mb-4">
				{t('ltd.rewardTitle', { wave: pendingWave })}
			</h2>
			<div class="grid grid-cols-1 gap-2">
				<button
					type="button"
					onclick={() => onChooseReward('gold')}
					class="py-3 px-4 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-200 font-bold text-sm cursor-pointer"
				>
					{t('ltd.rewardGold', { amt: goldAmt })}
				</button>
				<button
					type="button"
					onclick={() => onChooseReward('lumber')}
					class="py-3 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/60 text-emerald-200 font-bold text-sm cursor-pointer"
				>
					{t('ltd.rewardLumber', { amt: lumberAmt })}
				</button>
				<button
					type="button"
					onclick={() => onChooseReward('kingHeal')}
					class="py-3 px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 font-bold text-sm cursor-pointer"
				>
					{t('ltd.rewardHeal')}
				</button>
				<button
					type="button"
					onclick={() => onChooseReward('gamble')}
					class="py-3 px-4 rounded-xl bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/60 text-purple-200 font-bold text-sm cursor-pointer"
				>
					{t('ltd.rewardGamble')}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if pendingFinalSolo}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="ltd-final-solo-title"
	>
		<div
			class="w-full max-w-md rounded-2xl border-2 border-amber-400 bg-slate-900 p-6 text-center text-slate-100 shadow-2xl"
		>
			<h2 id="ltd-final-solo-title" class="text-xl font-black text-amber-300 mb-4">
				{t('ltd.finalSoloTitle')}
			</h2>
			<div class="flex flex-col gap-2">
				<button
					type="button"
					onclick={() => onChooseFinal('finish')}
					class="py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm cursor-pointer"
				>
					{t('ltd.finalSoloFinish')}
				</button>
				<button
					type="button"
					onclick={() => onChooseFinal('continue')}
					class="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold text-sm cursor-pointer"
				>
					{t('ltd.finalSoloContinue')}
				</button>
			</div>
		</div>
	</div>
{/if}
