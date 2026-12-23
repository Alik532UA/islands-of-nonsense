<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import { settings } from '$lib/services/settings.svelte';
	import { t } from '$lib/i18n';
	import HeaderControls from './HeaderControls.svelte';

	let isHome = $derived(
		page.url.pathname === resolve('/') ||
			page.url.pathname === resolve('/') + '/' ||
			page.url.pathname.endsWith('/islands-of-nonsense/') ||
			page.url.pathname.endsWith('/islands-of-nonsense')
	);
	let isHiddenRoute = $derived(
		page.url.pathname.includes('/play/battle') ||
			page.url.pathname.includes('/play/legion') ||
			page.url.pathname.includes('/assets-showcase')
	);

	function handleBack(e: MouseEvent) {
		if (settings.headerBack) {
			e.preventDefault();
			settings.headerBack();
		}
	}
</script>

{#if !isHiddenRoute}
	<header class="game-header relative" data-testid="game-header">
		<div class="flex items-center gap-2">
			{#if !isHome}
				<a
					href={resolve('/')}
					class="header-btn"
					title={t('menu.back')}
					aria-label={t('menu.back')}
					data-testid="header-back-link"
					onclick={handleBack}
				>
					<UiIcon name="arrowLeft" class="w-4 h-4" />
				</a>
			{/if}

			<a
				href={resolve('/')}
				class="header-btn group"
				title={t('menu.mainMenu')}
				aria-label={t('menu.mainMenu')}
				data-testid="header-home-link"
			>
				<UiIcon
					name="castle"
					class="lucide-icon lucide lucide-castle w-6 h-6 text-amber-400 group-hover:scale-110 transition-transform"
				/>
			</a>
		</div>

		<!-- Non-clickable page title: its own grid column, so it can never cover the buttons -->
		<div class="game-header__title pointer-events-none select-none text-center">
			<span
				class="block font-black text-amber-300 text-sm md:text-base tracking-wider uppercase truncate"
				data-testid="game-header-title"
			>
				{settings.headerTitle || t('menu.title')}
			</span>
		</div>

		<HeaderControls />
	</header>
{/if}
