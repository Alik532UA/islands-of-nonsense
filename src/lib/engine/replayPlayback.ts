import type { Simulation } from './simulation';
import type { ReplayAction } from './replaySerializer';

/**
 * Applies a single recorded ReplayAction to a target Simulation instance.
 */
export function applyReplayActionToSim(targetSim: Simulation, action: ReplayAction): void {
	const { team, actionType, payload } = action;
	const player =
		typeof payload.playerSlot === 'number'
			? targetSim.allPlayers.find((p) => p.slot === payload.playerSlot)
			: undefined;

	switch (actionType) {
		case 'BUILD':
			if (payload.buildingType && payload.x !== undefined && payload.y !== undefined) {
				targetSim.build(team, payload.buildingType, payload.x, payload.y, 'top', player);
			}
			break;
		case 'UPGRADE':
			if (payload.targetId && payload.buildingType) {
				targetSim.upgradeBuilding(team, payload.targetId, payload.buildingType, player);
			}
			break;
		case 'SELL':
			if (payload.targetId) {
				targetSim.sellBuilding(team, payload.targetId, player);
			}
			break;
		case 'REPAIR':
			if (payload.targetId) {
				targetSim.repairBuilding(team, payload.targetId, player);
			}
			break;
		case 'USE_ABILITY':
			targetSim.useRaceSkill(team, player);
			break;
		case 'UPGRADE_FORGE':
			if (payload.forgeType) {
				targetSim.upgradeForge(team, payload.forgeType, player);
			}
			break;
		case 'BUY_ITEM':
			if (payload.itemId) {
				targetSim.buyCastleItem(team, payload.itemId, player);
			}
			break;
		case 'SELECT_COMMANDER':
			if (payload.commanderId !== undefined) {
				targetSim.selectPlayerCommander(team, payload.commanderId, player);
			}
			break;
		case 'RESCUE_STRIKE':
			targetSim.triggerRescueStrike(team, player, payload.worldX, payload.worldY);
			break;
		case 'CASTLE_SHOT':
			if (payload.mode) {
				targetSim.fireCastleCannon(team, payload.mode, player);
			}
			break;
		case 'UPGRADE_CASTLE_CANNON':
			targetSim.upgradeCastleCannon(team, player);
			break;
		case 'BRIDGE_REPAIR':
			targetSim.orderBridgeRepair(team, player);
			break;
	}
}
