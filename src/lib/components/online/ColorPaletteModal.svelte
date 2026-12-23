<script lang="ts">
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import { ALL_PLAYER_COLORS } from '$lib/engine/types';
	import { localName, t } from '$lib/i18n';
	import { focusTrap } from '$lib/utils/focusTrap';
	import type { Member, RoomSlotKey, RoomSlotSetting } from '$lib/net/roomTypes';

	let {
		paletteTarget,
		roomSlots,
		members,
		humanClaimedColorIds,
		onPickColor,
		onClose
	}: {
		paletteTarget: {
			slotKey: RoomSlotKey;
			isBot: boolean;
			currentColorId?: number;
		} | null;
		roomSlots: Record<RoomSlotKey, RoomSlotSetting>;
		members: Member[];
		humanClaimedColorIds: Set<number>;
		onPickColor: (colorId: number | null) => void;
		onClose: () => void;
	} = $props();

	let isBotTarget = $derived(Boolean(paletteTarget?.isBot));
	let takenByOtherBots = $derived(
		paletteTarget
			? new Set(
					(Object.entries(roomSlots) as Array<[RoomSlotKey, RoomSlotSetting]>)
						.filter(
							([k, s]) =>
								k !== paletteTarget.slotKey && s.kind === 'bot' && typeof s.colorId === 'number'
						)
						.map(([, s]) => s.colorId as number)
				)
			: new Set<number>()
	);

	function handleKeydown(e: KeyboardEvent) {
		if (paletteTarget && e.key === 'Escape') {
			e.stopPropagation();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if paletteTarget}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
		role="dialog"
		aria-modal="true"
		aria-label={t('online.hud.pickColor')}
		data-testid="lobby-color-picker-modal"
		use:focusTrap
	>
		<div
			class="w-full max-w-xs rounded-[14px] bg-gradient-to-b from-[#171d2b] to-[#0c1018] border-2 border-[#8c7456] p-4 shadow-2xl space-y-3"
		>
			<div class="flex items-center justify-between pb-2 border-b border-[#3b3226]">
				<span
					class="text-sm font-black uppercase tracking-wide text-amber-300 flex items-center gap-1.5"
				>
					<UiIcon name="palette" class="w-4 h-4" />
					<span>{t('online.hud.pickColor')}</span>
				</span>
				<button
					type="button"
					onclick={onClose}
					aria-label={t('hotkeysModal.closeAria')}
					class="px-2 py-0.5 rounded-[6px] bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs cursor-pointer"
				>
					✕
				</button>
			</div>

			<button
				type="button"
				onclick={() => onPickColor(null)}
				data-testid="palette-color-random"
				class="w-full py-2 px-3 rounded-[8px] border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition {paletteTarget.currentColorId ===
				undefined
					? 'bg-amber-500/20 border-amber-400 text-amber-200'
					: 'bg-[#141a26] border-slate-700 text-slate-300 hover:border-amber-400/50'}"
			>
				<UiIcon name="dices" class="w-4 h-4 text-amber-300" />
				<span>{t('online.hud.randomColor')}</span>
			</button>

			<div class="grid grid-cols-7 gap-2">
				{#each ALL_PLAYER_COLORS as c (c.id)}
					{@const humanContenders = members.filter(
						(m) => m.role === 'player' && m.colorId === c.id
					).length}
					{@const disabledForBot =
						isBotTarget && (humanClaimedColorIds.has(c.id) || takenByOtherBots.has(c.id))}
					{@const isSelected = paletteTarget.currentColorId === c.id}
					<button
						type="button"
						disabled={disabledForBot}
						onclick={() => onPickColor(c.id)}
						data-testid="palette-color-{c.id}"
						title={disabledForBot
							? `${localName(c)} (${t('online.hud.colorTakenByPlayer')})`
							: `${localName(c)}${humanContenders > 0 && !isBotTarget ? ` (${t('online.hud.contenders', { n: humanContenders })})` : ''}`}
						class="relative w-9 h-9 rounded-[6px] border-2 flex items-center justify-center transition {disabledForBot
							? 'opacity-20 cursor-not-allowed border-slate-700'
							: isSelected
								? 'border-white ring-2 ring-amber-400 scale-105 cursor-pointer'
								: 'border-white/30 hover:border-white cursor-pointer hover:scale-105'}"
						style="background-color: {c.hex};"
					>
						{#if isSelected}
							<UiIcon
								name="check"
								class="w-4 h-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
							/>
						{:else if !isBotTarget && humanContenders > 0}
							<span
								class="text-[9px] font-mono font-black px-1 rounded-[4px] bg-black/80 text-amber-300"
							>
								×{humanContenders}
							</span>
						{/if}
					</button>
				{/each}
			</div>
		</div>
	</div>
{/if}
