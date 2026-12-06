const MAX_CHECKPOINT_HISTORY = 40;

export interface PendingRemoteChecksum {
	peerUid: string;
	checksum: string;
}

export class ChecksumTracker {
	private checkpoints = new Map<number, string>();
	private rawCheckpoints = new Map<number, string>();
	private pending = new Map<number, PendingRemoteChecksum[]>();
	private votes = new Map<number, Map<string, string>>();

	recordVote(tick: number, uid: string, checksum: string): string[] {
		const tickVotes = this.votes.get(tick) ?? new Map<string, string>();
		tickVotes.set(uid, checksum);
		this.votes.set(tick, tickVotes);
		this.trim(this.votes);

		const groups = new Map<string, string[]>();
		for (const [playerUid, sum] of tickVotes) {
			const group = groups.get(sum) ?? [];
			group.push(playerUid);
			groups.set(sum, group);
		}
		const ordered = [...groups.values()].sort((a, b) => b.length - a.length);
		if (ordered.length <= 1) return [];
		const largest = ordered[0] ?? [];
		const runnerUp = ordered[1] ?? [];
		return largest.length > runnerUp.length ? ordered.slice(1).flat() : [...tickVotes.keys()];
	}

	recordCheckpoint(tick: number, checksum: string, raw: string): void {
		this.checkpoints.set(tick, checksum);
		this.rawCheckpoints.set(tick, raw);
		this.trim(this.checkpoints);
		this.trim(this.rawCheckpoints);
	}

	getCheckpoint(tick: number): string | undefined {
		return this.checkpoints.get(tick);
	}

	getRaw(tick: number): string | undefined {
		return this.rawCheckpoints.get(tick);
	}

	/**
	 * Returns true when at least two distinct participants in `expectedUids`
	 * have recorded an identical checksum vote for `tick`.
	 */
	hasConsensus(tick: number, expectedUids: Iterable<string>): boolean {
		const tickVotes = this.votes.get(tick);
		if (!tickVotes) return false;
		const uids = [...expectedUids];
		if (uids.length < 2) return false;
		let agreedChecksum: string | null = null;
		for (const uid of uids) {
			const vote = tickVotes.get(uid);
			if (!vote) return false;
			if (agreedChecksum === null) {
				agreedChecksum = vote;
			} else if (vote !== agreedChecksum) {
				return false;
			}
		}
		return agreedChecksum !== null;
	}

	takePending(tick: number): PendingRemoteChecksum[] {
		const pending = this.pending.get(tick) ?? [];
		this.pending.delete(tick);
		return pending;
	}

	queuePending(tick: number, entry: PendingRemoteChecksum): void {
		const entries = this.pending.get(tick) ?? [];
		entries.push(entry);
		this.pending.set(tick, entries);
		this.trim(this.pending);
	}

	reset(): void {
		this.checkpoints.clear();
		this.rawCheckpoints.clear();
		this.pending.clear();
		this.votes.clear();
	}

	private trim<T>(entries: Map<number, T>): void {
		while (entries.size > MAX_CHECKPOINT_HISTORY) {
			const oldestTick = entries.keys().next().value;
			if (oldestTick === undefined) return;
			entries.delete(oldestTick);
		}
	}
}
