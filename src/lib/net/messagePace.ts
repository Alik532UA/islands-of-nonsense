/** The rules accept one chat message, DM or inbox item per 800 ms from an account. */
export const MESSAGE_GAP_MS = 1000;

let queue: Promise<unknown> = Promise.resolve();
let lastSentAt = -Infinity;

/** Runs the writes one by one with the pause the rules ask for, so quick invites all arrive. */
export function inMessageTurn<T>(write: () => Promise<T>): Promise<T> {
	const turn = queue.then(async () => {
		const wait = lastSentAt + MESSAGE_GAP_MS - performance.now();
		if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
		try {
			return await write();
		} finally {
			lastSentAt = performance.now();
		}
	});
	queue = turn.catch(() => {});
	return turn;
}
