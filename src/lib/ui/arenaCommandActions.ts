import type { Simulation } from '$lib/engine/simulation';
import type { MatchTeam, PlayerState } from '$lib/engine/types';
import type { SelectedEntity } from '$lib/renderer/ArenaRenderer';

export interface ControllabilityScope {
	localTeam: MatchTeam;
	onlineLocalSlot: number;
	isOnline: boolean;
	isOnlineSpectator: boolean;
	isBotVsBot: boolean;
	isSpectatorView: boolean;
}

/**
 * Finds a player by slot only if the current viewer is permitted to inspect or control that slot.
 */
export function getControllablePlayerBySlot(
	sim: Simulation,
	slot: number | null | undefined,
	scope: Omit<ControllabilityScope, 'isOnlineSpectator'>
): PlayerState | null {
	if (slot == null) return null;
	const list = sim.allPlayers?.length ? sim.allPlayers : [sim.players.west, sim.players.east];
	const found = list.find((p) => p.slot === slot);
	if (!found) return null;
	if (scope.isBotVsBot || scope.isSpectatorView) return found;
	if (scope.isOnline) return found.slot === scope.onlineLocalSlot ? found : null;
	if (found.team === scope.localTeam) return found;
	return null;
}

/**
 * Resolves the active PlayerState for HUD controls, commands, and worker actions.
 */
export function resolveControlledPlayer(
	sim: Simulation,
	selectedEntity: SelectedEntity,
	controlledPlayerSlot: number,
	scope: ControllabilityScope
): PlayerState {
	if (scope.isOnline && !scope.isOnlineSpectator) {
		return (
			sim.allPlayers?.find((p) => p.slot === scope.onlineLocalSlot) ??
			(scope.localTeam === 'east' ? sim.players.east : sim.players.west)
		);
	}
	if (selectedEntity?.type === 'worker' && selectedEntity.playerSlot != null) {
		const match = getControllablePlayerBySlot(sim, selectedEntity.playerSlot, scope);
		if (match) return match;
	}
	const fromSlot = getControllablePlayerBySlot(sim, controlledPlayerSlot, scope);
	if (fromSlot) return fromSlot;
	return scope.localTeam === 'east' ? sim.players.east : sim.players.west;
}

/**
 * Computes the set of player slots controllable in the renderer (`null` means unrestricted spectator/bot-vs-bot view).
 */
export function computeControllableSlots(
	sim: Simulation,
	scope: Omit<ControllabilityScope, 'isOnlineSpectator'>
): Set<number> | null {
	if (scope.isBotVsBot || scope.isSpectatorView) return null;
	if (scope.isOnline) return new Set([scope.onlineLocalSlot]);
	return new Set(
		(sim.allPlayers?.length ? sim.allPlayers : [sim.players.west, sim.players.east])
			.filter((p) => p.team === scope.localTeam && typeof p.slot === 'number')
			.map((p) => p.slot as number)
	);
}

/**
 * Resolves team and authoritative owner PlayerState for a placed building action (upgrade/sell/continue).
 */
export function resolveBuildingOwner(
	sim: Simulation,
	instanceId: string,
	controlledPlayer: PlayerState,
	scope: Omit<ControllabilityScope, 'isOnlineSpectator'>
): { team: MatchTeam; owner: PlayerState } {
	const bld = sim.buildings.find((b) => b.instanceId === instanceId);
	const team = bld?.team ?? controlledPlayer.team;
	const owner =
		(bld?.playerSlot ? getControllablePlayerBySlot(sim, bld.playerSlot, scope) : null) ??
		(controlledPlayer.team === team ? controlledPlayer : sim.players[team]);
	return { team, owner };
}

export interface EntitySelectionResolution {
	selectedPlacedBuildingId: string | null;
	selectedUnitId: string | null;
	clearSelectedBuildingId: boolean;
	nextControlledPlayerSlot: number | null;
	unitVoiceDefId: string | null;
	workerVoiceRace: string | null;
}

/**
 * Computes state and audio side-effects when a canvas entity is selected.
 */
export function resolveEntitySelection(
	entity: SelectedEntity,
	sim: Simulation,
	controlledPlayer: PlayerState,
	scope: Omit<ControllabilityScope, 'isOnlineSpectator'>
): EntitySelectionResolution {
	if (entity?.type === 'building') {
		let nextControlledPlayerSlot: number | null = null;
		if (scope.isBotVsBot || scope.isSpectatorView) {
			const b = sim.buildings.find((bld) => bld.instanceId === entity.instanceId);
			if (b) {
				nextControlledPlayerSlot =
					b.playerSlot ?? sim.players[b.team].slot ?? (b.team === 'east' ? 2 : 1);
			}
		}
		return {
			selectedPlacedBuildingId: entity.instanceId,
			selectedUnitId: null,
			clearSelectedBuildingId: true,
			nextControlledPlayerSlot,
			unitVoiceDefId: null,
			workerVoiceRace: null
		};
	}

	if (entity?.type === 'unit') {
		const selectedUnit = sim.units.find((u) => u.instanceId === entity.instanceId);
		return {
			selectedPlacedBuildingId: null,
			selectedUnitId: entity.instanceId,
			clearSelectedBuildingId: true,
			nextControlledPlayerSlot: null,
			unitVoiceDefId: selectedUnit ? selectedUnit.defId : null,
			workerVoiceRace: null
		};
	}

	if (entity?.type === 'worker') {
		const controllable =
			entity.playerSlot != null ? getControllablePlayerBySlot(sim, entity.playerSlot, scope) : null;
		const workerOwner = controllable ?? controlledPlayer;
		return {
			selectedPlacedBuildingId: null,
			selectedUnitId: null,
			clearSelectedBuildingId: false,
			nextControlledPlayerSlot: controllable ? (entity.playerSlot ?? null) : null,
			unitVoiceDefId: null,
			workerVoiceRace: workerOwner.race
		};
	}

	if (entity?.type === 'castle') {
		return {
			selectedPlacedBuildingId: null,
			selectedUnitId: null,
			clearSelectedBuildingId: false,
			nextControlledPlayerSlot:
				scope.isBotVsBot || scope.isSpectatorView
					? (sim.players[entity.team].slot ?? (entity.team === 'east' ? 2 : 1))
					: null,
			unitVoiceDefId: null,
			workerVoiceRace: null
		};
	}

	return {
		selectedPlacedBuildingId: null,
		selectedUnitId: null,
		clearSelectedBuildingId: false,
		nextControlledPlayerSlot: null,
		unitVoiceDefId: null,
		workerVoiceRace: null
	};
}

/**
 * Computes world coordinates for floating toast placement after copying an entity diagnostic log.
 */
export function resolveEntityLogAnchor(
	sim: Simulation,
	selectedEntity: SelectedEntity,
	selectedPlacedBuildingId: string | null,
	selectedUnitId: string | null,
	cameraX: number,
	cameraY: number,
	controlledPlayer: PlayerState,
	scope: Omit<ControllabilityScope, 'isOnlineSpectator'>
): { x: number; y: number } {
	if (selectedUnitId || selectedEntity?.type === 'unit') {
		const targetUnitId =
			selectedUnitId || (selectedEntity?.type === 'unit' ? selectedEntity.instanceId : '');
		const unit = sim.units.find((x) => x.instanceId === targetUnitId);
		if (unit) return { x: unit.x, y: unit.y - 35 };
	} else if (selectedPlacedBuildingId || selectedEntity?.type === 'building') {
		const targetBldId =
			selectedPlacedBuildingId ||
			(selectedEntity?.type === 'building' ? selectedEntity.instanceId : '');
		const bld = sim.buildings.find((x) => x.instanceId === targetBldId);
		if (bld) return { x: bld.x + 32, y: bld.y - 20 };
	} else if (selectedEntity?.type === 'worker') {
		const targetPlayer =
			getControllablePlayerBySlot(sim, selectedEntity.playerSlot, scope) ?? controlledPlayer;
		if (targetPlayer?.worker) {
			return { x: targetPlayer.worker.x, y: targetPlayer.worker.y - 30 };
		}
	} else if (selectedEntity?.type === 'castle') {
		const castle = sim.castles[selectedEntity.team];
		if (castle) return { x: castle.x, y: castle.y - 80 };
	}
	return { x: cameraX, y: cameraY - 40 };
}

/**
 * Copies diagnostic text to clipboard with legacy textarea fallback.
 */
export function copyDiagnosticText(text: string, onCopied?: () => void): void {
	const fallbackCopy = () => {
		if (typeof document === 'undefined') return;
		const textarea = document.createElement('textarea');
		textarea.value = text;
		document.body.appendChild(textarea);
		textarea.select();
		document.execCommand('copy');
		document.body.removeChild(textarea);
		onCopied?.();
	};

	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		void navigator.clipboard
			.writeText(text)
			.then(() => onCopied?.())
			.catch(() => fallbackCopy());
		return;
	}
	fallbackCopy();
}
