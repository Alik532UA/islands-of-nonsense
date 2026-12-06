import type { Unit, Team, Lane } from './types';

/**
 * High-performance Spatial Hash Grid for 2D entity lookups.
 * Uses integer keys and flat array buckets to eliminate GC churn and string allocations.
 * Allows O(1) query of nearby enemy and ally units instead of O(N^2) loops.
 */
export class SpatialHashGrid {
	private cellSize: number;
	private cells = new Map<number, Unit[]>();

	constructor(cellSize = 80) {
		this.cellSize = cellSize;
	}

	private cellCoord(value: number): number {
		return Math.floor(value / this.cellSize) + 1000;
	}

	private cellKey(cx: number, cy: number): number {
		return (cy << 14) | (cx & 0x3fff);
	}

	private getKey(x: number, y: number): number {
		return this.cellKey(this.cellCoord(x), this.cellCoord(y));
	}

	public clear(): void {
		this.cells.clear();
	}

	public insert(unit: Unit): void {
		const key = this.getKey(unit.x, unit.y);
		let cell = this.cells.get(key);
		if (!cell) {
			cell = [];
			this.cells.set(key, cell);
		}
		cell.push(unit);
	}

	public queryRadius(x: number, y: number, radius: number, filter?: (u: Unit) => boolean): Unit[] {
		const results: Unit[] = [];
		const r2 = radius * radius;

		const minX = this.cellCoord(x - radius);
		const maxX = this.cellCoord(x + radius);
		const minY = this.cellCoord(y - radius);
		const maxY = this.cellCoord(y + radius);

		for (let cx = minX; cx <= maxX; cx++) {
			for (let cy = minY; cy <= maxY; cy++) {
				const cell = this.cells.get(this.cellKey(cx, cy));
				if (!cell) continue;

				for (let i = 0; i < cell.length; i++) {
					const unit = cell[i];
					if (unit.state === 'DYING' || unit.state === 'DEAD') continue;
					const dx = unit.x - x;
					const dy = unit.y - y;
					if (dx * dx + dy * dy <= r2) {
						if (!filter || filter(unit)) {
							results.push(unit);
						}
					}
				}
			}
		}

		return results;
	}

	/**
	 * Finds closest enemy unit in radius using a zero-allocation cell scan.
	 * IMPORTANT: If myLane is provided, units on other lanes are STRICTLY IGNORED!
	 */
	public findClosestEnemy(
		x: number,
		y: number,
		radius: number,
		myTeam: Team,
		myLane?: Lane,
		canHitAir = false
	): Unit | null {
		const r2 = radius * radius;
		const minX = this.cellCoord(x - radius);
		const maxX = this.cellCoord(x + radius);
		const minY = this.cellCoord(y - radius);
		const maxY = this.cellCoord(y + radius);

		let closest: Unit | null = null;
		let closestDistSq = Infinity;

		for (let cx = minX; cx <= maxX; cx++) {
			for (let cy = minY; cy <= maxY; cy++) {
				const cell = this.cells.get(this.cellKey(cx, cy));
				if (!cell) continue;

				for (let i = 0; i < cell.length; i++) {
					const u = cell[i];
					if (u.state === 'DYING' || u.state === 'DEAD') continue;
					if (u.team === myTeam) continue;
					if (myLane && u.lane !== myLane) continue;
					if (u.flying && !canHitAir) continue;

					const dx = u.x - x;
					const dy = u.y - y;
					const distSq = dx * dx + dy * dy;
					if (distSq <= r2 && distSq < closestDistSq) {
						closestDistSq = distSq;
						closest = u;
					}
				}
			}
		}

		return closest;
	}
}
