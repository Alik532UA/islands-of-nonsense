import { getSlotKey, getSlotNumber } from '$lib/net/onlineMatchSetup';
import type { Member, RoomSlotKey, RoomSlotSetting } from '$lib/net/roomTypes';

/**
 * Maps each room slot number (1..14) to its current occupant, placing
 * unassigned players into the first open slot of their chosen team.
 */
export function computeSlotOccupants(
	members: Member[],
	roomSlots: Record<RoomSlotKey, RoomSlotSetting>
): Map<number, Member> {
	const map = new Map<number, Member>();
	const players = members.filter((m) => m.role === 'player').sort((a, b) => a.order - b.order);
	const unassigned: Member[] = [];
	for (const m of players) {
		if (typeof m.slot === 'number' && !map.has(m.slot)) {
			map.set(m.slot, m);
		} else {
			unassigned.push(m);
		}
	}
	for (const m of unassigned) {
		const team: 'west' | 'east' = m.team === 'east' ? 'east' : 'west';
		for (let i = 1; i <= 7; i++) {
			const sn = getSlotNumber(team, i);
			if (!map.has(sn) && roomSlots[getSlotKey(team, i)].kind === 'open') {
				map.set(sn, m);
				break;
			}
		}
	}
	return map;
}

/**
 * Counts active player/bot slots per team across West and East rosters.
 */
export function computeTeamActiveCounts(
	slotOccupants: Map<number, Member>,
	roomSlots: Record<RoomSlotKey, RoomSlotSetting>
): { west: number; east: number } {
	let west = 0;
	let east = 0;
	for (const team of ['west', 'east'] as const) {
		for (let i = 1; i <= 7; i++) {
			const sn = getSlotNumber(team, i);
			const cfg = roomSlots[getSlotKey(team, i)];
			if (slotOccupants.has(sn) || cfg.kind === 'bot') {
				if (team === 'west') west++;
				else east++;
			}
		}
	}
	return { west, east };
}
