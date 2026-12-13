<script lang="ts">
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import Avatar from '$lib/components/ui/Avatar.svelte';
	import type { Member } from '$lib/net/roomTypes';
	import { t } from '$lib/i18n';
	import OnlineRoomChatBox, { type OnlineChatMessage } from './OnlineRoomChatBox.svelte';

	interface Props {
		roomCode: string;
		isPlaying: boolean;
		members: Member[];
		resolvedAvatars: Map<string, string | undefined>;
		peerOnlineCount: number;
		chatOpen?: boolean;
		chatInput?: string;
		unreadChatCount: number;
		roomError: string | null;
		floatingEmote: { senderName: string; emote: string } | null;
		isLocalSpectator: boolean;
		localUid: string | null;
		visibleMessages: OnlineChatMessage[];
		onLeaveRoom: () => Promise<void> | void;
		onInspectMember: (uid: string) => void;
		onOpenDm: (peer: { uid: string; name: string; avatar?: string }) => void;
		onSendEmote: (emote: string) => Promise<void> | void;
		onSendChat: (e: SubmitEvent) => Promise<void> | void;
	}

	let {
		roomCode,
		isPlaying,
		members,
		resolvedAvatars,
		peerOnlineCount,
		chatOpen = $bindable(false),
		chatInput = $bindable(''),
		unreadChatCount,
		roomError,
		floatingEmote,
		isLocalSpectator,
		localUid,
		visibleMessages,
		onLeaveRoom,
		onInspectMember,
		onOpenDm,
		onSendEmote,
		onSendChat
	}: Props = $props();
</script>

<div
	class="fixed top-0 right-2.5 sm:right-3 z-30 flex flex-col items-end gap-2 pointer-events-none"
>
	<div
		class="pointer-events-auto flex items-center gap-2 px-2.5 py-1.5 rounded-b-xl rounded-t-none bg-[#131722]/95 backdrop-blur-md border-b-2 border-x-2 border-t-0 border-[#544738] shadow-2xl text-xs text-slate-200"
		data-testid="online-room-hud-pill"
	>
		{#if isPlaying && members.length > 0}
			<div
				class="hidden sm:flex items-center -space-x-1 mr-0.5"
				data-testid="battle-member-avatars"
			>
				{#each members.filter((m) => m.role === 'player').slice(0, 6) as m (m.uid)}
					<span title="{m.name} ({m.team ?? 'west'})" class="rounded-md ring-1 ring-slate-900">
						<Avatar avatar={resolvedAvatars.get(m.uid) ?? m.avatar} size={20} showDefault />
					</span>
				{/each}
			</div>
		{/if}
		<span class="font-mono font-bold text-amber-300">{roomCode}</span>
		{#if peerOnlineCount > 0}
			<UiIcon name="wifi" class="w-3.5 h-3.5 text-emerald-400" />
		{:else}
			<UiIcon name="wifiOff" class="w-3.5 h-3.5 text-slate-400" />
		{/if}
		<span class="whitespace-nowrap">
			{isPlaying
				? t('online.hud.inBattle', { count: members.length })
				: t('online.hud.lobbyStatus')}
		</span>
		<button
			type="button"
			onclick={() => (chatOpen = !chatOpen)}
			class="relative w-9 h-9 [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:min-w-[44px] rounded-lg bg-[#181d28] hover:bg-[#242c3d] border border-[#3b3226] hover:border-amber-500/70 text-sky-300 cursor-pointer flex items-center justify-center transition-colors"
			aria-label={t('online.hud.roomChatLabel')}
		>
			<UiIcon name="messageSquare" class="w-4 h-4" />
			{#if unreadChatCount > 0}
				<span
					class="absolute top-1 right-1 px-1 rounded-full bg-amber-500 text-slate-950 text-[9px] font-black leading-tight"
				>
					{unreadChatCount}
				</span>
			{/if}
		</button>
		<button
			type="button"
			onclick={onLeaveRoom}
			class="w-9 h-9 [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:min-w-[44px] rounded-lg bg-[#181d28] hover:bg-rose-900/60 border border-[#3b3226] hover:border-rose-500/60 text-slate-400 hover:text-rose-200 cursor-pointer flex items-center justify-center transition-colors"
			aria-label={t('online.hud.leaveRoom')}
		>
			<UiIcon name="logOut" class="w-4 h-4" />
		</button>
	</div>

	{#if roomError}
		<div
			role="alert"
			class="pointer-events-auto px-3 py-2 rounded-lg bg-rose-950/95 border border-rose-500/60 text-xs text-rose-200"
		>
			{roomError}
		</div>
	{/if}

	{#if floatingEmote}
		<div
			class="pointer-events-auto px-3 py-1.5 rounded-xl bg-slate-900/95 border border-amber-400/60 shadow-xl text-xs flex items-center gap-2 animate-bounce"
			data-testid="floating-emote-bubble"
		>
			<span class="font-bold text-amber-300">{floatingEmote.senderName}:</span>
			<span class="text-base leading-none">{floatingEmote.emote}</span>
		</div>
	{/if}

	{#if chatOpen}
		<div
			class="pointer-events-auto w-72 rounded-xl bg-slate-900/95 border border-slate-700 shadow-2xl p-3 flex flex-col gap-2"
		>
			<OnlineRoomChatBox
				maxH="max-h-40"
				inputCls="bg-slate-800 border-slate-600"
				{isPlaying}
				{isLocalSpectator}
				{localUid}
				{visibleMessages}
				bind:chatInput
				{onInspectMember}
				{onOpenDm}
				{onSendEmote}
				{onSendChat}
			/>
		</div>
	{/if}
</div>
