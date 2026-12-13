import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { translations } from '$lib/i18n';

describe('HotkeysHelpModal & Arena Ergonomics (UI/UX)', () => {
	const modalPath = resolve(__dirname, './HotkeysHelpModal.svelte');
	const arenaPath = resolve(__dirname, './BattleArena.svelte');

	it('HotkeysHelpModal exists, uses focusTrap/Escape, and defines all localized hotkeys', () => {
		expect(existsSync(modalPath)).toBe(true);
		const content = readFileSync(modalPath, 'utf8');

		expect(content).toContain("t('hotkeysModal.title')");
		expect(content).toContain('use:focusTrap');
		expect(content).toContain("e.key === 'Escape'");
		expect(content).toContain('data-testid="hotkeys-close-btn"');
		expect(content).toContain('1 – 6');
		expect(translations.uk['hotkeysModal.title']).toContain('Гарячі клавіші');
		expect(translations.uk['hotkeysModal.desc.rescue']).toContain('Rescue Strike');
	});

	it('BattleArena integrates floating touch controls for zoom and help', () => {
		expect(existsSync(arenaPath)).toBe(true);
		const content = readFileSync(arenaPath, 'utf8');
		const toolbarContent = readFileSync(resolve(__dirname, './ArenaTouchToolbar.svelte'), 'utf8');
		const modalsContent = readFileSync(resolve(__dirname, './ArenaModals.svelte'), 'utf8');

		expect(content).toContain('<ArenaTouchToolbar');
		expect(toolbarContent).toContain('data-testid="arena-zoom-in"');
		expect(toolbarContent).toContain('data-testid="arena-zoom-out"');
		expect(toolbarContent).toContain('data-testid="arena-center-base"');
		expect(toolbarContent).toContain('data-testid="arena-help-btn"');
		expect(content).toContain('<ArenaModals');
		expect(modalsContent).toContain('HotkeysHelpModal');
	});
});
