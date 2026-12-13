import { describe, expect, it } from 'vitest';
import { LtdSimulation } from '../engine/ltdSimulation';
import { LtdBotAI } from './ltdBotAI';

describe('Legion TD Bot AI Full Match Integration (Phase 5)', () => {
	it('simulates a full 4-bot (2v2) match through waves 1-20, tournaments, Raid Boss, and Final without errors', () => {
		const sim = new LtdSimulation({
			pickMode: 'pr',
			modifiers: { cc: true, hg: true, gg: true },
			slots: [
				{ slot: 1, team: 'west', name: 'Bot W1', isBot: true, botDifficulty: 30 },
				{ slot: 2, team: 'west', name: 'Bot W2', isBot: true, botDifficulty: 30 },
				{ slot: 3, team: 'east', name: 'Bot E1', isBot: true, botDifficulty: 30 },
				{ slot: 4, team: 'east', name: 'Bot E2', isBot: true, botDifficulty: 30 }
			],
			seed: 2026
		});
		const botAI = new LtdBotAI();

		let steps = 0;
		const maxSteps = 20000;
		while (!sim.winner && sim.phase !== 'MATCH_OVER' && steps < maxSteps) {
			// Fast-forward prep timers in headless test to complete all 20 waves rapidly
			if (
				(sim.phase === 'PREP_INITIAL' ||
					sim.phase === 'EVENT_PREP' ||
					sim.phase === 'BOSS_PREP' ||
					sim.phase === 'FINAL_PREP') &&
				sim.phaseTimer > 3
			) {
				botAI.stepBots(sim, 2.0);
				sim.phaseTimer = 0.2;
			}
			botAI.stepBots(sim, 0.5);
			sim.step(0.5);
			steps++;
		}

		expect(steps).toBeLessThan(maxSteps);
		expect(sim.phase).toBe('MATCH_OVER');
		expect(sim.winner).not.toBeNull();
		expect(
			sim.allPlayers.every((p) => Number.isFinite(p.gold) && Number.isFinite(p.armyValue))
		).toBe(true);
	});

	it('completes a full 8-bot (4v4) -ap match and multi-seed -pr wave 1-3 starts without stalls', () => {
		const sim = new LtdSimulation({
			pickMode: 'ap',
			modifiers: { cc: true, hg: true, gg: true },
			slots: [
				{ slot: 1, team: 'west', name: 'Bot W1', isBot: true, botDifficulty: 30 },
				{ slot: 2, team: 'west', name: 'Bot W2', isBot: true, botDifficulty: 30 },
				{ slot: 3, team: 'west', name: 'Bot W3', isBot: true, botDifficulty: 30 },
				{ slot: 4, team: 'west', name: 'Bot W4', isBot: true, botDifficulty: 30 },
				{ slot: 5, team: 'east', name: 'Bot E1', isBot: true, botDifficulty: 30 },
				{ slot: 6, team: 'east', name: 'Bot E2', isBot: true, botDifficulty: 30 },
				{ slot: 7, team: 'east', name: 'Bot E3', isBot: true, botDifficulty: 30 },
				{ slot: 8, team: 'east', name: 'Bot E4', isBot: true, botDifficulty: 30 }
			],
			seed: 7777
		});
		const botAI = new LtdBotAI();
		let steps = 0;
		const maxSteps = 25000;
		while (!sim.winner && sim.phase !== 'MATCH_OVER' && steps < maxSteps) {
			if (
				(sim.phase === 'PREP_INITIAL' ||
					sim.phase === 'EVENT_PREP' ||
					sim.phase === 'BOSS_PREP' ||
					sim.phase === 'FINAL_PREP') &&
				sim.phaseTimer > 3
			) {
				botAI.stepBots(sim, 2.0);
				sim.phaseTimer = 0.2;
			}
			botAI.stepBots(sim, 0.5);
			sim.step(0.5);
			steps++;
		}
		expect(steps).toBeLessThan(maxSteps);
		expect(sim.phase).toBe('MATCH_OVER');
		expect(sim.winner).not.toBeNull();

		// Multi-seed -pr Wave 1 check (including summoners in pool) with 0 human action
		for (const seed of [101, 202, 303, 404, 505]) {
			const prSim = new LtdSimulation({
				pickMode: 'pr',
				modifiers: { cc: true, hg: true, gg: true },
				slots: [
					{ slot: 1, team: 'west', name: 'Human', isBot: false },
					{ slot: 2, team: 'west', name: 'Bot W2', isBot: true, botDifficulty: 15 },
					{ slot: 3, team: 'east', name: 'Bot E1', isBot: true, botDifficulty: 15 },
					{ slot: 4, team: 'east', name: 'Bot E2', isBot: true, botDifficulty: 15 }
				],
				seed
			});
			const prBot = new LtdBotAI();
			for (let i = 0; i < 40; i++) {
				prBot.stepBots(prSim, 0.5);
				prSim.step(0.5);
			}
			prSim.startWaveEarly();
			let waveTicks = 0;
			while (prSim.phase === 'WAVE_ACTIVE' && waveTicks < 600) {
				prSim.step(0.2);
				waveTicks++;
			}
			expect(prSim.phase).not.toBe('WAVE_ACTIVE');
			expect(prSim.laneSessions.size).toBe(0);
		}
	});
});
