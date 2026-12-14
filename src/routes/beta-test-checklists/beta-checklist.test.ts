import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	ALL_CHECKS,
	BETA_ROUTE,
	BETA_TABS,
	BETA_UNCOVERED_ROUTES,
	LEVELS,
	tidOf,
	type BetaCheck,
	type Coverage
} from '$lib/beta/checklist';
import { betaProgress, trustedMarks, VERSION } from '$lib/beta/progress.svelte';
import { buildBetaReport } from '$lib/beta/report';

function routesOnDisk(dir = 'src/routes', prefix = ''): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			out.push(...routesOnDisk(`${dir}/${entry.name}`, `${prefix}/${entry.name}`));
		} else if (entry.name === '+page.svelte') {
			out.push(prefix === '' ? '/' : prefix);
		}
	}
	return out.sort();
}

function collectSvelte(dir = 'src', out: string[] = []): string[] {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const p = `${dir}/${entry.name}`;
		if (entry.isDirectory()) collectSvelte(p, out);
		else if (entry.name.endsWith('.svelte')) out.push(p);
	}
	return out;
}

const svelteFiles = collectSvelte();
const markup = svelteFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
const pageSource = readFileSync('src/routes/beta-test-checklists/+page.svelte', 'utf8');
const pageCode = pageSource.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

const knownTestIdPatterns = [
	...new Set(
		[
			...markup.matchAll(/data-testid=(?:"([^"]*)"|\{`([^`]*)`\})/g),
			...markup.matchAll(/data-testid=\{([^}]*'[^}]*)\}/g)
		].map((m) => (m[1] ?? m[2] ?? '').replace(/\$?\{[^}]*\}/g, '*'))
	)
]
	.filter(Boolean)
	.map(
		(pat) =>
			new RegExp(
				`^${pat
					.replace(/\*/g, '__STAR__')
					.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
					.replace(/__STAR__/g, '.*')}$`
			)
	);

const CYRILLIC = /[Ѐ-ӿ]/;
const OTHER_APOSTROPHE = /['`ʼ]/;
const FORBIDDEN_JARGON = /data-testid|localstorage|\$state|\.svelte|\bwcag\b|сервіс-воркер|тостом/i;

describe('Beta Checklist canon & runtime invariants (BETA-CHECKLIST-v10)', () => {
	it('hidden-routes, robots, sitemap і noindex узгоджені (§ 4)', () => {
		const hidden = JSON.parse(readFileSync('src/lib/i18n/hidden-routes.json', 'utf8'));
		expect(BETA_ROUTE).toBe(hidden.betaChecklist);
		expect(readFileSync('static/sitemap.xml', 'utf8')).not.toContain(BETA_ROUTE);
		expect(readFileSync('static/robots.txt', 'utf8')).not.toContain(BETA_ROUTE);
		expect(pageSource).toContain('<meta name="robots" content="noindex, nofollow" />');

		const leaks = svelteFiles.filter(
			(f) => !f.includes('beta-test-checklists') && readFileSync(f, 'utf8').includes(BETA_ROUTE)
		);
		expect(leaks).toEqual([]);
	});

	it('кожен маршрут на диску покрито вкладкою або явною відмовою (§ 5.1)', () => {
		const claimed = new Map<string, string[]>();
		for (const tab of BETA_TABS) {
			for (const route of tab.routes) claimed.set(route, [...(claimed.get(route) ?? []), tab.id]);
		}
		const disk = routesOnDisk();
		const uncovered = disk.filter((r) => !claimed.has(r) && !BETA_UNCOVERED_ROUTES.includes(r));
		expect(uncovered).toEqual([]);

		const duplicateRoutes = [...claimed].filter(([, tabs]) => tabs.length > 1).map(([r]) => r);
		expect(duplicateRoutes).toEqual([]);

		const staleSkip = BETA_UNCOVERED_ROUTES.filter((r) => !disk.includes(r));
		expect(staleSkip).toEqual([]);
	});

	it('covered цитує існуючий тест, а баланс і межа дотримані (§ 2.3, § 3.4)', () => {
		expect([...LEVELS]).toEqual(['manual', 'testable', 'covered']);
		expect(
			ALL_CHECKS.filter(
				(c) => (c.coverage === 'covered' && !c.test) || (c.test && !existsSync(c.test))
			)
		).toEqual([]);
		expect(ALL_CHECKS.filter((c) => c.coverage !== 'covered' && c.test)).toEqual([]);

		for (const tab of BETA_TABS) {
			const count = (lvl: Coverage) => tab.checks.filter((c) => c.coverage === lvl).length;
			expect(count('manual'), tab.id).toBeGreaterThan(0);
			expect(count('covered'), tab.id).toBeLessThanOrEqual(count('manual'));
			expect(
				tab.checks.some((c) => c.negative),
				tab.id
			).toBe(true);
		}
	});

	it('тексти, кроки та локатори чисті й відповідають розмітці (§ 2.1, § 5.3, § 5.4)', () => {
		const ids = ALL_CHECKS.map((c) => c.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids.filter((id) => tidOf(id).includes('_'))).toEqual([]);

		for (const check of ALL_CHECKS as readonly BetaCheck[]) {
			expect(check.text.uk.trim()).toBeTruthy();
			expect(check.text.en.trim()).toBeTruthy();
			expect(CYRILLIC.test(check.text.uk)).toBe(true);
			expect(CYRILLIC.test(check.text.en)).toBe(false);
			expect(OTHER_APOSTROPHE.test(check.text.uk)).toBe(false);
			expect(FORBIDDEN_JARGON.test(check.text.uk)).toBe(false);
			expect(/^\s*\d+[.)]/.test(check.text.uk)).toBe(false);

			if (/натисніть/i.test(check.text.uk)) {
				expect(Boolean(check.testid || check.key), check.id).toBe(true);
			}
			if (check.testid) {
				expect(
					knownTestIdPatterns.some((re) => re.test(check.testid!)),
					`${check.id} -> ${check.testid}`
				).toBe(true);
			}
			if (check.steps) {
				expect(check.steps.uk.length).toBeGreaterThan(0);
				expect(check.steps.uk.length).toBe(check.steps.en.length);
				for (const line of check.steps.uk) {
					expect(CYRILLIC.test(line)).toBe(true);
					expect(OTHER_APOSTROPHE.test(line)).toBe(false);
					expect(/^\s*\d+[.)]/.test(line)).toBe(false);
				}
				for (const line of check.steps.en) {
					expect(CYRILLIC.test(line)).toBe(false);
					expect(/^\s*\d+[.)]/.test(line)).toBe(false);
				}
			}
		}

		expect(pageCode).not.toContain('role="tab');
		expect(pageCode).toContain('aria-pressed');
		expect(pageSource).toContain('data-sveltekit-preload-data="off"');
		expect(pageSource).toContain('data-testid="beta-report-hint"');
		expect(pageSource).toContain('data-testid="beta-report-failed-hint"');
	});
});

function makeMemoryStorage(): Storage {
	const map = new Map<string, string>();
	return {
		get length() {
			return map.size;
		},
		key: (i: number) => [...map.keys()][i] ?? null,
		getItem: (k: string) => map.get(k) ?? null,
		setItem: (k: string, v: string) => {
			map.set(k, String(v));
		},
		removeItem: (k: string) => {
			map.delete(k);
		},
		clear: () => {
			map.clear();
		}
	} as Storage;
}

describe('BetaProgress state & report builder (§ 3, § 6, § 8.6)', () => {
	beforeEach(() => {
		vi.stubGlobal('window', {});
		vi.stubGlobal('localStorage', makeMemoryStorage());
		betaProgress.clear();
	});

	afterEach(() => {
		betaProgress.disarmClear();
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('фільтрує невідомі ID, нормалізує weird та відділяє старі версії', () => {
		const id = ALL_CHECKS[0].id;
		const parsed = trustedMarks({
			[id]: { vote: 'weird', version: '0.0.1' },
			ghost_99: { vote: 'ok', version: VERSION }
		});
		expect(parsed).toEqual({ [id]: { vote: 'unclear', version: '0.0.1' } });

		betaProgress.marks = parsed;
		expect(betaProgress.stale(id)).toBe(true);
		expect(betaProgress.fresh(id)).toBeNull();
		expect(betaProgress.done).toBe(0);
		expect(betaProgress.staleCount).toBe(1);

		betaProgress.vote(id, 'unclear');
		expect(betaProgress.fresh(id)?.version).toBe(VERSION);
		expect(betaProgress.done).toBe(1);
		expect(betaProgress.staleCount).toBe(0);
	});

	it('стирання потребує 2 кроки й автоматично роззброюється через 5 с', () => {
		vi.useFakeTimers();
		const id = ALL_CHECKS[0].id;
		betaProgress.vote(id, 'ok');

		expect(betaProgress.requestClear()).toBe(false);
		expect(betaProgress.clearArmed).toBe(true);
		expect(betaProgress.done).toBe(1);

		vi.advanceTimersByTime(5000);
		expect(betaProgress.clearArmed).toBe(false);
		expect(betaProgress.done).toBe(1);

		expect(betaProgress.requestClear()).toBe(false);
		expect(betaProgress.requestClear()).toBe(true);
		expect(betaProgress.done).toBe(0);
	});

	it('звіт виносить fail угору та позначає покритий автотестом дефект', () => {
		const covered = ALL_CHECKS.find((c) => c.coverage === 'covered')!;
		const ok = ALL_CHECKS.find((c) => c.coverage === 'manual')!;
		const text = buildBetaReport(
			{
				[ok.id]: { vote: 'ok', version: VERSION },
				[covered.id]: { vote: 'fail', version: '0.0.1' }
			},
			{
				version: VERSION,
				lang: 'uk',
				theme: 'dark-gray',
				userAgent: 'TestUA',
				nowIso: '2026-12-14T12:00:00Z'
			}
		);
		expect(text.indexOf('[НЕ ПРАЦЮЄ]')).toBeLessThan(text.indexOf('[ПРАЦЮЄ]'));
		expect(text).toContain('(позначено на версії 0.0.1)');
		expect(text).toContain('ПУНКТ ПОКРИТО АВТОТЕСТОМ');
		expect(text).toContain(join(covered.test!).replace(/\\/g, '/'));
	});
});
