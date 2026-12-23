import { expect, it, vi } from 'vitest';

const day = Date.parse('2026-12-24T00:00:00Z');
const HOUR = 3_600_000;
const rows = [
	{ key: 'today', at: day + 12 * HOUR },
	{ key: 'after_midnight', at: day + 25 * HOUR },
	{ key: 'day_before', at: day - 20 * HOUR },
	{ key: 'days_later', at: day + 80 * HOUR }
];

vi.mock('./firebase', () => ({ connect: async () => ({ uid: 'me', db: {} }) }));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path: string) => path,
	query: (path: string) => path,
	orderByChild: () => ({}),
	limitToLast: () => ({}),
	get: async () => ({
		exists: () => true,
		forEach: (visit: (child: { key: string; val: () => unknown }) => void) =>
			rows.forEach(({ key, at }) => visit({ key, val: () => ({ name: key, score: 1, at }) }))
	})
}));

import { fetchDailyBoard } from './dailyChallenge';

it('drops results sent before or long after the day of the challenge', async () => {
	const board = await fetchDailyBoard('2026-12-24');
	expect(board.map((row) => row.uid)).toEqual(['after_midnight', 'today']);
});
