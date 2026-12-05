<script lang="ts">
	import { t } from '$lib/i18n';
	import { toast } from '$lib/controllers/toast.svelte';
	import { generateQrSvgPath } from '$lib/utils/qrSvg';
	import { focusTrap } from '$lib/utils/focusTrap';

	let {
		isOpen = false,
		roomCode,
		shareUrl,
		onClose
	}: {
		isOpen: boolean;
		roomCode: string;
		shareUrl: string;
		onClose: () => void;
	} = $props();

	let shareQr = $derived(isOpen ? generateQrSvgPath(shareUrl) : null);

	function handleKeydown(e: KeyboardEvent) {
		if (isOpen && e.key === 'Escape') {
			e.stopPropagation();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if isOpen && shareQr}
	<div
		class="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		aria-label={t('online.hud.shareTitle', { code: roomCode })}
		data-testid="room-share-modal"
		use:focusTrap
	>
		<div
			class="w-full max-w-sm rounded-2xl bg-[#111622] border-2 border-[#8c7456] p-5 text-center space-y-4 shadow-2xl"
		>
			<div class="flex items-center justify-between">
				<h3 class="text-sm font-black uppercase tracking-wider text-amber-300">
					{t('online.hud.shareTitle', { code: roomCode })}
				</h3>
				<button
					type="button"
					onclick={onClose}
					aria-label={t('hotkeysModal.closeAria')}
					class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
				>
					✕
				</button>
			</div>

			<div class="inline-block p-3 rounded-xl bg-white shadow-inner mx-auto">
				<svg
					viewBox="0 0 {shareQr.size} {shareQr.size}"
					class="w-44 h-44 block"
					shape-rendering="crispEdges"
					aria-label="QR Code {roomCode}"
				>
					<rect width={shareQr.size} height={shareQr.size} fill="#ffffff" />
					<path d={shareQr.path} fill="#0f172a" />
				</svg>
			</div>

			<p class="text-xs text-slate-400">{t('online.hud.scanQr')}</p>

			<div
				class="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-mono text-sky-300 break-all select-all"
			>
				{shareUrl}
			</div>

			<div class="flex gap-2">
				<button
					type="button"
					onclick={async () => {
						try {
							await navigator.clipboard.writeText(shareUrl);
							toast.success(t('common.copied'));
						} catch {
							// ignore
						}
					}}
					class="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
					data-testid="room-copy-invite-url-btn"
				>
					{t('online.hud.copyLink')}
				</button>
				{#if typeof navigator !== 'undefined' && typeof navigator.share === 'function'}
					<button
						type="button"
						onclick={() => {
							void navigator
								.share({
									title: t('online.hud.shareTitle', { code: roomCode }),
									url: shareUrl
								})
								.catch(() => {});
						}}
						class="min-h-[42px] px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs cursor-pointer"
					>
						{t('online.hud.systemShare')}
					</button>
				{/if}
			</div>
		</div>
	</div>
{/if}
