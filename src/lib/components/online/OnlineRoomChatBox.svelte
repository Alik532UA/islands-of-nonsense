<script lang="ts">
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import { QUICK_EMOTES, type ChatKind } from '$lib/net/chat';
	import { chatModeration } from '$lib/services/chatModeration.svelte';
	import { t } from '$lib/i18n';

	export interface OnlineChatMessage {
		id: string;
		senderUid: string;
		senderName: string;
		senderAvatar?: string;
		kind?: ChatKind;
		channel?: 'all' | 'spectator';
		emote?: string;
		text: string;
		at: number;
	}

	interface Props {
		maxH: string;
		inputCls: string;
		isPlaying: boolean;
		isLocalSpectator: boolean;
		localUid: string | null;
		visibleMessages: OnlineChatMessage[];
		chatInput?: string;
		onInspectMember: (uid: string) => void;
		onOpenDm: (peer: { uid: string; name: string; avatar?: string }) => void;
		onSendEmote: (emote: string) => Promise<void> | void;
		onSendChat: (e: SubmitEvent) => Promise<void> | void;
	}

	let {
		maxH,
		inputCls,
		isPlaying,
		isLocalSpectator,
		localUid,
		visibleMessages,
		chatInput = $bindable(''),
		onInspectMember,
		onOpenDm,
		onSendEmote,
		onSendChat
	}: Props = $props();
</script>

{#if isPlaying && isLocalSpectator}
	<div
		class="px-2 py-1 rounded bg-sky-950/60 border border-sky-500/35 text-[10px] text-sky-200 font-semibold"
		data-testid="spectator-chat-notice"
	>
		{t('online.spectator.chatOnlyNotice')}
	</div>
{/if}
<div class="{maxH} overflow-y-auto space-y-1 text-xs">
	{#if visibleMessages.length === 0}
		<div class="text-slate-500 italic">{t('online.hud.noMessages')}</div>
	{:else}
		{#each visibleMessages as msg (msg.id)}
			{#if msg.kind === 'system'}
				<div class="text-[11px] italic text-sky-300/90">
					{t('chat.systemJoined', { name: msg.senderName })}
				</div>
			{:else}
				{@const canAct = Boolean(localUid && msg.senderUid !== localUid)}
				<div class="flex items-start justify-between gap-1 break-words group">
					<div class="min-w-0">
						{#if canAct}
							<button
								type="button"
								onclick={() => onInspectMember(msg.senderUid)}
								class="font-bold text-amber-300 hover:underline cursor-pointer text-left"
							>
								{msg.senderName}:
							</button>
						{:else}
							<span class="font-bold text-amber-300">{msg.senderName}:</span>
						{/if}
						{#if msg.kind === 'emote'}
							<span class="text-sm ml-1">{msg.emote ?? msg.text}</span>
						{:else}
							<span class="text-slate-200">{chatModeration.sanitizeText(msg.text)}</span>
						{/if}
					</div>
					{#if canAct}
						<div
							class="opacity-90 sm:opacity-0 sm:group-hover:opacity-100 flex items-center gap-0.5 shrink-0"
						>
							<button
								type="button"
								onclick={() =>
									onOpenDm({
										uid: msg.senderUid,
										name: msg.senderName,
										avatar: msg.senderAvatar
									})}
								class="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-sky-300 cursor-pointer"
								title={t('chat.openDm')}
								aria-label={t('chat.openDm')}
							>
								<UiIcon name="messageSquare" class="w-3 h-3" />
							</button>
							<button
								type="button"
								onclick={() => chatModeration.toggleMute(msg.senderUid)}
								class="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-rose-300 cursor-pointer"
								title={t('chat.muteUser')}
								aria-label={t('chat.muteUser')}
							>
								<UiIcon name="volumeX" class="w-3 h-3" />
							</button>
						</div>
					{/if}
				</div>
			{/if}
		{/each}
	{/if}
</div>
{#if chatModeration.mutedUids.length > 0}
	<div
		class="flex items-center justify-between px-2 py-1 rounded bg-slate-950/70 text-[10px] text-slate-400"
	>
		<span>{t('chat.mutedCount', { count: chatModeration.mutedUids.length })}</span>
		<button
			type="button"
			onclick={() => {
				for (const id of [...chatModeration.mutedUids]) chatModeration.toggleMute(id);
			}}
			class="text-sky-300 hover:underline flex items-center gap-1 cursor-pointer"
		>
			<UiIcon name="volume2" class="w-3 h-3" />
			<span>{t('chat.unmuteAll')}</span>
		</button>
	</div>
{/if}
<div class="flex flex-wrap gap-1">
	{#each QUICK_EMOTES as em (em)}
		<button
			type="button"
			onclick={() => void onSendEmote(em)}
			class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] cursor-pointer"
		>
			{em}
		</button>
	{/each}
</div>
<form onsubmit={onSendChat} class="flex gap-1.5">
	<input
		type="text"
		bind:value={chatInput}
		maxlength="200"
		placeholder={t('online.hud.chatPlaceholder')}
		class="flex-1 px-2.5 py-1.5 rounded-lg border text-xs text-white focus:outline-none focus:border-sky-500 {inputCls}"
	/>
	<button
		type="submit"
		class="min-h-[34px] px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold cursor-pointer flex items-center justify-center"
		aria-label={t('online.hud.sendChat')}
	>
		<UiIcon name="send" class="w-3.5 h-3.5" />
	</button>
</form>
