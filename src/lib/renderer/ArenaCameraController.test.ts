// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
	clampCameraBounds,
	clampPanCamera,
	computeZoomAtScreenPoint
} from './ArenaCameraController';

describe('ArenaCameraController', () => {
	it('centers camera on axis when viewport exceeds arena span', () => {
		const res = clampCameraBounds(100, 100, 20000, 20000, 1);
		expect(res.cameraX).toBeGreaterThan(1000);
		expect(res.cameraY).toBeGreaterThan(500);
	});

	it('clamps pan coordinates within safe arena margins', () => {
		const clamped = clampPanCamera(-500, -200);
		expect(clamped).toEqual({ cameraX: 100, cameraY: 100 });
	});

	it('preserves world anchor under pointer when zooming in and clamps zoom bounds', () => {
		const next = computeZoomAtScreenPoint({
			cameraX: 1200,
			cameraY: 900,
			zoom: 1,
			minZoom: 0.2,
			maxZoom: 2.0,
			targetZoom: 1.5,
			screenX: 600,
			screenY: 400,
			screenW: 1200,
			screenH: 800
		});
		expect(next.zoom).toBe(1.5);
		expect(next.cameraX).toBe(1200);
		expect(next.cameraY).toBe(900);

		const maxClamped = computeZoomAtScreenPoint({
			cameraX: 1200,
			cameraY: 900,
			zoom: 1,
			minZoom: 0.2,
			maxZoom: 2.0,
			targetZoom: 10,
			screenX: 700,
			screenY: 500,
			screenW: 1200,
			screenH: 800
		});
		expect(maxClamped.zoom).toBe(2.0);
	});
});
