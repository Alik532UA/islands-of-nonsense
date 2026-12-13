import { LTD_GRID_COLS, LTD_TEMPER_UNLOCK_WAVE } from '../constants';
import { LTD_FIGHTERS_MAP, LTD_MERCENARIES } from '../data/ltdData';
import type { LtdPlayerState } from '../types';
import { getNextKingShopItem } from '../engine/kingAndShop';
import type { LtdSimulation } from '../engine/ltdSimulation';

const PREFERRED_LINE_IDS = new Set([
	'f_01_01_claw_t1',
	'f_01_02_bone_t1',
	'f_01_03_crimson_t1',
	'f_02_01_basher_t1',
	'f_02_02_novice_t1',
	'f_02_03_geo_t1',
	'f_03_01_watcher_t1',
	'f_03_02_footman_t1',
	'f_03_04_sprite_t1',
	'f_04_01_leatherman_t1',
	'f_04_02_overseer_t1',
	'f_04_03_defender_t1',
	'f_05_01_druid_t1',
	'f_05_02_komodo_t1',
	'f_05_03_cyborg_t1',
	'f_06_02_minotaur_t1',
	'f_06_04_blademaster_t1',
	'f_06_05_hawk_t1'
]);

/**
 * Deterministic tactical AI for Legion TD bots across all 1-8 player slots.
 */
export class LtdBotAI {
	private decisionCooldown = 0;

	public stepBots(sim: LtdSimulation, dt: number): void {
		if (sim.winner || sim.phase === 'MATCH_OVER') return;
		this.decisionCooldown -= dt;
		if (this.decisionCooldown > 0) return;
		this.decisionCooldown = 1.2;

		for (const player of sim.allPlayers) {
			if (!player.isBot || player.eliminated || player.disconnected) continue;
			this.actForPlayer(sim, player);
		}
	}

	private actForPlayer(sim: LtdSimulation, player: LtdPlayerState): void {
		const isPrep =
			sim.phase === 'PREP_INITIAL' ||
			sim.phase === 'EVENT_PREP' ||
			sim.phase === 'BOSS_PREP' ||
			sim.phase === 'FINAL_PREP';

		// 1. Handle pending rewards
		if (sim.pendingReward && !sim.pendingReward.resolvedBySlot[player.slot]) {
			const king = sim.kings[player.team];
			const choice = king.hp < king.maxHp * 0.65 && king.healsRemaining < 2 ? 'kingHeal' : 'gold';
			sim.chooseWaveReward(player.slot, choice);
		}

		// 2. Send mercenaries using lumber to boost income
		if (player.lumber >= 20) {
			const affordableMercs = LTD_MERCENARIES.filter((m) => m.lumberCost <= player.lumber);
			if (affordableMercs.length > 0) {
				const chosen = affordableMercs[affordableMercs.length - 1];
				sim.sendMercenary(player.slot, chosen.id);
			}
		}

		// 3. Emergency King defense upgrades when King is hurt
		const king = sim.kings[player.team];
		if (king.hp < king.maxHp * 0.75) {
			if (player.lumber >= 400) sim.buyKingUpgrade(player.slot, 'hp5');
			else if (player.lumber >= 80) sim.buyKingUpgrade(player.slot, 'hp1');
		}

		if (!isPrep) return;

		// 4. Expand food if low
		if (player.foodMax - player.foodUsed < 4 && player.gold >= 20 && player.lumber >= 60) {
			sim.buildFarm(player.slot);
		}

		// 5. Hire early lumber workers up to target
		const targetLumberWorkers = sim.wave <= 5 ? 2 : 3;
		if (
			player.lumberWorkersCount < targetLumberWorkers &&
			player.armyValue >= 120 &&
			player.gold >= 50
		) {
			sim.hireLumberWorker(player.slot);
		}

		// 6. Upgrade existing fighters on grid
		for (let i = 0; i < player.fighters.length; i++) {
			const pf = player.fighters[i];
			if (pf.isUnderConstruction) continue;
			const curDef = LTD_FIGHTERS_MAP.get(pf.defId);
			if (!curDef || curDef.upgradesTo.length === 0) continue;
			const nextId = curDef.upgradesTo[0];
			const nextDef = LTD_FIGHTERS_MAP.get(nextId);
			if (!nextDef) continue;
			const cost =
				nextDef.upgradeCost > 0 ? nextDef.upgradeCost : Math.max(0, nextDef.cost - curDef.cost);
			const foodDelta = Math.max(0, nextDef.food - curDef.food);
			if (player.gold >= cost && player.foodUsed + foodDelta <= player.foodMax) {
				if (sim.upgradeFighter(player.slot, pf.instanceId, nextId)) {
					break;
				}
			}
		}

		// 7. Buy new fighters from available pool (preferring strong tier picks)
		const available = sim.getAvailableFightersForPlayer(player);
		const candidates = available
			.map((id) => LTD_FIGHTERS_MAP.get(id))
			.filter((d): d is NonNullable<typeof d> => Boolean(d))
			.filter((d) => d.cost <= player.gold && player.foodUsed + d.food <= player.foodMax)
			.sort((a, b) => {
				const aScore = a.cost * (PREFERRED_LINE_IDS.has(a.id) || a.isPrStrong ? 1.35 : 1);
				const bScore = b.cost * (PREFERRED_LINE_IDS.has(b.id) || b.isPrStrong ? 1.35 : 1);
				return bScore - aScore;
			});

		if (candidates.length > 0) {
			const pick = candidates[0];
			const freeSpot = this.findGridSpot(player, pick.role);
			if (freeSpot) {
				sim.buyFighter(player.slot, pick.id, freeSpot.x, freeSpot.y);
			}
		}

		// 8. Temper army after wave 8 if excess gold
		if (sim.wave >= LTD_TEMPER_UNLOCK_WAVE && player.gold >= 400) {
			sim.temperArmy(player.slot);
		}

		// 9. King Shop late game or when floating gold
		if (sim.wave >= 10 && player.gold >= 600) {
			for (const kind of ['blade', 'heart', 'shield', 'gloves', 'mask', 'chalice'] as const) {
				const nextItem = getNextKingShopItem(king, kind);
				if (nextItem && player.gold >= nextItem.goldCost) {
					if (sim.buyKingShop(player.slot, nextItem.id)) break;
				}
			}
		}

		// 10. Altar boost for Hard/Insane bots
		if (
			player.botDifficulty >= 30 &&
			sim.wave >= 2 &&
			sim.wave <= 18 &&
			player.armyValue >= sim.wave * 95
		) {
			sim.setAltarBoost(player.slot, 10, false);
		}
	}

	private findGridSpot(
		player: LtdPlayerState,
		role: 'melee' | 'ranged' | 'support'
	): { x: number; y: number } | null {
		const occupied = new Set(player.fighters.map((f) => `${f.gridX},${f.gridY}`));
		const startRow = role === 'melee' ? 1 : 9;
		const endRow = role === 'melee' ? 8 : 20;
		const colOrder = [5, 6, 4, 7, 3, 8, 2, 9, 1, 10, 0, 11];

		for (let y = startRow; y <= endRow; y++) {
			for (const x of colOrder) {
				if (x >= LTD_GRID_COLS) continue;
				if (!occupied.has(`${x},${y}`)) {
					return { x, y };
				}
			}
		}
		// Fallback any open cell
		for (let y = 0; y < 24; y++) {
			for (let x = 0; x < LTD_GRID_COLS; x++) {
				if (!occupied.has(`${x},${y}`)) {
					return { x, y };
				}
			}
		}
		return null;
	}
}
