<script lang="ts">
	import { onDestroy } from 'svelte';
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import {
		BETA_TABS,
		LEVELS,
		byLevel,
		tidOf,
		type BetaTab,
		type Coverage
	} from '$lib/beta/checklist';
	import { betaProgress, VERSION } from '$lib/beta/progress.svelte';
	import { buildBetaReport } from '$lib/beta/report';
	import BetaCheckItem from '$lib/components/beta/BetaCheckItem.svelte';
	import { settings } from '$lib/services/settings.svelte';

	let tab = $state<BetaTab>(BETA_TABS[0]);
	let chosenLang = $state<'uk' | 'en' | null>(null);
	let copied = $state(false);
	let fallback = $state('');

	const lang = $derived<'uk' | 'en'>(chosenLang ?? (settings.locale === 'en' ? 'en' : 'uk'));
	const say = (uk: string, en: string) => (lang === 'uk' ? uk : en);

	function selectTab(next: BetaTab) {
		tab = next;
		if (browser) {
			const url = new URL(window.location.href);
			url.searchParams.set('tab', next.id);
			window.history.replaceState(window.history.state, '', url.href);
		}
	}

	$effect(() => {
		if (!browser) return;
		betaProgress.load();
		const param = new URL(window.location.href).searchParams.get('tab');
		if (param) {
			const found = BETA_TABS.find((t) => t.id === param);
			if (found) tab = found;
		}
	});

	onDestroy(() => betaProgress.disarmClear());

	const routeTid = (route: string) =>
		tidOf(route.replace(/^\/|\/$/g, '').replace(/\//g, '_') || 'root');

	const offsetOf = (level: Coverage) =>
		LEVELS.slice(0, LEVELS.indexOf(level)).reduce(
			(sum, prev) => sum + byLevel(tab, prev).length,
			0
		);

	const levelTitle = (level: Coverage) =>
		({
			manual: say('Тільки людина', 'Human only'),
			testable: say('Можна покрити тестом', 'Could be tested'),
			covered: say('Покрито тестом', 'Covered by a test')
		})[level];

	const levelHint = (level: Coverage) =>
		({
			manual: say(
				'Машина цього не побачить. Починайте перевірку саме звідси.',
				'Machines cannot verify these checks. Start your run here.'
			),
			testable: say(
				'Автотесту поки немає — це черга сценаріїв, які варто покрити кодом.',
				'No automated test yet — this is the backlog worth automating.'
			),
			covered: say(
				'Уже перевіряється автотестом; якщо тут щось зламалося, помилка у самому тесті.',
				'Already guarded by tests; if something breaks here, the test itself is at fault.'
			)
		})[level];

	async function copyReport() {
		const text = buildBetaReport(betaProgress.marks, {
			version: VERSION,
			lang,
			theme: settings.theme,
			userAgent: navigator.userAgent,
			nowIso: new Date().toISOString()
		});
		try {
			await navigator.clipboard.writeText(text);
			copied = true;
			fallback = '';
		} catch {
			copied = false;
			fallback = text;
		}
	}
</script>

<svelte:head>
	<title>{say('Чеклист бета-тестування', 'Beta Test Checklist')} — Islands of Nonsense</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<div class="beta-wrap">
	<main class="beta" data-testid="beta-page-container">
		<header class="beta__head">
			<div class="beta__top-row">
				<a class="beta__link" href={resolve('/')} data-testid="beta-home-link">
					← {say('До гри', 'Back to Game')}
				</a>
				<button
					type="button"
					class="beta__lang"
					onclick={() => (chosenLang = lang === 'uk' ? 'en' : 'uk')}
					data-testid="beta-lang-btn"
				>
					{lang === 'uk' ? 'English' : 'Українська'}
				</button>
			</div>

			<h1>{say('Чеклист бета-тестування', 'Beta Test Checklist')}</h1>
			<p class="beta__intro">
				{say(
					'Позначки зберігаються лише у вашому браузері та прив’язані до номера збірки. Після перевірки натисніть «Скопіювати звіт» унизу.',
					'Marks stay locally in your browser and are stamped with the build version. Copy the report at the bottom once done.'
				)}
			</p>

			<p class="beta__meta">
				<span data-testid="beta-progress-value">
					{say('Зроблено', 'Done')}: <strong>{betaProgress.done}/{betaProgress.total}</strong>
				</span>
				<span class="beta__pill" data-testid="beta-version-text">v{VERSION}</span>
				{#if betaProgress.staleCount > 0}
					<span class="beta__pill" data-testid="beta-stale-total">
						{say('з інших збірок', 'from older builds')}: {betaProgress.staleCount}
					</span>
				{/if}
			</p>
		</header>

		<nav class="beta__tabs" aria-label={say('Розділи чеклиста', 'Checklist sections')}>
			{#each BETA_TABS as item (item.id)}
				{@const on = item.id === tab.id}
				<button
					type="button"
					class="beta__tab"
					class:beta__tab--on={on}
					aria-pressed={on}
					onclick={() => selectTab(item)}
					data-testid="beta-tab-{item.id}-btn"
				>
					<span>{item.title[lang]}</span>
					<span class="beta__count" data-testid="beta-tab-{item.id}-progress-text">
						{betaProgress.doneIn(item)}/{item.checks.length}
					</span>
				</button>
			{/each}
		</nav>

		<p class="beta__screens" data-sveltekit-preload-data="off">
			<span>{say('Де перевіряти:', 'Where to look:')}</span>
			{#each tab.routes as route (route)}
				<a
					class="beta__screen"
					href={resolve(route as Path)}
					data-testid="beta-screen-{routeTid(route)}-link"
				>
					{route}
				</a>
			{/each}
		</p>

		{#if tab.checks.length === 0}
			<p class="beta__empty" data-testid="beta-empty-text">
				{say('Тут поки нічого немає.', 'Nothing here yet.')}
			</p>
		{/if}

		{#each LEVELS as level (level)}
			{@const checks = byLevel(tab, level)}
			{#if checks.length > 0}
				<section class="beta__level" data-testid="beta-level-{level}-section">
					<h2>
						{levelTitle(level)}
						<span class="beta__level-count">{checks.length}</span>
					</h2>
					<p class="beta__level-hint">{levelHint(level)}</p>
					<ul class="beta__list">
						{#each checks as check, i (check.id)}
							<BetaCheckItem {check} {lang} number={offsetOf(level) + i + 1} />
						{/each}
					</ul>
				</section>
			{/if}
		{/each}

		<section class="beta__footer">
			<div class="beta__actions">
				<button
					type="button"
					class="beta__btn beta__btn--primary"
					onclick={copyReport}
					data-testid="beta-report-btn"
				>
					{say('Скопіювати звіт', 'Copy the report')}
				</button>
				<button
					type="button"
					class="beta__btn"
					class:beta__btn--armed={betaProgress.clearArmed}
					onclick={() => {
						if (betaProgress.requestClear()) {
							copied = false;
							fallback = '';
						}
					}}
					data-testid="beta-clear-btn"
				>
					{betaProgress.clearArmed
						? say('Точно стерти? Натисніть ще раз', 'Erase everything? Click again')
						: say('Стерти позначки', 'Clear marks')}
				</button>
			</div>

			{#if copied}
				<p class="beta__hint" role="status" data-testid="beta-report-hint">
					{say('Звіт скопійовано в буфер обміну.', 'Report copied to clipboard.')}
				</p>
			{/if}

			{#if fallback}
				<p class="beta__hint" role="alert" data-testid="beta-report-failed-hint">
					{say(
						'Буфер обміну недоступний — скопіюйте текст нижче вручну.',
						'Clipboard unavailable — copy the report manually below.'
					)}
				</p>
				<textarea
					class="beta__report"
					readonly
					rows="12"
					aria-label={say('Текст звіту', 'Report text')}
					data-testid="beta-report-input">{fallback}</textarea
				>
			{/if}
		</section>
	</main>
</div>

<style>
	.beta-wrap {
		min-height: 100dvh;
		background: var(--color-bg-menu);
		color: var(--color-text);
	}

	.beta {
		max-width: 60rem;
		margin: 0 auto;
		padding: 1.25rem 1rem 4rem;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	.beta__head {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 1rem 1.2rem;
		border: 1px solid var(--color-border-card);
		border-radius: var(--radius-md);
		background: var(--color-bg-card);
	}

	.beta__top-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.beta__link,
	.beta__lang,
	.beta__screen,
	.beta__tab,
	.beta__btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		min-width: 44px;
		padding: 0 0.85rem;
		border: 2px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		text-decoration: none;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}

	.beta__link:hover,
	.beta__lang:hover,
	.beta__screen:hover,
	.beta__tab:hover,
	.beta__btn:hover {
		background: var(--color-surface-hover);
	}

	h1 {
		margin: 0;
		color: var(--color-heading);
		font-size: clamp(1.35rem, 1.1rem + 1vw, 2rem);
	}

	.beta__intro,
	.beta__level-hint {
		margin: 0;
		color: var(--color-text-muted);
		line-height: 1.5;
	}

	.beta__meta,
	.beta__screens,
	.beta__tabs,
	.beta__actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin: 0;
	}

	.beta__pill,
	.beta__level-count {
		padding: 0.1rem 0.5rem;
		border: 1px solid var(--color-pill-border);
		border-radius: 6px;
		background: var(--color-pill-bg);
		font-size: 0.8rem;
		font-variant-numeric: tabular-nums;
	}

	.beta__tab {
		border-radius: 999px;
		gap: 0.45rem;
	}

	.beta__tab--on {
		border-color: var(--color-accent);
		outline: 2px solid var(--color-accent);
		outline-offset: -2px;
		font-weight: 700;
	}

	.beta__count {
		font-size: 0.8rem;
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.beta__screen {
		font-family: ui-monospace, Consolas, monospace;
		font-size: 0.85rem;
	}

	.beta__level {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.beta__level h2 {
		margin: 0;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 1.1rem;
		color: var(--color-heading);
	}

	.beta__list {
		margin: 0.25rem 0 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.beta__btn--primary {
		border-color: var(--color-accent);
	}

	.beta__btn--armed {
		border-color: var(--color-danger);
		outline: 2px solid var(--color-danger);
		outline-offset: -2px;
		font-weight: 700;
	}

	.beta__empty,
	.beta__hint {
		margin: 0;
		color: var(--color-text-muted);
	}

	.beta__report {
		width: 100%;
		padding: 0.75rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg-card);
		color: var(--color-text);
		font-family: ui-monospace, Consolas, monospace;
		font-size: 0.82rem;
	}
</style>
