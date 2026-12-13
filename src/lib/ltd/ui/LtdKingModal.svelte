<script lang="ts">
	import { t } from '$lib/i18n';
	import { settings } from '$lib/services/settings.svelte';
	import { LTD_ECONOMY } from '../data/ltdData';
	import { getNextKingShopItem } from '../engine/kingAndShop';
	import type { LtdKingShopKind, LtdKingState, LtdPlayerState } from '../types';

	let {
		isOpen = false,
		king,
		player,
		onClose,
		onBuyShopItem,
		onBuyUpgrade,
		onCastSkill
	}: {
		isOpen: boolean;
		king: LtdKingState;
		player: LtdPlayerState;
		onClose: () => void;
		onBuyShopItem: (itemId: string) => void;
		onBuyUpgrade: (kind: 'hp5' | 'hp1' | 'darkPresence' | 'ability1') => void;
		onCastSkill: (skill: 'presence' | 'darkForces') => void;
	} = $props();

	const SHOP_KINDS: readonly LtdKingShopKind[] = [
		'blade',
		'shield',
		'heart',
		'gloves',
		'mask',
		'chalice'
	];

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
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="ltd-king-title"
	>
		<div
			class="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl border-2 border-amber-400/60 bg-slate-900 p-5 shadow-2xl text-slate-100 space-y-5"
		>
			<div class="flex items-center justify-between border-b border-slate-700 pb-3">
				<div>
					<h2 id="ltd-king-title" class="text-lg font-black text-amber-300">
						{t('ltd.kingModalTitle')}
					</h2>
					<div class="text-xs text-slate-400">
						HP: {Math.round(king.hp)}/{king.maxHp} · Mana: {Math.round(king.mana)}/{king.maxMana} ·
						{t('ltd.kingBackpack', { used: king.backpack.length })}
					</div>
				</div>
				<button
					type="button"
					onclick={onClose}
					class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
				>
					{t('ltd.close')}
				</button>
			</div>

			<div>
				<h3 class="text-xs font-black uppercase text-amber-200 mb-2">{t('ltd.kingShopItems')}</h3>
				<div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
					{#each SHOP_KINDS as kind (kind)}
						{@const nextItem = getNextKingShopItem(king, kind)}
						<button
							type="button"
							disabled={!nextItem || player.gold < nextItem.goldCost}
							data-testid="ltd-king-shop-{kind}"
							onclick={() => nextItem && onBuyShopItem(nextItem.id)}
							class="p-3 rounded-xl border text-left transition cursor-pointer disabled:opacity-45 {nextItem
								? 'bg-slate-800 hover:bg-amber-500/20 border-slate-700'
								: 'bg-emerald-950/40 border-emerald-500/40'}"
						>
							{#if nextItem}
								<div class="text-xs font-black text-amber-300">
									{settings.locale === 'en' ? nextItem.nameEn : nextItem.nameUk}
								</div>
								<div class="text-[11px] text-yellow-200 mt-1">{nextItem.goldCost}g</div>
							{:else}
								<div class="text-xs font-black text-emerald-300">{kind.toUpperCase()} MAX</div>
							{/if}
						</button>
					{/each}
				</div>
			</div>

			<div>
				<h3 class="text-xs font-black uppercase text-emerald-300 mb-2">
					{t('ltd.kingLumberUpgrades')}
				</h3>
				<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
					<button
						type="button"
						disabled={player.lumber < LTD_ECONOMY.kingUpgrades.hp5.lumberCost}
						onclick={() => onBuyUpgrade('hp5')}
						class="p-2.5 rounded-xl bg-slate-800 hover:bg-emerald-600/25 border border-slate-700 disabled:opacity-45 text-xs font-bold cursor-pointer"
					>
						<div>+5 HP Lvl (+15 BI)</div>
						<div class="text-emerald-300">{LTD_ECONOMY.kingUpgrades.hp5.lumberCost}w</div>
					</button>
					<button
						type="button"
						disabled={player.lumber < LTD_ECONOMY.kingUpgrades.hp1.lumberCost}
						onclick={() => onBuyUpgrade('hp1')}
						class="p-2.5 rounded-xl bg-slate-800 hover:bg-emerald-600/25 border border-slate-700 disabled:opacity-45 text-xs font-bold cursor-pointer"
					>
						<div>+1 HP Lvl (+3 BI)</div>
						<div class="text-emerald-300">{LTD_ECONOMY.kingUpgrades.hp1.lumberCost}w</div>
					</button>
					<button
						type="button"
						disabled={king.darkPresenceBought ||
							player.lumber < LTD_ECONOMY.kingUpgrades.darkPresence.lumberCost}
						onclick={() => onBuyUpgrade('darkPresence')}
						class="p-2.5 rounded-xl bg-slate-800 hover:bg-purple-600/25 border border-slate-700 disabled:opacity-45 text-xs font-bold cursor-pointer"
					>
						<div>Dark Presence (+15 BI)</div>
						<div class="text-emerald-300">
							{king.darkPresenceBought
								? 'MAX'
								: `${LTD_ECONOMY.kingUpgrades.darkPresence.lumberCost}w`}
						</div>
					</button>
					<button
						type="button"
						disabled={player.lumber < LTD_ECONOMY.kingUpgrades.ability1.lumberCost}
						onclick={() => onBuyUpgrade('ability1')}
						class="p-2.5 rounded-xl bg-slate-800 hover:bg-emerald-600/25 border border-slate-700 disabled:opacity-45 text-xs font-bold cursor-pointer"
					>
						<div>+1 Skill (+2 BI)</div>
						<div class="text-emerald-300">{LTD_ECONOMY.kingUpgrades.ability1.lumberCost}w</div>
					</button>
				</div>
			</div>

			<div>
				<h3 class="text-xs font-black uppercase text-purple-300 mb-2">{t('ltd.kingSkills')}</h3>
				<div class="flex gap-2">
					<button
						type="button"
						disabled={!king.darkPresenceBought || king.mana < 300}
						onclick={() => onCastSkill('presence')}
						class="flex-1 py-2.5 px-3 rounded-xl bg-purple-900/40 hover:bg-purple-800/50 border border-purple-400/50 disabled:opacity-40 text-xs font-bold cursor-pointer"
					>
						Royal Presence (300 mana)
					</button>
					<button
						type="button"
						disabled={king.mana < 375}
						onclick={() => onCastSkill('darkForces')}
						class="flex-1 py-2.5 px-3 rounded-xl bg-rose-900/40 hover:bg-rose-800/50 border border-rose-400/50 disabled:opacity-40 text-xs font-bold cursor-pointer"
					>
						Dark Forces 60% Lifesteal (375 mana)
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
