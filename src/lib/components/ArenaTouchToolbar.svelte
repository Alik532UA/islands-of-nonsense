<script lang="ts">
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import { t } from '$lib/i18n';

	interface Props {
		onZoomIn: () => void;
		onZoomOut: () => void;
		onCenterBase: () => void;
		onOpenHelp: () => void;
	}

	let { onZoomIn, onZoomOut, onCenterBase, onOpenHelp }: Props = $props();
</script>

<!-- Viewport & Help Controls under minimap (WCAG 44px touch target) -->
<div
	class="flex items-center gap-1.5 select-none touch-manipulation"
	data-testid="arena-touch-controls"
>
	<button
		type="button"
		onclick={onZoomIn}
		class="min-w-[44px] min-h-[44px] rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow transition active:scale-95 cursor-pointer touch-manipulation"
		title={t('arena.zoomInTitle')}
		aria-label={t('arena.zoomInAria')}
		data-testid="arena-zoom-in"
	>
		<UiIcon name="zoomIn" class="w-4 h-4" />
	</button>
	<button
		type="button"
		onclick={onZoomOut}
		class="min-w-[44px] min-h-[44px] rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow transition active:scale-95 cursor-pointer touch-manipulation"
		title={t('arena.zoomOutTitle')}
		aria-label={t('arena.zoomOutAria')}
		data-testid="arena-zoom-out"
	>
		<UiIcon name="zoomOut" class="w-4 h-4" />
	</button>
	<button
		type="button"
		onclick={onCenterBase}
		class="min-w-[44px] min-h-[44px] rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow transition active:scale-95 cursor-pointer touch-manipulation"
		title={t('arena.centerCastle')}
		aria-label={t('arena.centerCastle')}
		data-testid="arena-center-base"
	>
		<UiIcon name="compass" class="w-4 h-4" />
	</button>
	<button
		type="button"
		onclick={onOpenHelp}
		class="min-w-[44px] min-h-[44px] rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow transition active:scale-95 cursor-pointer touch-manipulation"
		title={t('arena.hotkeysTitle')}
		aria-label={t('arena.hotkeysAria')}
		data-testid="arena-help-btn"
	>
		<UiIcon name="helpCircle" class="w-4 h-4" />
	</button>
</div>
