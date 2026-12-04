import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

function getSvelteFiles(dir: string, out: string[] = []): string[] {
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) {
			getSvelteFiles(full, out);
		} else if (entry.endsWith('.svelte')) {
			out.push(full);
		}
	}
	return out;
}

describe('HUD Overflow & Scrollbar Invariants', () => {
	it('HUD components with `overflow-y-auto` also declare `overflow-x-hidden` when containing tooltips or fixed-width stacks', () => {
		const hudFiles = getSvelteFiles('src/lib/components').filter((f) =>
			/(?:CommandCard|BottomBar|TopBar|EntityInspectDetails|RadialMenu)\.svelte$/.test(f)
		);
		expect(hudFiles.length).toBeGreaterThan(0);

		const violations: string[] = [];
		for (const file of hudFiles) {
			const src = readFileSync(file, 'utf8');
			const lines = src.split('\n');
			for (let i = 0; i < lines.length; i++) {
				if (lines[i].includes('overflow-y-auto') && !lines[i].includes('overflow-x-hidden')) {
					// Check nearby lines for `tipClass` or `whitespace-nowrap` which trigger horizontal scrollbars in `overflow-y-auto`
					const snippet = lines.slice(i, Math.min(lines.length, i + 50)).join('\n');
					if (snippet.includes('tipClass') || snippet.includes('whitespace-nowrap')) {
						violations.push(
							`${relative(process.cwd(), file).replace(/\\/g, '/')}:${i + 1} uses overflow-y-auto near tooltips/whitespace-nowrap without overflow-x-hidden`
						);
					}
				}
			}
		}

		expect(violations).toEqual([]);
	});

	it('CommandCard placed-building upgrade/sell stack prevents spurious horizontal scrollbars', () => {
		const commandCardSrc = readFileSync('src/lib/components/CommandCard.svelte', 'utf8');
		expect(commandCardSrc).toMatch(/overflow-y-auto\s+overflow-x-hidden/);
	});
});
