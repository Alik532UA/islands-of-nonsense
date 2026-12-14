<script lang="ts">
	import { tidOf, type BetaCheck, type Vote } from '$lib/beta/types';
	import { betaProgress } from '$lib/beta/progress.svelte';

	interface Props {
		check: BetaCheck;
		number: number;
		lang: 'uk' | 'en';
	}

	let { check, number, lang }: Props = $props();

	const tid = $derived(tidOf(check.id));
	const mark = $derived(betaProgress.fresh(check.id));
	const isStale = $derived(betaProgress.stale(check.id));

	const voteLabel = (vote: Vote) =>
		({
			ok: lang === 'uk' ? 'Працює' : 'Works',
			fail: lang === 'uk' ? 'Не працює' : 'Broken',
			unclear: lang === 'uk' ? 'Не зрозуміло' : 'Unclear',
			skip: lang === 'uk' ? 'Пропустити' : 'Skip'
		})[vote];
</script>

<li
	class="beta-card beta-card--{mark?.vote ?? 'none'}"
	class:beta-card--marked={mark !== null}
	data-testid="beta-check-{tid}-item"
>
	<p class="beta-card__text" data-testid="beta-check-{tid}-text">
		<span class="beta-card__no">{number}.</span>
		<span class="beta-card__cat" data-testid="beta-check-{tid}-category-text">
			{check.category[lang]}
		</span>
		{#if check.negative}
			<span class="beta-card__flag">{lang === 'uk' ? 'межа' : 'boundary'}</span>
		{/if}
		{check.text[lang]}
	</p>

	{#if check.steps?.[lang]?.length}
		<ol class="beta-card__steps" data-testid="beta-check-{tid}-steps">
			{#each check.steps[lang] as step (step)}
				<li>{step}</li>
			{/each}
		</ol>
	{/if}

	{#if check.test}
		<p class="beta-card__test">{check.test}</p>
	{/if}

	{#if isStale}
		<p class="beta-card__stale" data-testid="beta-check-{tid}-stale-hint">
			{lang === 'uk' ? 'Позначено на іншій версії' : 'Marked on another version'}
			({betaProgress.marks[check.id].version})
		</p>
	{/if}

	<div class="beta-card__votes">
		{#each ['ok', 'fail', 'unclear', 'skip'] as const as vote (vote)}
			<button
				type="button"
				class="beta-vote beta-vote--{vote}"
				class:beta-vote--on={mark?.vote === vote}
				aria-pressed={mark?.vote === vote}
				onclick={() => betaProgress.vote(check.id, vote)}
				data-testid="beta-vote-{tid}-{vote}-btn"
			>
				{voteLabel(vote)}
			</button>
		{/each}
	</div>
</li>

<style>
	.beta-card {
		color-scheme: light dark;
		--vote-ok: light-dark(#047857, #34d399);
		--vote-fail: light-dark(#b91c1c, #f87171);
		--vote-unclear: light-dark(#b45309, #fbbf24);
		--vote-skip: light-dark(#0369a1, #38bdf8);
		list-style: none;
		padding: 0.9rem 1rem;
		border: 2px solid var(--color-border-card);
		border-left-width: 6px;
		border-radius: var(--radius-md);
		background: var(--color-bg-card);
		color: var(--color-text);
		transition: border-color 0.15s ease;
	}

	.beta-card--ok {
		border-color: var(--vote-ok);
	}
	.beta-card--fail {
		border-color: var(--vote-fail);
	}
	.beta-card--unclear {
		border-color: var(--vote-unclear);
	}
	.beta-card--skip {
		border-color: var(--vote-skip);
	}

	.beta-card__text {
		margin: 0;
		line-height: 1.55;
	}

	.beta-card__no {
		font-weight: 700;
		color: var(--color-heading);
		margin-inline-end: 0.35rem;
		font-variant-numeric: tabular-nums;
	}

	.beta-card__cat {
		display: inline-block;
		padding: 0.1rem 0.45rem;
		margin-inline-end: 0.4rem;
		border-radius: 6px;
		border: 1px solid var(--color-pill-border);
		background: var(--color-pill-bg);
		font-size: 0.72rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.beta-card__flag {
		display: inline-block;
		padding: 0.05rem 0.4rem;
		margin-inline-end: 0.4rem;
		border-radius: 6px;
		border: 1px solid currentColor;
		font-size: 0.72rem;
		opacity: 0.8;
	}

	.beta-card__steps {
		margin: 0.5rem 0 0;
		padding-inline-start: 1.35rem;
		color: var(--color-text-muted);
		font-size: 0.9rem;
		line-height: 1.45;
	}

	.beta-card__steps li + li {
		margin-top: 0.2rem;
	}

	.beta-card__test,
	.beta-card__stale {
		margin: 0.4rem 0 0;
		font-size: 0.8rem;
		color: var(--color-text-muted);
	}

	.beta-card__test {
		font-family: ui-monospace, Consolas, monospace;
		word-break: break-all;
	}

	.beta-card__votes {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}

	.beta-vote {
		--v: var(--color-text-muted);
		min-height: 44px;
		min-width: 44px;
		padding: 0 0.85rem;
		border: 2px solid color-mix(in srgb, var(--v) 35%, var(--color-border));
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--v) 8%, var(--color-surface));
		color: var(--color-text);
		font: inherit;
		font-size: 0.88rem;
		font-weight: 600;
		cursor: pointer;
	}

	.beta-vote--ok {
		--v: var(--vote-ok);
	}
	.beta-vote--fail {
		--v: var(--vote-fail);
	}
	.beta-vote--unclear {
		--v: var(--vote-unclear);
	}
	.beta-vote--skip {
		--v: var(--vote-skip);
	}

	.beta-vote--on {
		outline: 2px solid var(--v);
		outline-offset: -2px;
		border-color: var(--v);
		background: color-mix(in srgb, var(--v) 22%, var(--color-surface));
		font-weight: 700;
	}
</style>
