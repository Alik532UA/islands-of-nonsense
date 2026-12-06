import type { Simulation } from '$lib/engine/simulation';
import type { MatchTeam, PlayerState } from '$lib/engine/types';
import type { Move } from './roomTypes';

export interface MoveApplierContext {
	sim: Simulation;
	localTeam: MatchTeam;
	uidToSlot: ReadonlyMap<string, number>;
	getRecoveryCoordinatorUid?: () => string | null;
	onRoundOrMatchReset: () => void;
	onHeartbeat?: (move: Move) => void;
	onChecksum?: (move: Move) => void;
	onResyncRequest?: (move: Move) => void;
}

export interface ResolvedMoveActor {
	player: PlayerState;
	team: MatchTeam;
}

/**
 * Resolves the authoritative PlayerState and team for a synchronized Move.
 * Enforces slot ownership for all gameplay commands while allowing the room coordinator
 * to auto-assign `'random'` to pending AFK players when the countdown expires.
 */
export function resolveMoveActor(
	move: Move,
	sim: Simulation,
	localTeam: MatchTeam,
	uidToSlot: ReadonlyMap<string, number>,
	getRecoveryCoordinatorUid?: () => string | null
): ResolvedMoveActor {
	const p = move.payload ?? {};
	const mappedSlot = uidToSlot.get(move.by);
	const isOwnSlot = mappedSlot !== undefined && p.playerSlot === mappedSlot;
	const coordinatorUid = getRecoveryCoordinatorUid?.();
	const isCoordinator = typeof coordinatorUid === 'string' && move.by === coordinatorUid;
	const allowCoordinatorSetRace =
		move.type === 'SET_RACE' &&
		p.race === 'random' &&
		typeof p.playerSlot === 'number' &&
		(isOwnSlot || isCoordinator);

	const explicitSlot = allowCoordinatorSetRace
		? p.playerSlot
		: (mappedSlot ?? (typeof p.playerSlot === 'number' ? p.playerSlot : undefined));

	let player: PlayerState | undefined;
	if (explicitSlot !== undefined && sim.allPlayers?.length) {
		player = sim.allPlayers.find((pl) => pl.slot === explicitSlot);
	}
	if (!player) {
		const fallbackTeam = p.team === 'west' || p.team === 'east' ? p.team : localTeam;
		player = sim.players[fallbackTeam];
	}

	const team: MatchTeam =
		mappedSlot !== undefined && !allowCoordinatorSetRace
			? player.team
			: allowCoordinatorSetRace && !isOwnSlot
				? player.team
				: p.team === 'west' || p.team === 'east'
					? p.team
					: player.team;

	return { player, team };
}

/**
 * Applies a validated Move deterministically to the Simulation instance.
 */
export function applySimulationMove(move: Move, ctx: MoveApplierContext): void {
	const { sim } = ctx;
	const p = move.payload ?? {};
	const { player, team } = resolveMoveActor(
		move,
		sim,
		ctx.localTeam,
		ctx.uidToSlot,
		ctx.getRecoveryCoordinatorUid
	);

	switch (move.type) {
		case 'BUILD':
			if (
				typeof p.buildingType === 'string' &&
				typeof p.x === 'number' &&
				typeof p.y === 'number'
			) {
				sim.build(team, p.buildingType, p.x, p.y, undefined, player, Boolean(p.shiftKey));
			}
			break;

		case 'UPGRADE':
			if (typeof p.targetId === 'string' && typeof p.buildingType === 'string') {
				sim.upgradeBuilding(team, p.targetId, p.buildingType, player);
			}
			break;

		case 'SELL':
			if (typeof p.targetId === 'string') {
				sim.sellBuilding(team, p.targetId, player);
			}
			break;

		case 'REPAIR':
			if (typeof p.targetId === 'string') {
				sim.repairBuilding(team, p.targetId, player);
			}
			break;

		case 'CONTINUE_BUILD':
			if (typeof p.targetId === 'string') {
				sim.continueConstruction(team, p.targetId, player);
			}
			break;

		case 'MOVE_WORKER':
			if (typeof p.worldX === 'number' && typeof p.worldY === 'number') {
				sim.moveWorker(team, p.worldX, p.worldY, player);
			}
			break;

		case 'ORDER_WORKER_MOVE':
			if (typeof p.worldX === 'number' && typeof p.worldY === 'number') {
				if (p.targetId === 'blink') {
					sim.teleportWorker(team, p.worldX, p.worldY, player);
				} else {
					sim.orderWorkerMove(team, p.worldX, p.worldY, player);
				}
			}
			break;

		case 'USE_ABILITY':
			sim.useRaceSkill(team, player);
			break;

		case 'BUY_ITEM':
			if (typeof p.itemId === 'string') {
				sim.buyCastleItem(team, p.itemId, player);
			}
			break;

		case 'DROP_ITEM':
			if (
				typeof p.slotIdx === 'number' &&
				typeof p.worldX === 'number' &&
				typeof p.worldY === 'number'
			) {
				sim.dropWorkerItem(team, p.slotIdx, p.worldX, p.worldY, player);
			}
			break;

		case 'PICKUP_ITEM':
			if (typeof p.targetId === 'string') {
				sim.pickupGroundItem(team, p.targetId, player);
			}
			break;

		case 'TRANSFER_ITEM':
			if (typeof p.slotIdx === 'number' && typeof p.targetPlayerSlot === 'number') {
				sim.transferWorkerItem(team, p.slotIdx, p.targetPlayerSlot, player);
			}
			break;

		case 'SWAP_ITEM':
			if (typeof p.slotIdx === 'number' && typeof p.toSlotIdx === 'number') {
				sim.swapWorkerInventorySlots(team, p.slotIdx, p.toSlotIdx, player);
			}
			break;

		case 'USE_ITEM':
			if (typeof p.slotIdx === 'number') {
				sim.useWorkerItem(team, p.slotIdx, player);
			}
			break;

		case 'UPGRADE_FORGE':
			if (p.forgeType === 'attack' || p.forgeType === 'armor' || p.forgeType === 'econ') {
				sim.upgradeForge(team, p.forgeType, player);
			}
			break;

		case 'SELECT_COMMANDER':
			if (
				p.commanderId === 'random' ||
				(typeof p.commanderId === 'number' && p.commanderId >= 1 && p.commanderId <= 6)
			) {
				sim.selectPlayerCommander(team, p.commanderId, player);
			}
			break;

		case 'SET_RACE':
			if (typeof p.race === 'string' && p.race.length > 0) {
				sim.setPlayerRace(team, p.race, player);
			}
			break;

		case 'BRIDGE_REPAIR':
			sim.orderBridgeRepair(team, player);
			break;

		case 'RESCUE_STRIKE':
			sim.triggerRescueStrike(
				team,
				player,
				typeof p.worldX === 'number' ? p.worldX : undefined,
				typeof p.worldY === 'number' ? p.worldY : undefined
			);
			break;

		case 'CASTLE_SHOT':
			if (p.targetId === 'short' || p.targetId === 'long') {
				sim.fireCastleCannon(team, p.targetId, player);
			} else if (p.targetId === 'auto_short') {
				sim.setCastleCannonAutoMode(team, 'short', player);
			} else if (p.targetId === 'auto_long') {
				sim.setCastleCannonAutoMode(team, 'long', player);
			} else if (p.targetId === 'auto_off') {
				sim.setCastleCannonAutoMode(team, null, player);
			}
			break;

		case 'UPGRADE_CASTLE_CANNON':
			sim.upgradeCastleCannon(team, player);
			break;

		case 'SURRENDER':
			sim.forfeitTeam(team);
			break;

		case 'PAUSE':
			sim.isRunning = false;
			break;

		case 'RESUME':
		case 'RESYNC_RESUME':
			sim.isRunning = true;
			break;

		case 'NEXT_ROUND':
			if (typeof p.round !== 'number' || p.round === sim.round) {
				ctx.onRoundOrMatchReset();
				if (sim.matchWinner) {
					sim.startNewMatch();
				} else {
					sim.round++;
					sim.resetRound();
				}
				sim.isRunning = true;
			}
			break;

		case 'RESTART_MATCH':
			ctx.onRoundOrMatchReset();
			sim.startNewMatch();
			sim.isRunning = true;
			break;

		case 'HEARTBEAT':
			ctx.onHeartbeat?.(move);
			break;

		case 'CHECKSUM':
			ctx.onChecksum?.(move);
			break;

		case 'RESYNC_REQUEST':
			ctx.onResyncRequest?.(move);
			break;

		case 'CHAT':
		default:
			// Metadata/keepalive moves that don't alter simulation physics
			break;
	}
}
