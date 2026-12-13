import { ARENA_HEIGHT, ARENA_WIDTH } from '../engine/constants';

/**
 * Pure camera clamping and zoom-at-point math shared by {@link ArenaRenderer}.
 */
export function clampCameraBounds(
	x: number,
	y: number,
	screenW: number,
	screenH: number,
	zoom: number,
	arenaW = ARENA_WIDTH,
	arenaH = ARENA_HEIGHT
): { cameraX: number; cameraY: number } {
	const halfW = screenW / (2 * zoom);
	const halfH = screenH / (2 * zoom);
	const cameraX = 2 * halfW >= arenaW ? arenaW / 2 : Math.max(halfW, Math.min(arenaW - halfW, x));
	const cameraY = 2 * halfH >= arenaH ? arenaH / 2 : Math.max(halfH, Math.min(arenaH - halfH, y));
	return { cameraX, cameraY };
}

export function clampPanCamera(
	x: number,
	y: number,
	arenaW = ARENA_WIDTH,
	arenaH = ARENA_HEIGHT
): { cameraX: number; cameraY: number } {
	return {
		cameraX: Math.max(100, Math.min(arenaW - 100, x)),
		cameraY: Math.max(100, Math.min(arenaH - 100, y))
	};
}

export interface ZoomAtPointParams {
	cameraX: number;
	cameraY: number;
	zoom: number;
	minZoom: number;
	maxZoom: number;
	targetZoom: number;
	screenX: number;
	screenY: number;
	screenW: number;
	screenH: number;
}

export function computeZoomAtScreenPoint(params: ZoomAtPointParams): {
	cameraX: number;
	cameraY: number;
	zoom: number;
} {
	const beforeX = (params.screenX - params.screenW / 2) / params.zoom + params.cameraX;
	const beforeY = (params.screenY - params.screenH / 2) / params.zoom + params.cameraY;
	const zoom = Math.max(params.minZoom, Math.min(params.maxZoom, params.targetZoom));
	const rawX = beforeX - (params.screenX - params.screenW / 2) / zoom;
	const rawY = beforeY - (params.screenY - params.screenH / 2) / zoom;
	const clamped = clampPanCamera(rawX, rawY);
	return { ...clamped, zoom };
}

export function computeTouchDragPan(params: {
	startCamX: number;
	startCamY: number;
	deltaScreenX: number;
	deltaScreenY: number;
	zoom: number;
}): { cameraX: number; cameraY: number } {
	const safeZoom = Math.max(0.05, params.zoom);
	return clampPanCamera(
		params.startCamX - params.deltaScreenX / safeZoom,
		params.startCamY - params.deltaScreenY / safeZoom
	);
}

export function computePinchGestureCamera(params: {
	cameraX: number;
	cameraY: number;
	zoom: number;
	startZoom: number;
	startDist: number;
	currentDist: number;
	minZoom: number;
	maxZoom: number;
	midScreenX: number;
	midScreenY: number;
	screenW: number;
	screenH: number;
}): { cameraX: number; cameraY: number; zoom: number } {
	if (params.startDist <= 1 || params.currentDist <= 0) {
		return { cameraX: params.cameraX, cameraY: params.cameraY, zoom: params.zoom };
	}
	const targetZoom = params.startZoom * (params.currentDist / params.startDist);
	return computeZoomAtScreenPoint({
		cameraX: params.cameraX,
		cameraY: params.cameraY,
		zoom: params.zoom,
		minZoom: params.minZoom,
		maxZoom: params.maxZoom,
		targetZoom,
		screenX: params.midScreenX,
		screenY: params.midScreenY,
		screenW: params.screenW,
		screenH: params.screenH
	});
}
