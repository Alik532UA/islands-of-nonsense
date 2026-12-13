import { CELL_SIZE } from '../engine/constants';
import type { Building, Castle, MatchTeam, PlayerState, Unit } from '../engine/types';
import type { SelectedEntity } from './entityRenderer';

export interface ArenaHitTestParams {
	world: { x: number; y: number };
	activeTeam: MatchTeam;
	enableFog: boolean;
	isPointRevealed: (team: MatchTeam, x: number, y: number) => boolean;
	players: PlayerState[];
	units: Unit[];
	buildings: Building[];
	castles: { west: Castle; east: Castle };
}

/**
 * Resolves the topmost clickable entity at `world` in WC3 priority order:
 * worker > alive unit > placed building (2x2 footprint) > castle > null.
 */
export function pickClickedArenaEntity(params: ArenaHitTestParams): SelectedEntity {
	const { world, activeTeam, enableFog, isPointRevealed } = params;

	// Workers (within 34px)
	let closestWorkerSlot: number | null = null;
	let closestWorkerDist = Infinity;
	for (const p of params.players) {
		const w = p?.worker;
		if (!w) continue;
		if (enableFog && p.team !== activeTeam && !isPointRevealed(activeTeam, w.x, w.y)) {
			continue;
		}
		const wDist = Math.hypot(world.x - w.x, world.y - w.y);
		if (wDist <= 34 && wDist < closestWorkerDist) {
			closestWorkerDist = wDist;
			closestWorkerSlot = p.slot ?? (p.team === 'west' ? 1 : 2);
		}
	}
	if (closestWorkerSlot !== null) {
		return { type: 'worker', playerSlot: closestWorkerSlot };
	}

	// Units
	let closestUnit: Unit | null = null;
	let closestUnitDist = Infinity;
	for (const u of params.units) {
		if (u.state === 'DEAD') continue;
		if (enableFog && u.team !== activeTeam && !isPointRevealed(activeTeam, u.x, u.y)) {
			continue;
		}
		const dist = Math.hypot(world.x - u.x, world.y - u.y);
		const hitRadius = Math.max(u.size * 2.2, 38);
		if (dist <= hitRadius && dist < closestUnitDist) {
			closestUnitDist = dist;
			closestUnit = u;
		}
	}
	if (closestUnit) {
		return { type: 'unit', instanceId: closestUnit.instanceId };
	}

	// Placed buildings (2x2 footprint)
	for (const b of params.buildings) {
		if (
			enableFog &&
			b.team !== activeTeam &&
			!isPointRevealed(activeTeam, b.x + CELL_SIZE / 2, b.y + CELL_SIZE / 2)
		) {
			continue;
		}
		if (
			world.x >= b.x &&
			world.x <= b.x + CELL_SIZE &&
			world.y >= b.y &&
			world.y <= b.y + CELL_SIZE
		) {
			return { type: 'building', instanceId: b.instanceId };
		}
	}

	// Castles
	if (Math.hypot(world.x - params.castles.west.x, world.y - params.castles.west.y) <= 150) {
		return { type: 'castle', team: 'west' };
	}
	if (Math.hypot(world.x - params.castles.east.x, world.y - params.castles.east.y) <= 150) {
		return { type: 'castle', team: 'east' };
	}

	return null;
}
