import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inMessageTurn, MESSAGE_GAP_MS } from './messagePace';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('message pace', () => {
	it('spaces quick writes and goes on after a refused one', async () => {
		const sentAt: number[] = [];
		const start = performance.now();
		const write = (fail = false) =>
			inMessageTurn(async () => {
				sentAt.push(performance.now() - start);
				if (fail) throw new Error('PERMISSION_DENIED');
			});
		const all = Promise.allSettled([write(), write(true), write()]);
		await vi.runAllTimersAsync();
		expect((await all).map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
		expect(sentAt[1] - sentAt[0]).toBeGreaterThanOrEqual(MESSAGE_GAP_MS);
		expect(sentAt[2] - sentAt[1]).toBeGreaterThanOrEqual(MESSAGE_GAP_MS);
	});
});
