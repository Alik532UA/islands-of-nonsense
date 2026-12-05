<script lang="ts">
	import DesyncRecoveryModal from '$lib/components/DesyncRecoveryModal.svelte';
	import type { OnlineDesyncRecoveryStatus } from '$lib/net/onlineBattleSession';

	let visible = $state(false);
	let failed = $state(false);
	let action = $state('');
	let status = $state<OnlineDesyncRecoveryStatus>({
		phase: 'replaying',
		tick: 120,
		progress: 0.5,
		readyPlayers: 1,
		totalPlayers: 2,
		countdown: null,
		offendingUids: [],
		offendingPlayers: [],
		offlineUids: [],
		offlinePlayers: [],
		retryAfterMs: 0
	});

	function showOfflineFailure() {
		failed = true;
		status = {
			...status,
			phase: 'failed',
			offlineUids: ['peer'],
			offlinePlayers: [{ uid: 'peer', name: 'Peer', slot: 2 }],
			retryAfterMs: 3000
		};
	}
</script>

<button onclick={() => (visible = true)}>Open</button>
<button onclick={showOfflineFailure}>Fail offline</button>
<button
	onclick={() => {
		status = { ...status, offlineUids: [], offlinePlayers: [], retryAfterMs: 0 };
	}}
>
	Reconnect
</button>
<output>{action}</output>
{#if visible}
	<DesyncRecoveryModal
		{status}
		{failed}
		tick={120}
		copied={false}
		onRetry={() => (action = 'retry')}
		onCopy={() => (action = 'copy')}
		onLeave={() => {
			action = 'leave';
			visible = false;
		}}
	/>
{/if}
