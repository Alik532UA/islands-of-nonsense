<script lang="ts">
	import { t } from '$lib/i18n';
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';

	onMount(() => {
		goto(resolve('/play'), { replaceState: true });
	});
</script>

<svelte:head>
	<title>Castle Fight Web — {t('menu.singleplayer')}</title>
</svelte:head>

<div
	class="menu-page fill min-h-[calc(100dvh-56px)] flex items-center justify-center text-slate-400 text-xs"
>
	<span>{t('play.redirecting')}</span>
</div>
