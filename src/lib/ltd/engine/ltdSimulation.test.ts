import { describe, expect, it } from 'vitest';
import { getLtdLaneOrigin, ltdGridCellToWorld } from '../constants';
import { LTD_ECONOMY, LTD_FIGHTERS_MAP } from '../data/ltdData';
import { LtdBotAI } from '../bot/ltdBotAI';
import { buyKingShopItem, createInitialKingState, getKingBonusStats } from './kingAndShop';
import { LtdSimulation } from './ltdSimulation';

function createSim(playerCount = 2, pickMode: 'ap' | 'pr' = 'ap') {
	const slots = Array.from({ length: playerCount }, (_, idx) => ({
		slot: idx + 1,
		team: (idx < Math.ceil(playerCount / 2) ? 'west' : 'east') as 'west' | 'east',
		name: `Player ${idx + 1}`,
		isBot: false
	}));
	return new LtdSimulation({ pickMode, modifiers: {}, slots, seed: 12345 });
}

describe('Legion TD Simulation, Economy, Altar & King Shop (Phase 3)', () => {
	it('initializes with 750 gold, 150 lumber, 9800 King HP, and enforces farm food ceiling 250', () => {
		const sim = createSim(2);
		const p1 = sim.getPlayerBySlot(1)!;
		expect(p1.gold).toBe(750);
		expect(p1.lumber).toBe(150);
		expect(sim.kings.west.hp).toBe(9800);
		expect(sim.kings.east.hp).toBe(9800);

		p1.gold = 5000;
		p1.lumber = 5000;
		for (let i = 0; i < 40; i++) {
			sim.buildFarm(1);
		}
		expect(p1.foodMax).toBe(250);
		expect(sim.buildFarm(1)).toBe(false);
	});

	it('applies wave 1 altar boost (+30% -> 117 mobs), auto repeat across waves, disable auto, and cancel', () => {
		const sim = createSim(1);
		const p1 = sim.getPlayerBySlot(1)!;
		expect(
			sim.buyFighter(
				1,
				p1.builderId ? sim.getAvailableFightersForPlayer(p1)[0] : 'f_01_04_militia_t1',
				4,
				2
			)
		).toBe(true);

		expect(sim.setAltarBoost(1, 30, true)).toBe(true);
		sim.startWaveEarly();
		const lane = sim.laneSessions.get(1)!;
		const mobCount = lane.session.units.filter((u) => u.isMob).length;
		expect(mobCount).toBe(117); // 90 + floor(90 * 0.3) = 117
		expect(p1.altar.autoEnabled).toBe(true);
		expect(p1.altar.nextBoostPct).toBe(30);

		sim.disableAltarAuto(1);
		expect(p1.altar.autoEnabled).toBe(false);
		expect(p1.altar.nextBoostPct).toBe(30);

		sim.setAltarBoost(1, 0);
		expect(p1.altar.nextBoostPct).toBe(0);
	});

	it('passes all 18 King Shop tests (6 kinds x 3 tiers) on both sides plus skip/repeat/full backpack/Dark Forces 60%', () => {
		const sim = createSim(2);
		const pW = sim.getPlayerBySlot(1)!;
		const pE = sim.getPlayerBySlot(2)!;
		pW.gold = 50000;
		pE.gold = 50000;

		const kinds = ['blade', 'shield', 'heart', 'gloves', 'mask', 'chalice'] as const;
		for (const sidePlayer of [pW, pE]) {
			const king = sim.kings[sidePlayer.team];
			// Cannot skip tier 1 -> 2
			expect(buyKingShopItem(sidePlayer, king, 'blade_2').ok).toBe(false);

			for (const kind of kinds) {
				const beforeGold = sidePlayer.gold;
				expect(buyKingShopItem(sidePlayer, king, `${kind}_1`).ok).toBe(true);
				expect(sidePlayer.gold).toBe(beforeGold - 300);
				// Cannot repeat tier 1
				expect(buyKingShopItem(sidePlayer, king, `${kind}_1`).ok).toBe(false);

				expect(buyKingShopItem(sidePlayer, king, `${kind}_2`).ok).toBe(true);
				expect(sidePlayer.gold).toBe(beforeGold - 900);

				expect(buyKingShopItem(sidePlayer, king, `${kind}_3`).ok).toBe(true);
				expect(sidePlayer.gold).toBe(beforeGold - 2100);
			}
			expect(king.backpack.length).toBe(6);

			// Verify Dark Forces overrides lifesteal to exact 60%
			king.mana = 400;
			expect(sim.castKingSkill(sidePlayer.slot, 'darkForces')).toBe(true);
			expect(getKingBonusStats(king).lifestealPct).toBe(0.6);
		}

		// Verify full backpack refunds gold when trying to insert a 7th distinct slot
		const testKing = createInitialKingState('west', 2);
		testKing.backpack = ['a', 'b', 'c', 'd', 'e', 'f'];
		const prevGold = pW.gold;
		const resFull = buyKingShopItem(pW, testKing, 'blade_1');
		expect(resFull.ok).toBe(false);
		expect(resFull.reason).toBe('backpack_full');
		expect(pW.gold).toBe(prevGold);
	});

	it('enforces temper unlock at wave 8, builder teleport wall boundary, and -pr guarantees', () => {
		const sim = createSim(2, 'pr');
		const p1 = sim.getPlayerBySlot(1)!;
		expect(p1.prPool.length).toBe(6);
		expect(sim.temperArmy(1)).toBe(false); // wave 1 < 8

		sim.wave = 8;
		p1.gold = 500;
		expect(sim.temperArmy(1)).toBe(true);
		expect(p1.temperLevel).toBe(1);

		sim.teleportBuilder(1, 0, 0);
		expect(p1.builderPos.x).toBeGreaterThanOrEqual(200);
		expect(p1.builderPos.y).toBeGreaterThanOrEqual(200);

		expect(LTD_ECONOMY.waveBonusPR[9]).toBe(75);
	});

	it('walks builder to construct queued fighters, blocks early upgrades, refunds 100% on cancel, and supports teleport', () => {
		const sim = createSim(2, 'ap');
		const p1 = sim.getPlayerBySlot(1)!;
		p1.gold = 2000;
		p1.lumber = 500;
		const fId = sim
			.getAvailableFightersForPlayer(p1)
			.find((id) => (LTD_FIGHTERS_MAP.get(id)?.upgradesTo.length ?? 0) > 0)!;
		const fDef = LTD_FIGHTERS_MAP.get(fId)!;

		// Builder starts near bottom (450, 1470); place first fighter far north at (5, 1)
		expect(sim.buyFighter(1, fId, 5, 1)).toBe(true);
		expect(sim.buyFighter(1, fId, 6, 1)).toBe(true);
		expect(sim.buyFighter(1, fId, 7, 1)).toBe(true);
		expect(p1.fighters.length).toBe(3);
		expect(p1.fighters[0].isUnderConstruction).toBe(true);
		expect(p1.builderState).toBe('moving');
		expect(p1.builderTargetFighterId).toBe(p1.fighters[0].instanceId);
		expect(p1.builderQueue.length).toBe(2);

		// Cannot upgrade a fighter while still under construction
		expect(sim.upgradeFighter(1, p1.fighters[0].instanceId, fDef.upgradesTo[0])).toBe(false);

		// Cancel 2nd queued fighter: 100% refund and removed from builderQueue
		const goldBeforeCancel = p1.gold;
		expect(sim.sellFighter(1, p1.fighters[1].instanceId)).toBe(true);
		expect(p1.gold).toBe(goldBeforeCancel + fDef.cost);
		expect(p1.builderQueue.length).toBe(1);

		const startY = p1.builderPos.y;
		// Step 1 second: builder walks north toward (5, 1)
		for (let i = 0; i < 10; i++) sim.step(0.1);
		expect(p1.builderPos.y).toBeLessThan(startY);

		// Step enough time to walk and build both remaining fighters
		for (let i = 0; i < 50; i++) sim.step(0.1);
		expect(p1.fighters.every((f) => !f.isUnderConstruction)).toBe(true);
		expect(p1.builderState).toBe('idle');

		// Now upgrade succeeds
		expect(sim.upgradeFighter(1, p1.fighters[0].instanceId, fDef.upgradesTo[0])).toBe(true);

		// Hero placement validates grid bounds & uses builder queue
		expect(sim.hireHero(1, 'hero_archmage', -1, 0)).toBe(false);
		expect(sim.hireHero(1, 'hero_archmage', 4, 8)).toBe(true);
		const heroPlaced = p1.fighters.find((f) => f.defId === 'hero_archmage')!;
		expect(heroPlaced.isUnderConstruction).toBe(true);
		// Teleport right onto the hero site to finish immediately
		const heroSite = ltdGridCellToWorld(0, 0, 4, 8);
		expect(sim.teleportBuilder(1, heroSite.x, heroSite.y)).toBe(true);
		for (let i = 0; i < 10; i++) sim.step(0.1);
		expect(heroPlaced.isUnderConstruction).toBe(false);
	});

	it('aligns combat start coords with gridCellToWorld, marches leaked mobs to King, and clears laneSessions after wave 1', () => {
		const sim = new LtdSimulation({
			pickMode: 'pr',
			modifiers: { cc: true, hg: true, gg: true },
			slots: [
				{ slot: 1, team: 'west', name: 'Human', isBot: false },
				{ slot: 2, team: 'west', name: 'Bot W2', isBot: true, botDifficulty: 15 },
				{ slot: 3, team: 'east', name: 'Bot E1', isBot: true, botDifficulty: 15 },
				{ slot: 4, team: 'east', name: 'Bot E2', isBot: true, botDifficulty: 15 }
			],
			seed: 98765
		});
		const botAI = new LtdBotAI();

		// Human places 1 fighter at (3, 4), bots build during prep
		const p1 = sim.getPlayerBySlot(1)!;
		const fId = sim.getAvailableFightersForPlayer(p1)[0];
		expect(sim.buyFighter(1, fId, 3, 4)).toBe(true);
		for (let i = 0; i < 60; i++) {
			botAI.stepBots(sim, 0.2);
			sim.step(0.2);
		}
		// Start Wave 1
		expect(sim.startWaveEarly()).toBe(true);
		expect(sim.phase).toBe('WAVE_ACTIVE');

		// Verify combatant initial position aligns 1:1 with gridCellToWorld
		const lane1 = sim.laneSessions.get(1)!;
		const origin1 = getLtdLaneOrigin(1, 'west', 0);
		const expectedWorld = ltdGridCellToWorld(origin1.x, origin1.y, 3, 4);
		const defenderUnit = lane1.session.units.find((u) => u.side === 'west')!;
		expect(origin1.x + origin1.w / 2 + defenderUnit.x).toBeCloseTo(expectedWorld.x, 1);
		expect(origin1.y + 180 - defenderUnit.y).toBeCloseTo(expectedWorld.y, 1);

		// Step Wave 1 to completion (even if human leaks, leaked mobs march to King and wave finishes)
		let guard = 0;
		let sawLeakMarch = false;
		while (sim.phase === 'WAVE_ACTIVE' && guard < 1000) {
			sim.step(0.1);
			const r1 = sim.laneSessions.get(1);
			if (r1 && r1.leakedToKing.length > 0 && r1.leakedToKing.some((m) => m.atKing)) {
				sawLeakMarch = true;
			}
			guard++;
		}

		expect(guard).toBeLessThan(800);
		expect(sim.phase).toBe('WAVE_SUMMARY');
		// After wave completes, laneSessions must be empty so fighters return to exact grid spots
		expect(sim.laneSessions.size).toBe(0);
		expect(p1.fighters.length).toBe(1);
		expect(p1.fighters[0].gridX).toBe(3);
		expect(p1.fighters[0].gridY).toBe(4);
		if (p1.leakedThisWave > 0) {
			expect(sawLeakMarch).toBe(true);
		}
	});

	it('exposes bounded sub-tick interpolation alpha for 60 FPS rendering', () => {
		const sim = createSim(1);
		expect(sim.getInterpolationAlpha()).toBe(0);
		sim.step(0.025);
		const alpha = sim.getInterpolationAlpha();
		expect(alpha).toBeGreaterThan(0.45);
		expect(alpha).toBeLessThan(0.55);
		sim.step(0.025);
		expect(sim.getInterpolationAlpha()).toBeLessThan(0.1);
	});
});
