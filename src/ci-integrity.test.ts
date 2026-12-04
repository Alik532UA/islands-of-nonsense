import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('CI & Testing Integrity Invariants (CI-CD-AND-TOOLS-v10)', () => {
	const pkgPath = path.resolve(process.cwd(), 'package.json');
	const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
	const wfDir = path.resolve(process.cwd(), '.github/workflows');
	const workflows = fs.readdirSync(wfDir).filter((f) => f.endsWith('.yml'));

	it('package.json contains comprehensive CI verification scripts including i18n & test discovery gates', () => {
		expect(pkg.scripts['check:rules']).toBeDefined();
		expect(pkg.scripts['rules:stamp:check']).toBeDefined();
		expect(pkg.scripts['check:i18n']).toBeDefined();
		expect(pkg.scripts['check:tests']).toBeDefined();
		expect(pkg.scripts['check']).toBeDefined();
		expect(pkg.scripts['test:unit']).toBeDefined();
		expect(pkg.scripts['test:e2e']).toBeDefined();
		expect(pkg.scripts['check:build']).toBeDefined();
		expect(pkg.scripts['check:bundle']).toBeDefined();
		expect(pkg.scripts['verify']).toBeDefined();
	});

	it('enforces bundle budget verification and RTDB rules gate in CI workflows (CI § 1.18)', () => {
		const deployContent = fs.readFileSync(path.join(wfDir, 'deploy.yml'), 'utf-8');
		const budgetsContent = fs.readFileSync(path.join(wfDir, 'budgets.yml'), 'utf-8');
		expect(deployContent).toContain('npm run check:bundle');
		expect(deployContent).toContain('npm run check:rules');
		expect(budgetsContent).toContain('npm run check:bundle');
	});

	it('Firebase RTDB rules file exists and contains anti-cheat security assertions', () => {
		const rulesPath = path.resolve(process.cwd(), 'database.rules.json');
		expect(fs.existsSync(rulesPath)).toBe(true);
		const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf-8'));
		expect(rules.rules.rooms).toBeDefined();
		expect(rules.rules.users).toBeDefined();
	});

	it('Playwright E2E suite contains accessibility, gameplay, and online lobby specs', () => {
		const testsDir = path.resolve(process.cwd(), 'tests');
		const files = fs.readdirSync(testsDir);
		expect(files).toContain('a11y.spec.ts');
		expect(files).toContain('game.spec.ts');
		expect(files).toContain('online-lobby.spec.ts');
	});

	it('усі GitHub Actions workflows декларують timeout-minutes на кожному job (CI § 1.13)', () => {
		expect(workflows.length).toBeGreaterThanOrEqual(3);

		for (const wf of workflows) {
			const content = fs.readFileSync(path.join(wfDir, wf), 'utf-8');
			// Знаходимо всі job (ключ з 2 пробілами, що має runs-on)
			const jobsMatches = [
				...content.matchAll(/\n {2}([a-zA-Z0-9_-]+):\s*\n(?:\s+.*\n)*?\s+runs-on:/g)
			];
			expect(jobsMatches.length, `${wf} має містити хоча б один job`).toBeGreaterThan(0);

			// Перевіряємо наявність timeout-minutes
			const timeouts = [...content.matchAll(/timeout-minutes:\s*(\d+)/g)];
			expect(
				timeouts.length,
				`Усі job у ${wf} повинні містити timeout-minutes`
			).toBeGreaterThanOrEqual(jobsMatches.length);

			for (const t of timeouts) {
				const minutes = parseInt(t[1], 10);
				expect(minutes).toBeGreaterThan(0);
				expect(minutes).toBeLessThanOrEqual(60);
			}
		}
	});

	it('усі GitHub Actions workflows декларують права доступу permissions (CI § 1.14)', () => {
		for (const wf of workflows) {
			const content = fs.readFileSync(path.join(wfDir, wf), 'utf-8');
			expect(content.includes('permissions:'), `${wf} повинен декларувати блок permissions`).toBe(
				true
			);
		}
	});

	it('жоден крок у CI не придушує помилки через || true (CI § 1.7.2)', () => {
		for (const wf of workflows) {
			const content = fs.readFileSync(path.join(wfDir, wf), 'utf-8');
			expect(content).not.toMatch(/run:.*\|\|\s*true/);
		}
	});

	it('GitHub Actions workflows використовують верифіковані версії дій', () => {
		const verified = new Set([
			'actions/checkout@v7',
			'actions/setup-node@v7',
			'actions/setup-java@v5',
			'actions/upload-artifact@v7',
			'actions/upload-pages-artifact@v5',
			'actions/deploy-pages@v5',
			'actions/github-script@v8'
		]);
		for (const wf of workflows) {
			const content = fs.readFileSync(path.join(wfDir, wf), 'utf-8');
			for (const [, action] of content.matchAll(/uses:\s*([^\s]+)/g)) {
				expect(verified.has(action), `${wf}: неперевірена дія ${action}`).toBe(true);
			}
		}
	});

	it('Node.js baseline and dependency lock stay aligned across package metadata and CI', () => {
		const packageJson = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf-8')) as {
			engines?: { node?: string };
		};
		const nvmrc = fs.readFileSync(path.resolve('.nvmrc'), 'utf-8').trim();
		expect(packageJson.engines?.node).toBe('>=24');
		expect(nvmrc).toBe('24');

		const lock = JSON.parse(fs.readFileSync(path.resolve('package-lock.json'), 'utf-8')) as {
			packages?: Record<string, { engines?: { node?: string } }>;
		};
		expect(lock.packages?.['']?.engines?.node).toBe('>=24');
	});

	it('dependency auditing remains automated for push, pull request and schedule', () => {
		const auditWorkflow = fs.readFileSync(path.join(wfDir, 'deps-audit.yml'), 'utf-8');
		expect(auditWorkflow).toContain('schedule:');
		expect(auditWorkflow).toContain('pull_request:');
		expect(auditWorkflow).toContain('npm ci --ignore-scripts');
		expect(auditWorkflow).toContain('npm run audit:ci');
	});
});
