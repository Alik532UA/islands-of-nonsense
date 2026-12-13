import type { Move } from '$lib/net/roomTypes';
import type { LtdSimulation } from '../engine/ltdSimulation';

export function applyLtdSimulationMove(
	sim: LtdSimulation,
	move: Move,
	uidToSlot: ReadonlyMap<string, number>
): void {
	const p = move.payload ?? {};
	const slot = uidToSlot.get(move.by) ?? p.playerSlot ?? 1;

	switch (move.type) {
		case 'LTD_PICK_BUILDER':
			if (typeof p.itemId === 'string') {
				sim.pickBuilder(slot, p.itemId);
			}
			break;

		case 'LTD_BUY_FIGHTER':
			if (typeof p.itemId === 'string' && typeof p.x === 'number' && typeof p.y === 'number') {
				sim.buyFighter(slot, p.itemId, p.x, p.y);
			}
			break;

		case 'LTD_UPGRADE_FIGHTER':
			if (typeof p.targetId === 'string' && typeof p.itemId === 'string') {
				sim.upgradeFighter(slot, p.targetId, p.itemId);
			}
			break;

		case 'LTD_SELL_FIGHTER':
			if (typeof p.targetId === 'string') {
				sim.sellFighter(slot, p.targetId);
			}
			break;

		case 'LTD_BUILD_FARM':
			sim.buildFarm(slot);
			break;

		case 'LTD_HIRE_LUMBER':
			sim.hireLumberWorker(slot);
			break;

		case 'LTD_SEND_MERC':
			if (typeof p.itemId === 'string') {
				sim.sendMercenary(slot, p.itemId);
			}
			break;

		case 'LTD_ALTAR_SET': {
			const pct = typeof p.slotIdx === 'number' ? p.slotIdx * 10 : 0;
			if (pct === 0 || pct === 10 || pct === 20 || pct === 30 || pct === 40 || pct === 50) {
				if (p.targetId === 'disable_auto') {
					sim.disableAltarAuto(slot);
				} else {
					sim.setAltarBoost(slot, pct, p.shiftKey);
				}
			}
			break;
		}

		case 'LTD_KING_SHOP_BUY':
			if (typeof p.itemId === 'string') {
				sim.buyKingShop(slot, p.itemId);
			}
			break;

		case 'LTD_KING_UPGRADE':
			if (
				p.targetId === 'hp5' ||
				p.targetId === 'hp1' ||
				p.targetId === 'darkPresence' ||
				p.targetId === 'ability1'
			) {
				sim.buyKingUpgrade(slot, p.targetId);
			}
			break;

		case 'LTD_KING_SKILL':
			if (p.targetId === 'presence' || p.targetId === 'darkForces') {
				sim.castKingSkill(slot, p.targetId);
			}
			break;

		case 'LTD_CHOOSE_REWARD':
			if (
				p.targetId === 'gold' ||
				p.targetId === 'lumber' ||
				p.targetId === 'kingHeal' ||
				p.targetId === 'gamble'
			) {
				sim.chooseWaveReward(slot, p.targetId);
			}
			break;

		case 'LTD_TEMPER_ARMY':
			sim.temperArmy(slot);
			break;

		case 'LTD_TELEPORT_BUILDER':
			if (typeof p.worldX === 'number' && typeof p.worldY === 'number') {
				sim.teleportBuilder(slot, p.worldX, p.worldY);
			}
			break;

		case 'LTD_TRANSFER_RES':
			if (
				typeof p.targetPlayerSlot === 'number' &&
				(p.targetId === 'gold' || p.targetId === 'lumber') &&
				typeof p.worldX === 'number'
			) {
				sim.transferResource(slot, p.targetPlayerSlot, p.targetId, p.worldX);
			}
			break;

		case 'LTD_HIRE_HERO':
			if (typeof p.itemId === 'string' && typeof p.x === 'number' && typeof p.y === 'number') {
				sim.hireHero(slot, p.itemId, p.x, p.y);
			}
			break;

		case 'LTD_START_WAVE':
			sim.startWaveEarly();
			break;

		case 'LTD_FINAL_DECISION':
			if (p.targetId === 'finish' || p.targetId === 'continue') {
				sim.chooseFinalSoloDecision(p.targetId);
			}
			break;

		case 'SURRENDER':
			sim.disconnectPlayer(slot);
			break;

		case 'PAUSE':
			sim.isRunning = false;
			break;

		case 'RESUME':
			sim.isRunning = true;
			break;

		default:
			break;
	}
}
