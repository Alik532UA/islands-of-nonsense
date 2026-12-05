<script lang="ts">
	import { dev } from '$app/env';
	import { page } from '$app/state';
	import unitsJson from '$lib/data/units.json';
	import type { UnitDefinition } from '$lib/engine/types';
	import UnitSilhouette, {
		resolveUnitSilhouetteKind
	} from '$lib/components/ui/UnitSilhouette.svelte';

	const COLORS = ['#f97316', '#38bdf8', '#a3e635', '#f43f5e', '#a855f7', '#facc15'];
	const units = unitsJson as UnitDefinition[];
	const rawSeed = Number(page.url.searchParams.get('seed') ?? 20261205);
	const rawCount = Number(page.url.searchParams.get('count') ?? 15);
	const requestedId = page.url.searchParams.get('id');
	const rawOffset = Number(page.url.searchParams.get('offset') ?? -1);
	const seed = Number.isFinite(rawSeed) ? Math.abs(Math.trunc(rawSeed)) : 20261205;
	const count = Number.isFinite(rawCount) ? Math.max(1, Math.min(30, Math.trunc(rawCount))) : 15;

	function mulberry32(value: number): () => number {
		return () => {
			value |= 0;
			value = (value + 0x6d2b79f5) | 0;
			let result = Math.imul(value ^ (value >>> 15), 1 | value);
			result = (result + Math.imul(result ^ (result >>> 7), 61 | result)) ^ result;
			return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
		};
	}

	function selectUnits(allUnits: UnitDefinition[], sampleSize: number, randomSeed: number) {
		const shuffled = [...allUnits];
		const random = mulberry32(randomSeed);
		for (let index = shuffled.length - 1; index > 0; index -= 1) {
			const target = Math.floor(random() * (index + 1));
			[shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
		}
		return shuffled.slice(0, Math.min(sampleSize, shuffled.length));
	}

	const reviewUnits = requestedId
		? units.filter((unit) => unit.id === requestedId)
		: Number.isFinite(rawOffset) && rawOffset >= 0
			? units.slice(rawOffset, rawOffset + count)
			: selectUnits(units, count, seed);
</script>

<svelte:head>
	<title>Unit Silhouette Visual Review — Islands of Nonsense</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

{#if dev}
	<main
		class="min-h-screen bg-[#06150f] p-6 text-white"
		data-testid="silhouette-review-ready"
		data-seed={seed}
	>
		<header class="mx-auto mb-5 flex max-w-[1500px] items-end justify-between gap-6">
			<div>
				<p class="text-xs font-bold uppercase tracking-[0.24em] text-emerald-300">
					Independent visual QA
				</p>
				<h1 class="mt-1 text-2xl font-black text-white">Unit silhouette review sheet</h1>
			</div>
			<div class="text-right text-xs text-emerald-100/70">
				<div>{reviewUnits.length} review units</div>
				<div>seed {seed}</div>
			</div>
		</header>

		<section
			class="mx-auto grid max-w-[1500px] grid-cols-5 gap-4"
			data-testid="silhouette-review-sheet"
		>
			{#each reviewUnits as unit, index (unit.id)}
				<article
					class="flex min-h-[300px] flex-col items-center justify-between rounded-2xl border-2 border-emerald-400/75 bg-emerald-900/70 px-4 py-5 shadow-[0_0_28px_rgba(16,185,129,0.16)]"
					data-testid="silhouette-review-unit-card"
					data-unit-id={unit.id}
					data-unit-name={unit.name}
					data-silhouette-kind={resolveUnitSilhouetteKind(unit)}
				>
					<div class="flex items-end gap-3">
						<div class="flex flex-col items-center">
							<div
								class="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-950/80"
							>
								<UnitSilhouette {unit} accentColor={COLORS[index % COLORS.length]} size={48} />
							</div>
							<span class="mt-1 text-[10px] text-emerald-200/60">production 48px</span>
						</div>
						<div class="flex flex-col items-center">
							<div
								class="flex h-[170px] w-[170px] items-center justify-center rounded-full bg-emerald-950/80"
							>
								<UnitSilhouette {unit} accentColor={COLORS[index % COLORS.length]} size={150} />
							</div>
							<span class="mt-1 text-[10px] text-emerald-200/60">detail 150px</span>
						</div>
					</div>
					<div class="mt-4 text-center">
						<h2 class="text-xl font-black leading-tight text-white">{unit.name}</h2>
						<p class="mt-1 font-mono text-[11px] uppercase tracking-wider text-emerald-200/55">
							{unit.id} · {resolveUnitSilhouetteKind(unit)}
						</p>
					</div>
				</article>
			{/each}
		</section>
	</main>
{:else}
	<main class="flex min-h-screen items-center justify-center bg-slate-950 text-slate-200">
		<h1>Not found</h1>
	</main>
{/if}
