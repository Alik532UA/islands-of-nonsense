import { describe, expect, it } from 'vitest';
import {
	getLaneOrigin,
	gridCellToWorld,
	validateAllVisualMappings,
	worldToGridCell
} from './ltdVisualRegistry';

describe('Legion TD Visual Mapping & Coordinate Projection (Phase 7)', () => {
	it('maps all 96+98 fighters, 53 builders, 10 heroes, and 35 waves without missing palettes', () => {
		const res = validateAllVisualMappings();
		expect(res.missing).toEqual([]);
		expect(res.mappedCount).toBeGreaterThanOrEqual(280);
	});

	it('round-trips grid coordinates to world coordinates accurately', () => {
		const origin = getLaneOrigin(1, 'west', 0);
		const world = gridCellToWorld(origin.x, origin.y, 5, 8);
		const back = worldToGridCell(origin.x, origin.y, world.x, world.y);
		expect(back).toEqual({ gridX: 5, gridY: 8 });
	});
});
