import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const read = (file: string) => readFileSync(resolve(import.meta.dirname, file), 'utf8');

it('the first element of every page skips the header and lands on focusable content', () => {
	const markup = read('routes/+layout.svelte').split('</svelte:head>')[1];
	const link = markup.indexOf('href="#main-content"');
	expect(link).toBeGreaterThan(-1);
	expect(link).toBeLessThan(markup.indexOf('<BgBattle'));
	expect(link).toBeLessThan(markup.indexOf('<GameHeader'));
	expect(markup).toMatch(/id="main-content"\s+tabindex="-1"/);
});

it('hides the link by moving it off screen, so Tab still reaches it', () => {
	const rule = read('routes/layout.css').match(/\.skip-link \{[^}]*\}/)?.[0];
	expect(rule).toContain('transform');
	expect(rule).not.toMatch(/display:\s*none|visibility:\s*hidden/);
});
