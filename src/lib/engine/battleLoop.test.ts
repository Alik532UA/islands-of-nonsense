import { describe, it, expect, vi } from 'vitest';
import { Simulation } from './simulation';
import { BattleLoopController, type BattleLoopSync } from './battleLoop';

describe('BattleLoopController', () => {
	it('advances fixed-step catchup in online mode capped at 12 steps and staggers checksum broadcasts', () => {
		const sim = new Simulation({ botDifficulty: 0, startGold: 500, seed: 42, isRunning: true });
		const flushTick = vi.fn(() => 0);
		const recordCheckpointChecksum = vi.fn(() => 'abc');
		const broadcastChecksum = vi.fn(async () => true);
		const sync: BattleLoopSync = {
			localSlot: 2, // slotOffset = (2 - 1) * 30 = 30 -> broadcasts at tick 930 for checkpoint 900
			flushTick,
			recordCheckpointChecksum,
			broadcastChecksum
		};

		let targetTick = 20;
		const onStepsExecuted = vi.fn();
		const onUiSync = vi.fn();
		const loop = new BattleLoopController(
			{
				getSim: () => sim,
				getMatchSync: () => sync,
				getServerTargetTick: () => targetTick,
				isOnlineSpectator: () => false,
				isSettingsOpen: () => false,
				isReplayMode: () => false,
				getReplayData: () => null,
				getReplayCursor: () => 0,
				setReplayCursor: () => {},
				stepOfflineBots: vi.fn(),
				onStepsExecuted,
				onUiSync
			},
			0
		);

		const steps = loop.stepFrame(16.67);
		expect(steps).toBe(12);
		expect(sim.tick).toBe(12);
		expect(flushTick).toHaveBeenCalledTimes(12);
		expect(onStepsExecuted).toHaveBeenCalledTimes(1);
		expect(onUiSync).toHaveBeenCalledTimes(1);

		// Advance simulation to tick 930 where slot 2 broadcasts checkpoint 900
		while (sim.tick < 928) sim.step(1 / 60);
		targetTick = 931;
		loop.stepFrame(33.34);
		expect(sim.tick).toBe(931);
		expect(recordCheckpointChecksum).toHaveBeenCalledWith();
		expect(broadcastChecksum).toHaveBeenCalledWith(900);
	});

	it('applies replay actions at matching ticks and skips offline bot stepping in replay mode', () => {
		const sim = new Simulation({ botDifficulty: 0, startGold: 1000, seed: 7, isRunning: true });
		let cursor = 0;
		const stepOfflineBots = vi.fn();
		const loop = new BattleLoopController(
			{
				getSim: () => sim,
				getMatchSync: () => null,
				getServerTargetTick: () => null,
				isOnlineSpectator: () => false,
				isSettingsOpen: () => false,
				isReplayMode: () => true,
				getReplayData: () => ({
					version: '1.0',
					mapId: 'classic_bridges',
					gameMode: 'standard',
					timestamp: 0,
					randomSeed: 7,
					westCommander: 'none',
					eastCommander: 'none',
					westRace: 'Альянс',
					eastRace: 'Орки',
					actions: [
						{
							tick: 0,
							team: 'west',
							actionType: 'BUILD',
							payload: { buildingType: 'h000', x: 25, y: 20 }
						}
					]
				}),
				getReplayCursor: () => cursor,
				setReplayCursor: (next) => {
					cursor = next;
				},
				stepOfflineBots,
				onStepsExecuted: vi.fn(),
				onUiSync: vi.fn()
			},
			0
		);

		const steps = loop.stepFrame(20);
		expect(steps).toBe(1);
		expect(cursor).toBe(1);
		expect(sim.buildings).toHaveLength(1);
		expect(stepOfflineBots).not.toHaveBeenCalled();
	});
});
