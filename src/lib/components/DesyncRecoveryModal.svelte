<script lang="ts">
	import { t } from '$lib/i18n';
	import type { OnlineDesyncRecoveryStatus } from '$lib/net/onlineBattleSession';
	import { focusTrap } from '$lib/utils/focusTrap';

	let {
		status,
		failed,
		tick,
		copied,
		onRetry,
		onCopy,
		onLeave
	}: {
		status: OnlineDesyncRecoveryStatus | null;
		failed: boolean;
		tick: number;
		copied: boolean;
		onRetry: () => void;
		onCopy: () => void;
		onLeave: () => void;
	} = $props();

	function recoveryDialog(node: HTMLElement) {
		const previousFocus = document.activeElement;
		const trap = focusTrap(node);
		(node.querySelector<HTMLElement>('button:not([disabled])') ?? node).focus();
		return {
			destroy() {
				trap.destroy();
				if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
					previousFocus.focus();
			}
		};
	}
</script>

<div
	class="lg-hud-backdrop fixed inset-0 z-40 flex items-center justify-center p-4"
	data-testid="desync-recovery-modal"
	role="dialog"
	aria-modal="true"
	aria-labelledby="desync-recovery-title"
	aria-describedby="desync-recovery-description"
	tabindex="-1"
	use:recoveryDialog
	onkeydown={(event) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			onLeave();
		}
	}}
>
	<div
		class="lg-hud-modal w-full max-w-md rounded-2xl border border-rose-500/60 p-5 text-slate-100 flex flex-col gap-3"
	>
		<div class="flex items-center gap-2.5">
			<span
				class="inline-block w-3 h-3 rounded-full {failed
					? 'bg-rose-500'
					: 'bg-amber-400 animate-ping'}"
			></span>
			<h2 id="desync-recovery-title" class="text-base font-bold text-amber-200">
				{failed
					? t('arena.desyncFailed')
					: status?.phase === 'countdown'
						? t('arena.desyncResumeCountdown', { seconds: status.countdown ?? 3 })
						: t('arena.syncingGame')}
			</h2>
		</div>
		<p id="desync-recovery-description" class="text-xs text-slate-300 leading-relaxed">
			{failed ? t('arena.desyncFailedDesc', { tick }) : t('arena.desyncSyncDesc', { tick })}
		</p>
		{#if status}
			{#if status.offlinePlayers.length > 0}
				<p class="text-xs text-rose-200" role="status">
					{t('arena.desyncOfflinePlayers', {
						players: status.offlinePlayers.map((player) => player.name).join(', ')
					})}
				</p>
			{/if}
			<div class="space-y-2 rounded-xl border border-slate-700/70 bg-slate-950/55 p-3">
				<div class="flex items-center justify-between text-[11px] font-bold text-slate-300">
					<span>{t('arena.desyncProgress')}</span>
					<span>{Math.round(status.progress * 100)}%</span>
				</div>
				<div
					class="h-2 overflow-hidden rounded-full bg-slate-800"
					role="progressbar"
					aria-label={t('arena.desyncProgress')}
					aria-valuemin="0"
					aria-valuemax="100"
					aria-valuenow={Math.round(status.progress * 100)}
				>
					<div
						class="h-full rounded-full bg-amber-400 transition-[width] duration-200"
						style="width: {Math.round(status.progress * 100)}%"
					></div>
				</div>
				<div class="flex items-center justify-between text-[11px] text-slate-400">
					<span>
						{t('arena.desyncReadyPlayers', {
							ready: status.readyPlayers,
							total: status.totalPlayers
						})}
					</span>
					<span class="font-mono">tick {status.tick}</span>
				</div>
			</div>
			{#if status.offendingPlayers.length > 0}
				<div class="rounded-xl border border-rose-500/35 bg-rose-950/35 p-3">
					<p class="text-[11px] font-bold text-rose-200">{t('arena.desyncOffenders')}</p>
					<ul class="mt-1.5 space-y-1 text-xs text-rose-100/90">
						{#each status.offendingPlayers as offender (offender.uid)}
							<li>{offender.name}{offender.slot ? ` · slot ${offender.slot}` : ''}</li>
						{/each}
					</ul>
					<p class="mt-1.5 text-[10px] leading-relaxed text-rose-100/55">
						{t('arena.desyncOffendersDesc')}
					</p>
				</div>
			{/if}
		{/if}
		{#if failed && status?.retryAfterMs}
			<p id="desync-retry-cooldown" class="text-[11px] font-medium text-amber-200/80 text-right">
				{t('arena.desyncRetryCooldown', {
					seconds: Math.ceil(status.retryAfterMs / 1000)
				})}
			</p>
		{/if}
		<div class="flex flex-wrap items-center justify-end gap-2 pt-1">
			<button
				type="button"
				onclick={onRetry}
				disabled={!failed ||
					(status?.offlinePlayers.length ?? 0) > 0 ||
					(status?.retryAfterMs ?? 0) > 0}
				aria-describedby={failed && status?.retryAfterMs ? 'desync-retry-cooldown' : undefined}
				class="px-3 py-1.5 rounded-lg border border-amber-500/60 bg-amber-500/15 hover:bg-amber-500/30 text-amber-200 text-xs font-bold cursor-pointer transition"
			>
				{t('arena.retrySync')}
			</button>
			<button
				type="button"
				onclick={onCopy}
				class="px-3 py-1.5 rounded-lg border border-slate-600 bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer transition"
			>
				{copied ? t('arena.copiedTick') : t('arena.copyLog')}
			</button>
			<button
				type="button"
				onclick={onLeave}
				class="px-3 py-1.5 rounded-lg border border-rose-500/60 bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-xs font-bold cursor-pointer transition"
			>
				{t('arena.leaveDesyncedGame')}
			</button>
		</div>
	</div>
</div>
