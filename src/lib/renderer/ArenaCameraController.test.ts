// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	clampCameraBounds,
	clampPanCamera,
	computePinchGestureCamera,
	computeTouchDragPan,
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

	it('computes 1-finger touch drag pan scaled by zoom and clamps safely', () => {
		expect(
			computeTouchDragPan({
				startCamX: 1200,
				startCamY: 900,
				deltaScreenX: 100,
				deltaScreenY: -50,
				zoom: 0.5
			})
		).toEqual({ cameraX: 1000, cameraY: 1000 });
	});

	it('computes 2-finger pinch zoom anchored at midpoint and guards degenerate distance', () => {
		const zoomed = computePinchGestureCamera({
			cameraX: 1500,
			cameraY: 1000,
			zoom: 1,
			startZoom: 1,
			startDist: 100,
			currentDist: 150,
			minZoom: 0.2,
			maxZoom: 2.0,
			midScreenX: 600,
			midScreenY: 400,
			screenW: 1200,
			screenH: 800
		});
		expect(zoomed.zoom).toBe(1.5);
		expect(zoomed.cameraX).toBe(1500);
		expect(zoomed.cameraY).toBe(1000);

		const unchanged = computePinchGestureCamera({
			cameraX: 1500,
			cameraY: 1000,
			zoom: 1,
			startZoom: 1,
			startDist: 0,
			currentDist: 50,
			minZoom: 0.2,
			maxZoom: 2.0,
			midScreenX: 600,
			midScreenY: 400,
			screenW: 1200,
			screenH: 800
		});
		expect(unchanged).toEqual({ cameraX: 1500, cameraY: 1000, zoom: 1 });
	});

	it('wires touchAction=none and touch pan/pinch handlers in ArenaRenderer', () => {
		const source = readFileSync(
			resolve(process.cwd(), 'src/lib/renderer/ArenaRenderer.ts'),
			'utf8'
		);
		expect(source).toContain("canvas.style.touchAction = 'none'");
		expect(source).toMatch(/canvas\.addEventListener\(\s*'touchstart'/);
		expect(source).toMatch(/canvas\.addEventListener\(\s*'touchmove'/);
		expect(source).toMatch(/canvas\.addEventListener\(\s*'touchend'/);
	});
});
