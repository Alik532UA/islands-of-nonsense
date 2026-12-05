import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Race Selection Countdown Overlay Invariants', () => {
	const arenaPath = path.resolve(process.cwd(), 'src/lib/components/BattleArena.svelte');
	const arenaContent = fs.readFileSync(arenaPath, 'utf-8');
	const overlayPath = path.resolve(process.cwd(), 'src/lib/components/CountdownRaceOverlay.svelte');
	const overlayContent = fs.readFileSync(overlayPath, 'utf-8');

	it('does NOT spoiler the opponent bot race in countdown overlay', () => {
		expect(arenaContent).not.toContain('Суперник (Бот)');
		expect(arenaContent).not.toContain('{sim.players.east.race}');
		expect(overlayContent).not.toContain('Суперник (Бот)');
		expect(overlayContent).not.toContain('{sim.players.east.race}');
	});

	it('does NOT have redundant title or explanation text', () => {
		expect(arenaContent).not.toContain('Вибір раси королівства');
		expect(arenaContent).not.toContain('Оберіть расу або випадковий вибір');
		expect(overlayContent).not.toContain('Вибір раси королівства');
		expect(overlayContent).not.toContain('Оберіть расу або випадковий вибір');
	});

	it('does NOT have misleading separate start battle button', () => {
		expect(arenaContent).not.toContain('РОЗПОЧАТИ БІЙ ЗАРАЗ');
		expect(arenaContent).not.toContain('Розпочати бій зараз');
		expect(overlayContent).not.toContain('РОЗПОЧАТИ БІЙ ЗАРАЗ');
		expect(overlayContent).not.toContain('Розпочати бій зараз');
	});

	it('features separate top button for random race with countdown timer and +30% gold bonus', () => {
		expect(overlayContent).toContain('name="dices"');
		expect(overlayContent).toContain("t('arena.randomRace')");
		expect(overlayContent).toContain("t('arena.bonusGold30')");
		expect(overlayContent).toContain('{countdownSeconds}');
		expect(overlayContent).toContain("onSelectRace('random')");
		expect(arenaContent).toContain('onSelectRace={selectRaceAndStart}');
	});

	it('does NOT display misleading pre-selected "Обрано" label before user makes a choice', () => {
		expect(arenaContent).not.toContain('<span>Обрано</span>');
		expect(arenaContent).not.toContain('Обрано');
		expect(overlayContent).not.toContain('<span>Обрано</span>');
		expect(overlayContent).not.toContain('Обрано');
	});

	it('provides 1-click start on selecting any race without pre-match commander gating', () => {
		expect(overlayContent).toContain('onSelectRace(raceDef.race)');
		expect(arenaContent).toContain('onSelectRace={selectRaceAndStart}');
		expect(arenaContent).toContain('finishCountdownAndStartBattle()');
		expect(overlayContent).not.toContain('data-testid="countdown-commander-step"');
		expect(arenaContent).not.toContain('data-testid="countdown-commander-step"');
	});
});
