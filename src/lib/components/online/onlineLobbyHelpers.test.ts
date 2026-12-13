// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { computeSlotOccupants, computeTeamActiveCounts } from './onlineLobbyHelpers';
import { normalizeRoomSlots } from '$lib/net/onlineMatchSetup';
import type { Member } from '$lib/net/roomTypes';

function makeMember(partial: Partial<Member> & Pick<Member, 'uid' | 'name'>): Member {
	return {
		role: 'player',
		team: 'west',
		order: 1,
		ready: false,
		...partial
	};
}

describe('onlineLobbyHelpers', () => {
	it('maps assigned and unassigned players into open slots and counts active teams including bots', () => {
		const roomSlots = normalizeRoomSlots(undefined);
		roomSlots.east_2 = { kind: 'bot', botDifficulty: 15 };
		const members: Member[] = [
			makeMember({ uid: 'u1', name: 'Alice', team: 'west', slot: 1, order: 1 }),
			makeMember({ uid: 'u2', name: 'Bob', team: 'east', order: 2 }),
			makeMember({ uid: 's1', name: 'Watcher', role: 'spectator', order: 3 })
		];

		const occupants = computeSlotOccupants(members, roomSlots);
		expect(occupants.get(1)?.uid).toBe('u1');
		expect(occupants.get(2)?.uid).toBe('u2');

		const counts = computeTeamActiveCounts(occupants, roomSlots);
		expect(counts).toEqual({ west: 1, east: 2 });
	});
});
