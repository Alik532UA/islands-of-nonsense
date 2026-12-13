/**
 * Pure deterministic Mulberry32 PRNG for Legion TD simulation.
 * Never touches Math.random or Date.now.
 */
export class DeterministicRng {
	private state: number;

	constructor(seed = 1337) {
		this.state = seed >>> 0 || 1;
	}

	public getState(): number {
		return this.state >>> 0;
	}

	public setState(next: number): void {
		this.state = next >>> 0 || 1;
	}

	public next(): number {
		let t = (this.state += 0x6d2b79f5);
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}

	public nextInt(minInclusive: number, maxExclusive: number): number {
		if (maxExclusive <= minInclusive) return minInclusive;
		return minInclusive + Math.floor(this.next() * (maxExclusive - minInclusive));
	}

	public nextRange(min: number, max: number): number {
		if (max <= min) return min;
		return min + this.next() * (max - min);
	}

	public chance(probability: number): boolean {
		if (probability <= 0) return false;
		if (probability >= 1) return true;
		return this.next() < probability;
	}

	public shuffle<T>(arr: T[]): T[] {
		for (let i = arr.length - 1; i > 0; i--) {
			const j = Math.floor(this.next() * (i + 1));
			const tmp = arr[i];
			arr[i] = arr[j];
			arr[j] = tmp;
		}
		return arr;
	}
}
