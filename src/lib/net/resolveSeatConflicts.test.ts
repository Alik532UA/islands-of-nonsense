import { describe, expect, it } from 'vitest';
import { normalizeRoomSlots, resolveSeatConflicts } from './onlineMatchSetup';

const seat = (uid: string, order: number, slot: number) => ({
	uid,
	order,
	slot,
	role: 'player' as const,
	team: slot % 2 === 0 ? ('east' as const) : ('west' as const)
});

/** Only the listed seats are open. */
const room = (...open: string[]) => {
	const slots = normalizeRoomSlots({});
	for (const [key, slot] of Object.entries(slots)) {
		slot.kind = open.includes(key) ? 'open' : 'closed';
	}
	return { slots };
};

describe('resolveSeatConflicts', () => {
	it('is empty when everybody has a seat of their own', () => {
		const members = [seat('a', 1, 1), seat('b', 2, 2)];
		expect(resolveSeatConflicts(members, room('west_1', 'east_1')).size).toBe(0);
	});

	it('moves the later of two players who took one seat at the same moment', () => {
		const members = [seat('host', 1, 1), seat('c', 2, 2), seat('b', 2, 2)];
		const moves = resolveSeatConflicts(members, room('west_1', 'east_1', 'east_2'));
		expect([...moves]).toEqual([['c', { team: 'east', slot: 4 }]]);
	});

	it('gives several losers different seats, whatever order the list came in', () => {
		const members = [seat('d', 2, 2), seat('b', 2, 2), seat('c', 2, 2), seat('host', 1, 1)];
		const config = room('west_1', 'west_2', 'east_1', 'east_2');
		const moves = resolveSeatConflicts(members, config);
		expect(moves.get('c')).toEqual({ team: 'east', slot: 4 });
		expect(moves.get('d')).toEqual({ team: 'west', slot: 3 });
		expect([...resolveSeatConflicts([...members].reverse(), config)]).toEqual([...moves]);
	});

	it('says there is no seat when the last one was taken twice', () => {
		const members = [seat('host', 1, 1), seat('b', 2, 2), seat('c', 2, 2)];
		expect([...resolveSeatConflicts(members, room('west_1', 'east_1'))]).toEqual([['c', null]]);
	});
});
