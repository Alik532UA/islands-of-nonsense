import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics } from 'pixi.js';
import {
	LTD_ARENA_HEIGHT,
	LTD_ARENA_WIDTH,
	LTD_GRID_COLS,
	LTD_GRID_ROWS,
	LTD_GRID_STEP,
	LTD_LANE_BUILD_HEIGHT,
	LTD_LANE_WIDTH
} from '../constants';
import { LTD_BUILDERS_MAP, LTD_FIGHTERS_MAP, LTD_HEROES_MAP } from '../data/ltdData';
import type { LtdCombatant, LtdCombatVisualEvent, LtdPlayerState } from '../types';
import type { LtdSimulation } from '../engine/ltdSimulation';
import type { AttackType, MatchTeam } from '$lib/engine/types';
import { ci, el, ln, pg, rc, rr } from '$lib/renderer/gfx';
import { drawUnitSilhouette } from '$lib/renderer/unitModels';
import { drawRaceWorkerModel } from '$lib/renderer/workerModels';
import { stepSmoothCameraPan, type CameraPanInput } from '$lib/renderer/cameraPan';
import {
	getArenaCenterWorldPos,
	getKingWorldPos,
	getLaneOrigin,
	gridCellToWorld,
	LTD_ARENA_ORIGIN_X,
	LTD_WORLD_HEIGHT,
	LTD_WORLD_WIDTH,
	resolveUnitVisualArchetype,
	worldToGridCell
} from './ltdVisualRegistry';

export interface LtdRendererOptions {
	canvas: HTMLCanvasElement;
	sim: LtdSimulation;
	getLocalSlot: () => number;
	getSelectedFighterDefId: () => string | null;
	getIsTeleportTargeting: () => boolean;
	onGridClick: (gridX: number, gridY: number) => void;
	onSelectPlacedFighter: (instanceId: string | null) => void;
	onTeleportClick: (localX: number, localY: number) => void;
	onCancelSelection?: () => void;
	onAltarClick?: () => void;
	onKingShopClick?: () => void;
}

const STONE_COLORS = [0x92785c, 0x806950, 0x9c8366, 0x765f47, 0xa48d70];

interface VisualProjectile {
	startX: number;
	startY: number;
	targetX: number;
	targetY: number;
	progress: number;
	duration: number;
	attackType: AttackType;
	side: MatchTeam | 'neutral';
}

interface VisualSlash {
	x: number;
	y: number;
	toX: number;
	toY: number;
	timer: number;
	maxTimer: number;
	color: number;
}

interface VisualLightning {
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	timer: number;
	maxTimer: number;
}

interface VisualDeath {
	x: number;
	y: number;
	timer: number;
	maxTimer: number;
	colorHex: number;
}

function lerp(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}
function hash2d(x: number, y: number, seed: number): number {
	const v = Math.sin(x * 12.9898 + y * 78.233 + seed * 137.5) * 43758.5453;
	return v - Math.floor(v);
}

export class LtdArenaRenderer {
	private app: Application;
	private worldContainer = new Container();
	private waterLayer = new Graphics();
	private terrainLayer = new Graphics();
	private gridLayer = new Graphics();
	private unitsLayer = new Graphics();
	private vfxLayer = new Graphics();

	public sim: LtdSimulation;
	public cameraX = 600;
	public cameraY = 900;
	public zoom = 0.72;
	public minZoom = 0.25;
	public maxZoom = 1.85;

	private opts: LtdRendererOptions;
	private isDragging = false;
	private dragStartX = 0;
	private dragStartY = 0;
	private camStartX = 0;
	private camStartY = 0;
	private hasDragged = false;
	private destroyed = false;
	private lastFrameTime = 0;
	private hoveredCell: { gridX: number; gridY: number } | null = null;
	private lastGridSignature = '';
	private selectedInstanceId: string | null = null;
	private keyPan: CameraPanInput = { left: false, right: false, up: false, down: false };
	private camVelX = 0;
	private camVelY = 0;
	private projectiles: VisualProjectile[] = [];
	private slashes: VisualSlash[] = [];
	private lightnings: VisualLightning[] = [];
	private deaths: VisualDeath[] = [];
	private boundPointerMove: ((e: PointerEvent) => void) | null = null;
	private boundPointerUp: ((e: PointerEvent) => void) | null = null;
	private boundKeyDown: ((e: KeyboardEvent) => void) | null = null;
	private boundKeyUp: ((e: KeyboardEvent) => void) | null = null;

	constructor(opts: LtdRendererOptions) {
		this.opts = opts;
		this.sim = opts.sim;
		this.app = new Application();
		void this.initPixi();
	}

	private async initPixi(): Promise<void> {
		await this.app.init({
			canvas: this.opts.canvas,
			resizeTo: this.opts.canvas.parentElement ?? window,
			backgroundColor: 0x012e4a,
			antialias: true,
			resolution: Math.min(2, window.devicePixelRatio || 1),
			autoDensity: true
		});
		if (this.destroyed) {
			this.app.destroy();
			return;
		}
		this.worldContainer.addChild(
			this.waterLayer,
			this.terrainLayer,
			this.gridLayer,
			this.unitsLayer,
			this.vfxLayer
		);
		this.app.stage.addChild(this.worldContainer);
		this.drawStaticTerrain();
		this.focusLocalLane();
		this.bindInput();
		this.lastFrameTime = performance.now();
		this.app.ticker.add(() => this.renderFrame());
	}

	public setSimulation(sim: LtdSimulation): void {
		this.sim = sim;
		this.projectiles = [];
		this.slashes = [];
		this.lightnings = [];
		this.deaths = [];
		this.drawStaticTerrain();
		this.focusLocalLane();
	}

	public setSelectedInstanceId(id: string | null): void {
		this.selectedInstanceId = id;
	}

	public setCamera(worldX: number, worldY: number, newZoom?: number): void {
		this.cameraX = Math.max(0, Math.min(LTD_WORLD_WIDTH, worldX));
		this.cameraY = Math.max(0, Math.min(LTD_WORLD_HEIGHT, worldY));
		if (typeof newZoom === 'number') {
			this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, newZoom));
		}
	}

	private getTeamLaneCount(team: 'west' | 'east'): number {
		return Math.max(1, this.sim.allPlayers.filter((p) => p.team === team).length);
	}

	public focusLocalLane(): void {
		const slot = this.opts.getLocalSlot();
		const player = this.sim.getPlayerBySlot(slot) ?? this.sim.allPlayers[0];
		if (!player) return;
		const teamMembers = this.sim.allPlayers.filter((p) => p.team === player.team);
		const idxOnTeam = Math.max(0, teamMembers.indexOf(player));
		const origin = getLaneOrigin(player.laneId, player.team, idxOnTeam);
		this.cameraX = origin.x + origin.w / 2;
		this.cameraY = origin.y + LTD_LANE_BUILD_HEIGHT * 0.56;
	}

	public focusArena(): void {
		const center = getArenaCenterWorldPos();
		this.cameraX = center.x;
		this.cameraY = center.y;
	}

	public focusKing(team: 'west' | 'east'): void {
		const kp = getKingWorldPos(team, this.getTeamLaneCount(team));
		this.cameraX = kp.x;
		this.cameraY = kp.y - 120;
	}

	public setZoomLevel(zoomPercent50to450: number): void {
		const clamped = Math.max(50, Math.min(450, zoomPercent50to450));
		this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, 180 / clamped));
	}

	private screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
		const rect = this.opts.canvas.getBoundingClientRect();
		const sx = clientX - rect.left - rect.width / 2;
		const sy = clientY - rect.top - rect.height / 2;
		return {
			x: this.cameraX + sx / this.zoom,
			y: this.cameraY + sy / this.zoom
		};
	}

	private getLocalOrigin(): {
		x: number;
		y: number;
		w: number;
		h: number;
		player: LtdPlayerState;
	} | null {
		const player = this.sim.getPlayerBySlot(this.opts.getLocalSlot());
		if (!player) return null;
		const teamMembers = this.sim.allPlayers.filter((p) => p.team === player.team);
		const idx = Math.max(0, teamMembers.indexOf(player));
		return { ...getLaneOrigin(player.laneId, player.team, idx), player };
	}

	private bindInput(): void {
		const canvas = this.opts.canvas;
		canvas.addEventListener('pointerdown', (e) => {
			this.hasDragged = false;
			this.dragStartX = e.clientX;
			this.dragStartY = e.clientY;
			this.camStartX = this.cameraX;
			this.camStartY = this.cameraY;
			if (e.button === 1 || e.button === 2 || !this.opts.getSelectedFighterDefId()) {
				this.isDragging = true;
			} else {
				this.isDragging = false;
			}
		});

		this.boundPointerMove = (e: PointerEvent) => {
			if (this.isDragging) {
				const dx = e.clientX - this.dragStartX;
				const dy = e.clientY - this.dragStartY;
				if (Math.hypot(dx, dy) > 6) this.hasDragged = true;
				this.cameraX = Math.max(0, Math.min(LTD_WORLD_WIDTH, this.camStartX - dx / this.zoom));
				this.cameraY = Math.max(0, Math.min(LTD_WORLD_HEIGHT, this.camStartY - dy / this.zoom));
				return;
			}
			if (e.target === canvas && this.opts.getSelectedFighterDefId()) {
				const loc = this.getLocalOrigin();
				if (loc) {
					const world = this.screenToWorld(e.clientX, e.clientY);
					this.hoveredCell = worldToGridCell(loc.x, loc.y, world.x, world.y);
				}
			} else {
				this.hoveredCell = null;
			}
		};
		window.addEventListener('pointermove', this.boundPointerMove);

		this.boundPointerUp = (e: PointerEvent) => {
			const wasDrag = this.hasDragged;
			this.isDragging = false;
			if (wasDrag) return;
			if (e.target !== canvas) return;
			if (e.button === 2) {
				this.selectedInstanceId = null;
				this.opts.onCancelSelection?.();
				return;
			}
			if (e.button !== 0) return;

			const world = this.screenToWorld(e.clientX, e.clientY);
			const loc = this.getLocalOrigin();
			if (!loc) return;
			const { player } = loc;

			// Altar pad click
			const altarX = loc.x + loc.w - 80;
			const altarY = loc.y + 110;
			if (Math.hypot(world.x - altarX, world.y - altarY) < 52) {
				this.opts.onAltarClick?.();
				return;
			}

			// King Shop stand click
			const kingPos = getKingWorldPos(player.team, this.getTeamLaneCount(player.team));
			if (Math.hypot(world.x - (kingPos.x + 155), world.y - (kingPos.y + 10)) < 64) {
				this.opts.onKingShopClick?.();
				return;
			}

			if (this.opts.getIsTeleportTargeting()) {
				this.opts.onTeleportClick(world.x - loc.x, world.y - loc.y);
				return;
			}

			const cell = worldToGridCell(loc.x, loc.y, world.x, world.y);
			if (!cell) {
				this.selectedInstanceId = null;
				this.opts.onSelectPlacedFighter(null);
				return;
			}

			const existing = player.fighters.find(
				(f) => f.gridX === cell.gridX && f.gridY === cell.gridY
			);
			if (existing) {
				this.selectedInstanceId = existing.instanceId;
				this.opts.onSelectPlacedFighter(existing.instanceId);
				return;
			}
			if (this.opts.getSelectedFighterDefId()) {
				this.opts.onGridClick(cell.gridX, cell.gridY);
			}
		};
		window.addEventListener('pointerup', this.boundPointerUp);

		canvas.addEventListener(
			'wheel',
			(e) => {
				e.preventDefault();
				const rect = canvas.getBoundingClientRect();
				const sx = e.clientX - rect.left - rect.width / 2;
				const sy = e.clientY - rect.top - rect.height / 2;
				const worldBeforeX = this.cameraX + sx / this.zoom;
				const worldBeforeY = this.cameraY + sy / this.zoom;

				const factor = e.deltaY < 0 ? 1.13 : 0.885;
				this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));

				this.cameraX = Math.max(0, Math.min(LTD_WORLD_WIDTH, worldBeforeX - sx / this.zoom));
				this.cameraY = Math.max(0, Math.min(LTD_WORLD_HEIGHT, worldBeforeY - sy / this.zoom));
			},
			{ passive: false }
		);

		this.boundKeyDown = (e: KeyboardEvent) => {
			if (
				e.target instanceof HTMLInputElement ||
				e.target instanceof HTMLTextAreaElement ||
				e.target instanceof HTMLSelectElement
			) {
				return;
			}
			if (e.key === 'ArrowLeft') this.keyPan.left = true;
			else if (e.key === 'ArrowRight') this.keyPan.right = true;
			else if (e.key === 'ArrowUp') this.keyPan.up = true;
			else if (e.key === 'ArrowDown') this.keyPan.down = true;
		};
		this.boundKeyUp = (e: KeyboardEvent) => {
			if (e.key === 'ArrowLeft') this.keyPan.left = false;
			else if (e.key === 'ArrowRight') this.keyPan.right = false;
			else if (e.key === 'ArrowUp') this.keyPan.up = false;
			else if (e.key === 'ArrowDown') this.keyPan.down = false;
		};
		window.addEventListener('keydown', this.boundKeyDown);
		window.addEventListener('keyup', this.boundKeyUp);
	}

	private drawCobbleRoad(
		g: Graphics,
		x1: number,
		y1: number,
		x2: number,
		y2: number,
		width: number,
		seed: number
	): void {
		const dx = x2 - x1;
		const dy = y2 - y1;
		const dist = Math.max(1, Math.hypot(dx, dy));
		const nx = -dy / dist;
		const ny = dx / dist;
		const hw = width / 2;

		// Earth border under cobblestone
		ln(g, [x1, y1, x2, y2], 0x3e2d1e, width + 14, 0.9);
		ln(g, [x1, y1, x2, y2], 0x5c4632, width, 0.95);

		const step = 32;
		const steps = Math.max(2, Math.floor(dist / step));
		for (let i = 0; i <= steps; i++) {
			const t = i / steps;
			const cx = x1 + dx * t;
			const cy = y1 + dy * t;
			for (let lat = -hw + 14; lat <= hw - 14; lat += 26) {
				const r = hash2d(i, lat, seed);
				const sx = cx + nx * lat + (r - 0.5) * 8;
				const sy = cy + ny * lat + (hash2d(lat, i, seed + 5) - 0.5) * 8;
				const col = STONE_COLORS[Math.floor(r * STONE_COLORS.length)] ?? STONE_COLORS[0];
				el(g, sx, sy, 11 + r * 4, 8 + r * 3, col, { color: 0x3b2f23, width: 1.5 }, 0.9);
			}
		}
	}

	private drawOrganicIsland(
		g: Graphics,
		cx: number,
		cy: number,
		rx: number,
		ry: number,
		seed: number,
		theme: 'meadow' | 'arena' | 'sanctuary' = 'meadow'
	): void {
		const pts: number[] = [];
		const n = 72;
		for (let i = 0; i < n; i++) {
			const a = (i / n) * Math.PI * 2;
			const wobble =
				1 +
				Math.sin(a * 4 + seed) * 0.045 +
				Math.cos(a * 7 + seed * 1.4) * 0.025 +
				Math.sin(a * 11 + seed * 0.7) * 0.015;
			pts.push(cx + Math.cos(a) * rx * wobble, cy + Math.sin(a) * ry * wobble);
		}
		const shift = (ox: number, oy: number) =>
			pts.map((v, idx) => (idx % 2 === 0 ? v + ox : v + oy));

		// Water drop shadow, foam surf, cliff edge, lush grass surface
		pg(g, shift(22, 32), 0x000000, undefined, 0.42);
		pg(g, shift(0, 6), undefined, { color: 0xe0f2fe, width: 7, alpha: 0.75 });
		pg(g, shift(0, 20), 0x5c4033, { color: 0x3e2723, width: 4 });

		const topColor = theme === 'arena' ? 0x1f5523 : theme === 'sanctuary' ? 0x2a661b : 0x275d16;
		const innerColor = theme === 'arena' ? 0x2d6b2f : theme === 'sanctuary' ? 0x377e24 : 0x33771d;
		pg(g, pts, topColor, { color: 0x1a420e, width: 5 });

		// Organic lighter clearing patches
		for (let k = 0; k < 4; k++) {
			const ox = (hash2d(k, 1, seed) - 0.5) * rx * 0.9;
			const oy = (hash2d(k, 2, seed) - 0.5) * ry * 0.9;
			el(g, cx + ox, cy + oy, rx * 0.34, ry * 0.24, innerColor, undefined, 0.35);
		}
	}

	private drawFairytaleProps(
		g: Graphics,
		ox: number,
		oy: number,
		w: number,
		h: number,
		seed: number
	): void {
		// Grass tufts & wildflowers scattered outside main path
		for (let x = ox + 35; x < ox + w - 35; x += 55) {
			for (let y = oy + 60; y < oy + h - 40; y += 65) {
				const r1 = hash2d(x, y, seed);
				if (r1 < 0.35) continue;
				const px = x + (r1 - 0.5) * 28;
				const py = y + (hash2d(y, x, seed + 3) - 0.5) * 28;
				const bladeCol = r1 > 0.72 ? 0x5ebd37 : 0x469c28;
				ln(g, [px, py, px - 3, py - 7], bladeCol, 1.8, 0.75);
				ln(g, [px + 3, py, px + 5, py - 6], bladeCol, 1.6, 0.7);
				if (r1 > 0.88) {
					ci(g, px + 1, py - 8, 2.5, r1 > 0.94 ? 0xfef08a : 0xf9a8d4, undefined, 0.9);
				}
			}
		}

		// Decorative mushrooms, crystals & torches along lane borders
		const sideSpots = [
			[ox + 34, oy + 220],
			[ox + w - 34, oy + 320],
			[ox + 32, oy + 680],
			[ox + w - 32, oy + 860],
			[ox + 38, oy + 1180],
			[ox + w - 38, oy + 1240]
		];
		sideSpots.forEach(([sx, sy], i) => {
			const r = hash2d(sx, sy, seed + i);
			if (r < 0.45) {
				// Fairytale Mushroom
				rc(g, sx - 3, sy, 6, 8, 0xfef3c7);
				el(g, sx, sy - 2, 10, 6, i % 2 === 0 ? 0xdc2626 : 0x7c3aed, {
					color: 0x0f172a,
					width: 1.5
				});
				ci(g, sx - 3, sy - 3, 1.5, 0xfef9c3);
				ci(g, sx + 3, sy - 2, 1.2, 0xfef9c3);
			} else if (r < 0.75) {
				// Glowing Crystal Cluster
				pg(g, [sx - 7, sy + 5, sx - 2, sy - 11, sx + 4, sy + 5], 0x38bdf8, {
					color: 0xe0f2fe,
					width: 1.2
				});
				pg(g, [sx + 1, sy + 5, sx + 6, sy - 6, sx + 10, sy + 5], 0x0284c7);
			} else {
				// Brazier Torch
				ci(g, sx, sy, 9, 0x334155, { color: 0x0f172a, width: 2 });
				ci(g, sx, sy - 2, 6, 0xf97316);
				ci(g, sx, sy - 3, 3.2, 0xfef08a);
			}
		});
	}

	private drawStaticTerrain(): void {
		const g = this.terrainLayer;
		g.clear();

		// Living Ocean backdrop matching Castle Fight (#012e4a)
		rc(g, -1200, -1200, LTD_WORLD_WIDTH + 2400, LTD_WORLD_HEIGHT + 2400, 0x012e4a);

		// Draw West & East sides: Bridges + King Sanctuary Islands + Lane Islands
		for (const team of ['west', 'east'] as const) {
			const laneCount = this.getTeamLaneCount(team);
			const kp = getKingWorldPos(team, laneCount);

			// First draw stone bridges connecting each lane to the King Sanctuary
			for (let idx = 0; idx < laneCount; idx++) {
				const o = getLaneOrigin(idx + 1, team, idx);
				this.drawCobbleRoad(
					g,
					o.x + o.w / 2,
					o.y + LTD_LANE_BUILD_HEIGHT + 120,
					kp.x,
					kp.y - 20,
					94,
					idx * 31 + (team === 'west' ? 11 : 73)
				);
			}

			// Team King Sanctuary Island & Cobblestone Citadel Plaza
			const sanctuaryRx = Math.max(360, laneCount * 220);
			this.drawOrganicIsland(
				g,
				kp.x,
				kp.y + 10,
				sanctuaryRx,
				210,
				team === 'west' ? 911 : 1823,
				'sanctuary'
			);
			// Castle Stone Plaza
			ci(g, kp.x, kp.y, 138, 0x7a6348, { color: 0x3f3224, width: 4 });
			ci(g, kp.x, kp.y, 108, 0x92785c, { color: 0x4a3b2c, width: 2 });

			// King Shop Pavilion stand beside King
			const shopX = kp.x + 155;
			const shopY = kp.y + 10;
			el(g, shopX, shopY + 22, 42, 16, 0x000000, undefined, 0.38);
			rr(g, shopX - 34, shopY - 26, 68, 52, 8, 0x78350f, { color: 0xfbbf24, width: 2.5 });
			pg(g, [shopX - 38, shopY - 12, shopX, shopY - 40, shopX + 38, shopY - 12], 0xb45309, {
				color: 0xfde047,
				width: 2
			});
			ci(g, shopX, shopY + 4, 9, 0xfacc15, { color: 0x713f12, width: 1.5 });

			// Draw each player's lush Lane Island
			for (let idx = 0; idx < laneCount; idx++) {
				const o = getLaneOrigin(idx + 1, team, idx);
				const cx = o.x + o.w / 2;
				const cy = o.y + o.h / 2;
				this.drawOrganicIsland(
					g,
					cx,
					cy,
					o.w * 0.54,
					o.h * 0.52,
					1337 + idx * 199 + (team === 'east' ? 5000 : 0),
					'meadow'
				);
				this.drawFairytaleProps(g, o.x, o.y, o.w, o.h, 77 + idx * 17);

				// Main central lane road from Wave Spawn Gate down to southern lane exit
				this.drawCobbleRoad(
					g,
					cx,
					o.y + 90,
					cx,
					o.y + LTD_LANE_BUILD_HEIGHT + 160,
					112,
					idx + (team === 'west' ? 1 : 9)
				);

				// Northern Wave Spawn Portal Circle
				ci(g, cx, o.y + 92, 54, 0x334155, { color: 0x94a3b8, width: 3 });
				ci(g, cx, o.y + 92, 34, 0x1e1b4b, { color: 0x38bdf8, width: 2 });

				// Wave Altar arcane pedestal (top-right of lane)
				const ax = o.x + o.w - 80;
				const ay = o.y + 110;
				el(g, ax, ay + 16, 36, 14, 0x000000, undefined, 0.35);
				ci(g, ax, ay, 34, 0x312e81, { color: 0xa78bfa, width: 3 });
				ci(g, ax, ay, 21, 0x4c1d95, { color: 0xddd6fe, width: 1.5 });
				ci(g, ax, ay, 8, 0x38bdf8);
			}
		}

		// Central Colosseum Arena Island (1v1, Pairs, Raid Boss, Finals)
		const arenaCenter = getArenaCenterWorldPos();
		this.drawOrganicIsland(
			g,
			arenaCenter.x,
			arenaCenter.y,
			LTD_ARENA_WIDTH * 0.54,
			LTD_ARENA_HEIGHT * 0.53,
			4242,
			'arena'
		);
		this.drawFairytaleProps(
			g,
			LTD_ARENA_ORIGIN_X + 40,
			280,
			LTD_ARENA_WIDTH - 80,
			LTD_ARENA_HEIGHT - 60,
			4242
		);
		// Colosseum Stone Combat Floor Ring
		el(g, arenaCenter.x, arenaCenter.y, LTD_ARENA_WIDTH * 0.42, LTD_ARENA_HEIGHT * 0.4, 0x5c4632, {
			color: 0x3b2f23,
			width: 5
		});
		el(g, arenaCenter.x, arenaCenter.y, LTD_ARENA_WIDTH * 0.38, LTD_ARENA_HEIGHT * 0.36, 0x765f47, {
			color: 0x9c8366,
			width: 2
		});
		// Arena mid rune line
		ln(
			g,
			[
				arenaCenter.x - LTD_ARENA_WIDTH * 0.37,
				arenaCenter.y,
				arenaCenter.x + LTD_ARENA_WIDTH * 0.37,
				arenaCenter.y
			],
			0x38bdf8,
			4,
			0.45
		);
		ci(g, arenaCenter.x, arenaCenter.y, 64, 0x1e293b, { color: 0x38bdf8, width: 3 }, 0.65);
	}

	private drawDynamicWater(timeSec: number): void {
		const g = this.waterLayer;
		g.clear();
		const swellDrift = (timeSec * 14) % 240;
		for (let y = -480 + swellDrift; y < LTD_WORLD_HEIGHT + 480; y += 240) {
			const bright = Math.floor((y - swellDrift) / 240) % 2 === 0;
			rc(g, -600, y, LTD_WORLD_WIDTH + 1200, 110, bright ? 0x013858 : 0x012e4a, undefined, 0.55);
		}
		// Central ocean straits shimmers
		const drift = (timeSec * 42) % 160;
		for (const straitX of [LTD_ARENA_ORIGIN_X - 210, LTD_ARENA_ORIGIN_X + LTD_ARENA_WIDTH + 210]) {
			for (let ry = 100 + drift; ry < LTD_WORLD_HEIGHT - 100; ry += 110) {
				const off = Math.sin(ry * 0.015 + timeSec * 1.2) * 22;
				el(g, straitX + off, ry, 55, 6, 0x38bdf8, undefined, 0.28);
			}
		}
	}

	private isInView(wx: number, wy: number, pad = 160): boolean {
		const sw = this.app.screen?.width || 1280;
		const sh = this.app.screen?.height || 720;
		const halfW = sw / (2 * Math.max(0.2, this.zoom)) + pad;
		const halfH = sh / (2 * Math.max(0.2, this.zoom)) + pad;
		return Math.abs(wx - this.cameraX) <= halfW && Math.abs(wy - this.cameraY) <= halfH;
	}

	private renderFrame(): void {
		if (this.destroyed) return;
		const now = performance.now();
		const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
		this.lastFrameTime = now;
		const timeSec = now / 1000;

		if (!this.isDragging) {
			const edgeInput: CameraPanInput = { left: false, right: false, up: false, down: false };
			const nextCam = stepSmoothCameraPan(
				{ x: this.cameraX, y: this.cameraY, vx: this.camVelX, vy: this.camVelY },
				this.keyPan,
				edgeInput,
				this.zoom,
				dt
			);
			this.cameraX = Math.max(0, Math.min(LTD_WORLD_WIDTH, nextCam.x));
			this.cameraY = Math.max(0, Math.min(LTD_WORLD_HEIGHT, nextCam.y));
			this.camVelX = nextCam.vx;
			this.camVelY = nextCam.vy;
		} else {
			this.camVelX = 0;
			this.camVelY = 0;
		}

		this.drawDynamicWater(timeSec);

		const w = this.app.screen.width;
		const h = this.app.screen.height;
		this.worldContainer.position.set(
			w / 2 - this.cameraX * this.zoom,
			h / 2 - this.cameraY * this.zoom
		);
		this.worldContainer.scale.set(this.zoom);

		this.drawInteractiveGrid();
		this.drainCombatVisuals();
		this.drawUnitsAndKings(timeSec, dt);
	}

	private drawInteractiveGrid(): void {
		const loc = this.getLocalOrigin();
		if (!loc) {
			this.gridLayer.clear();
			this.lastGridSignature = '';
			return;
		}
		const localPlayer = loc.player;
		const isPlacing = Boolean(this.opts.getSelectedFighterDefId());
		const showGrid =
			isPlacing || this.sim.phase === 'PREP_INITIAL' || this.sim.phase === 'EVENT_PREP';
		const sig = showGrid
			? `${localPlayer.slot}:${isPlacing ? 1 : 0}:${this.hoveredCell?.gridX ?? -1},${this.hoveredCell?.gridY ?? -1}:${localPlayer.fighters.length}:${this.sim.phase}`
			: 'hidden';
		if (sig === this.lastGridSignature) return;
		this.lastGridSignature = sig;

		const g = this.gridLayer;
		g.clear();
		if (!showGrid) return;

		const gridLeft = loc.x + (LTD_LANE_WIDTH - LTD_GRID_COLS * LTD_GRID_STEP) / 2;
		const gridTop = loc.y + 180;

		for (let gx = 0; gx < LTD_GRID_COLS; gx++) {
			for (let gy = 0; gy < LTD_GRID_ROWS; gy++) {
				const occupied = localPlayer.fighters.some((f) => f.gridX === gx && f.gridY === gy);
				const isHovered =
					isPlacing &&
					this.hoveredCell !== null &&
					this.hoveredCell.gridX === gx &&
					this.hoveredCell.gridY === gy;

				const cx = gridLeft + gx * LTD_GRID_STEP + 2;
				const cy = gridTop + gy * LTD_GRID_STEP + 2;
				const size = LTD_GRID_STEP - 4;

				if (isHovered) {
					rc(
						g,
						cx,
						cy,
						size,
						size,
						occupied ? 0xef4444 : 0x22c55e,
						{ color: occupied ? 0xfca5a5 : 0xfde047, width: 2.5 },
						0.45
					);
				} else if (isPlacing || !occupied) {
					rc(
						g,
						cx,
						cy,
						size,
						size,
						occupied ? 0x991b1b : 0x166534,
						{
							color: occupied ? 0xf87171 : 0xa3e635,
							width: 1,
							alpha: isPlacing ? 0.45 : 0.2
						},
						isPlacing ? 0.22 : 0.08
					);
				}
			}
		}
	}

	private ingestVisualEvent(ev: LtdCombatVisualEvent, ox: number, oy: number, ySign: 1 | -1): void {
		const x1 = ox + ev.fromX;
		const y1 = oy + ySign * ev.fromY;
		const x2 = ox + ev.toX;
		const y2 = oy + ySign * ev.toY;
		if (!this.isInView(x1, y1, 320) && !this.isInView(x2, y2, 320)) return;

		if (ev.kind === 'projectile') {
			if (this.projectiles.length < 180) {
				const dist = Math.hypot(x2 - x1, y2 - y1);
				this.projectiles.push({
					startX: x1,
					startY: y1,
					targetX: x2,
					targetY: y2,
					progress: 0,
					duration: Math.max(0.14, Math.min(0.38, dist / 950)),
					attackType: ev.attackType ?? 'pierce',
					side: ev.side ?? 'west'
				});
			}
		} else if (ev.kind === 'slash') {
			if (this.slashes.length < 120) {
				this.slashes.push({
					x: x1,
					y: y1,
					toX: x2,
					toY: y2,
					timer: 0.2,
					maxTimer: 0.2,
					color: ev.side === 'west' ? 0xbae6fd : 0xfda4af
				});
			}
		} else if (ev.kind === 'lightning') {
			if (this.lightnings.length < 60) {
				this.lightnings.push({ x1, y1, x2, y2, timer: 0.22, maxTimer: 0.22 });
			}
		} else if (ev.kind === 'death') {
			if (this.deaths.length < 140) {
				this.deaths.push({
					x: x1,
					y: y1,
					timer: 0.55,
					maxTimer: 0.55,
					colorHex: ev.side === 'west' ? 0x38bdf8 : 0xfb7185
				});
			}
		}
	}

	private drainCombatVisuals(): void {
		if (this.sim.phase === 'WAVE_ACTIVE') {
			for (const runtime of this.sim.laneSessions.values()) {
				const events = runtime.session.drainVisualEvents();
				if (events.length === 0) continue;
				const owner = this.sim.getPlayerBySlot(runtime.ownerSlot);
				if (!owner) continue;
				const teamMembers = this.sim.allPlayers.filter((m) => m.team === owner.team);
				const idx = Math.max(0, teamMembers.indexOf(owner));
				const origin = getLaneOrigin(owner.laneId, owner.team, idx);
				const laneCenterX = origin.x + origin.w / 2;
				const laneRefY = origin.y + 180;
				for (const ev of events) {
					this.ingestVisualEvent(ev, laneCenterX, laneRefY, -1);
				}
			}
		}
		if (this.sim.activeArenaSession) {
			const events = this.sim.activeArenaSession.drainVisualEvents();
			if (events.length > 0) {
				const center = getArenaCenterWorldPos();
				for (const ev of events) {
					this.ingestVisualEvent(ev, center.x, center.y, 1);
				}
			}
		}
	}

	private stepAndDrawVisualEffects(vfx: Graphics, dt: number, timeSec: number): void {
		const simDt = dt * Math.max(0.5, this.sim.speed);

		// 1. Collapsing bodies & rising spirit wisps on death
		for (let i = this.deaths.length - 1; i >= 0; i--) {
			const d = this.deaths[i];
			d.timer -= simDt;
			if (d.timer <= 0) {
				this.deaths.splice(i, 1);
				continue;
			}
			const ratio = Math.max(0, Math.min(1, d.timer / d.maxTimer));
			const prog = 1 - ratio;
			el(
				vfx,
				d.x,
				d.y + 4 + prog * 3,
				12 + prog * 5,
				Math.max(2, 7 * ratio),
				d.colorHex,
				undefined,
				ratio * 0.55
			);
			ci(
				vfx,
				d.x,
				d.y - 6 - prog * 24,
				Math.max(1.5, 4.5 * ratio),
				0xe2e8f0,
				undefined,
				ratio * 0.8
			);
		}

		// 2. Melee slash arcs
		for (let i = this.slashes.length - 1; i >= 0; i--) {
			const s = this.slashes[i];
			s.timer -= simDt;
			if (s.timer <= 0) {
				this.slashes.splice(i, 1);
				continue;
			}
			const alpha = Math.max(0, s.timer / s.maxTimer);
			const ang = Math.atan2(s.toY - s.y, s.toX - s.x);
			const mx = (s.x + s.toX) * 0.5;
			const my = (s.y + s.toY) * 0.5;
			vfx.beginPath();
			vfx.arc(mx, my, 16, ang - 0.85, ang + 0.85);
			vfx.stroke({ color: s.color, width: 3.2, alpha: alpha * 0.9 });
		}

		// 3. Flying projectiles (arrows, magic orbs, siege cannonballs)
		for (let i = this.projectiles.length - 1; i >= 0; i--) {
			const p = this.projectiles[i];
			p.progress += simDt / p.duration;
			if (p.progress >= 1) {
				ci(
					vfx,
					p.targetX,
					p.targetY,
					10,
					p.attackType === 'magic' ? 0xc084fc : 0xfef08a,
					undefined,
					0.45
				);
				this.projectiles.splice(i, 1);
				continue;
			}
			const t = p.progress;
			const arc = p.attackType === 'siege' ? 42 : p.attackType === 'pierce' ? 18 : 10;
			const z = 4 * arc * t * (1 - t);
			const px = lerp(p.startX, p.targetX, t);
			const py = lerp(p.startY, p.targetY, t) - z;
			el(vfx, px, py + z + 3, 4, 2, 0x000000, undefined, 0.3);

			if (p.attackType === 'magic') {
				ci(vfx, px, py, 8, 0xa855f7, undefined, 0.32);
				ci(vfx, px, py, 4.5, 0xe9d5ff);
				ci(
					vfx,
					px + Math.cos(timeSec * 18) * 5,
					py + Math.sin(timeSec * 18) * 5,
					1.8,
					0xffffff,
					undefined,
					0.85
				);
			} else if (p.attackType === 'siege') {
				ci(vfx, px, py, 6, 0x334155, { color: 0xf97316, width: 1.5 });
				ci(vfx, px, py, 2.5, 0xf97316);
			} else {
				const ang = Math.atan2(p.targetY - p.startY, p.targetX - p.startX);
				ln(
					vfx,
					[
						px - Math.cos(ang) * 7,
						py - Math.sin(ang) * 7,
						px + Math.cos(ang) * 7,
						py + Math.sin(ang) * 7
					],
					p.side === 'west' ? 0xfef08a : 0xfca5a5,
					2.2,
					0.95
				);
			}
		}

		// 4. Chain lightning arcs
		for (let i = this.lightnings.length - 1; i >= 0; i--) {
			const l = this.lightnings[i];
			l.timer -= simDt;
			if (l.timer <= 0) {
				this.lightnings.splice(i, 1);
				continue;
			}
			const alpha = Math.max(0, l.timer / l.maxTimer);
			const mx = (l.x1 + l.x2) * 0.5 + Math.sin(timeSec * 45 + i) * 14;
			const my = (l.y1 + l.y2) * 0.5 + Math.cos(timeSec * 45 + i) * 14;
			ln(vfx, [l.x1, l.y1, mx, my, l.x2, l.y2], 0x38bdf8, 3, alpha);
			ln(vfx, [l.x1, l.y1, mx, my, l.x2, l.y2], 0xe0f2fe, 1.4, alpha);
		}
	}

	private drawUnitsAndKings(timeSec: number, dt: number): void {
		const g = this.unitsLayer;
		const vfx = this.vfxLayer;
		g.clear();
		vfx.clear();
		const alpha = this.sim.getInterpolationAlpha();

		// 1. Draw Builders (animated race worker model) & Placed Base Fighters
		for (const p of this.sim.allPlayers) {
			if (p.eliminated || p.disconnected) continue;
			const teamMembers = this.sim.allPlayers.filter((m) => m.team === p.team);
			const idx = Math.max(0, teamMembers.indexOf(p));
			const origin = getLaneOrigin(p.laneId, p.team, idx);

			// Ambient animated portal & altar shimmer
			const portalX = origin.x + origin.w / 2;
			const portalY = origin.y + 92;
			if (this.isInView(portalX, portalY, 120)) {
				const pPulse = 28 + Math.sin(timeSec * 3.5 + p.slot) * 4;
				ci(vfx, portalX, portalY, pPulse, undefined, { color: 0x38bdf8, width: 2, alpha: 0.45 });
			}
			const altarX = origin.x + origin.w - 80;
			const altarY = origin.y + 110;
			if (this.isInView(altarX, altarY, 120)) {
				const aPulse = 22 + Math.sin(timeSec * 4 + p.slot) * 3;
				ci(vfx, altarX, altarY, aPulse, undefined, {
					color: p.altar.nextBoostPct > 0 ? 0xfacc15 : 0xa78bfa,
					width: 2,
					alpha: 0.55
				});
			}

			// Interpolated Builder position at 60 FPS
			const bx = origin.x + lerp(p.prevBuilderPos?.x ?? p.builderPos.x, p.builderPos.x, alpha);
			const by = origin.y + lerp(p.prevBuilderPos?.y ?? p.builderPos.y, p.builderPos.y, alpha);
			const targetPf = p.builderTargetFighterId
				? p.fighters.find((f) => f.instanceId === p.builderTargetFighterId)
				: undefined;
			if (targetPf) {
				const sitePos = gridCellToWorld(origin.x, origin.y, targetPf.gridX, targetPf.gridY);
				if (p.builderState === 'moving') {
					ln(vfx, [bx, by, sitePos.x, sitePos.y], 0xfde047, 2, 0.35);
					ci(vfx, sitePos.x, sitePos.y, 18 + Math.sin(timeSec * 8) * 3, undefined, {
						color: 0xfde047,
						width: 2,
						alpha: 0.7
					});
				} else if (p.builderState === 'building') {
					const pulseR = 22 + Math.sin(timeSec * 14) * 5;
					ci(vfx, bx, by, pulseR, undefined, { color: 0x38bdf8, width: 2.5, alpha: 0.85 });
					ln(vfx, [bx, by - 8, sitePos.x, sitePos.y], 0x38bdf8, 3, 0.7);
				}
			}

			if (this.isInView(bx, by, 140)) {
				const builderDef = LTD_BUILDERS_MAP.get(p.builderId);
				const bob = Math.sin(timeSec * (p.builderState === 'moving' ? 11 : 4) + p.slot) * 2.2;
				el(g, bx, by + 16, 20, 9.5, undefined, {
					color: p.team === 'west' ? 0x38bdf8 : 0xf43f5e,
					width: 2,
					alpha: 0.75
				});
				el(g, bx + 2, by + 16, 15, 7, 0x000000, undefined, 0.4);
				drawRaceWorkerModel({
					g,
					wx: bx,
					wy: by,
					bob,
					facing: p.builderFacing ?? (p.team === 'west' ? 1 : -1),
					isMoving: p.builderState === 'moving',
					isSwinging: p.builderState === 'building',
					slot: p.slot,
					time: timeSec,
					playerColor: p.color.num,
					race: builderDef?.raceTheme ?? 'Альянс'
				});
				if (this.sim.activeCupNumber && p.eventWins > 0) {
					pg(vfx, [bx - 8, by - 28, bx, by - 38, bx + 8, by - 28], 0xfacc15, {
						color: 0x713f12,
						width: 1.5
					});
				}
			}

			// Placed fighters on base (hidden only while actively fighting wave on lane)
			const showBase = this.sim.phase !== 'WAVE_ACTIVE' || !this.sim.laneSessions.has(p.slot);
			if (showBase) {
				for (const pf of p.fighters) {
					const pos = gridCellToWorld(origin.x, origin.y, pf.gridX, pf.gridY);
					const isSel = this.selectedInstanceId === pf.instanceId;
					const idleBob = Math.sin(timeSec * 3.2 + pf.gridX * 0.7 + pf.gridY * 0.5) * 1.3;
					this.drawFighterSprite(
						g,
						vfx,
						p,
						pf.defId,
						pos.x,
						pos.y + idleBob,
						isSel,
						Boolean(pf.isUnderConstruction),
						pf.buildProgress ?? 0,
						pf.maxBuildProgress ?? 0.8
					);
				}
			}
		}

		// 2. Draw Active Lane Wave Combatants & Leaked Mobs marching to King (60 FPS interpolated)
		if (this.sim.phase === 'WAVE_ACTIVE') {
			for (const runtime of this.sim.laneSessions.values()) {
				const owner = this.sim.getPlayerBySlot(runtime.ownerSlot);
				if (!owner) continue;
				const teamMembers = this.sim.allPlayers.filter((m) => m.team === owner.team);
				const idx = Math.max(0, teamMembers.indexOf(owner));
				const origin = getLaneOrigin(owner.laneId, owner.team, idx);
				const laneCenterX = origin.x + origin.w / 2;
				const laneRefY = origin.y + 180;

				if (!runtime.cleared) {
					for (let i = 0; i < runtime.session.units.length; i++) {
						const u = runtime.session.units[i];
						if (!u.alive) continue;
						const ux = lerp(u.prevX ?? u.x, u.x, alpha);
						const uy = lerp(u.prevY ?? u.y, u.y, alpha);
						this.drawCombatant(g, u, laneCenterX + ux, laneRefY - uy, timeSec);
					}
				} else if (runtime.leakedToKing.length === 0) {
					for (let i = 0; i < runtime.session.units.length; i++) {
						const u = runtime.session.units[i];
						if (!u.alive || u.side !== 'west') continue;
						const ux = lerp(u.prevX ?? u.x, u.x, alpha);
						const uy = lerp(u.prevY ?? u.y, u.y, alpha);
						this.drawCombatant(g, u, laneCenterX + ux, laneRefY - uy, timeSec);
					}
				}

				for (let i = 0; i < runtime.leakedToKing.length; i++) {
					const leak = runtime.leakedToKing[i];
					if (!leak.unit.alive) continue;
					const lx = lerp(leak.prevWorldX ?? leak.worldX, leak.worldX, alpha);
					const ly = lerp(leak.prevWorldY ?? leak.worldY, leak.worldY, alpha);
					leak.unit.isMoving = !leak.atKing;
					leak.unit.facing = leak.facing;
					this.drawCombatant(g, leak.unit, lx, ly, timeSec);
				}
			}

			// King attack beam VFX against leaked mobs
			for (const fx of this.sim.kingAttackFx) {
				const col = fx.team === 'west' ? 0x38bdf8 : 0xfb7185;
				ln(vfx, [fx.fromX, fx.fromY, fx.toX, fx.toY], col, 4.5, 0.9);
				ci(vfx, fx.toX, fx.toY, 20, { color: col, alpha: 0.38 }, { color: 0xfef08a, width: 2 });
			}
		}

		// 3. Draw Active Event / Raid Boss / Final Arena Combatants (60 FPS interpolated)
		if (this.sim.activeArenaSession) {
			const center = getArenaCenterWorldPos();
			for (let i = 0; i < this.sim.activeArenaSession.units.length; i++) {
				const u = this.sim.activeArenaSession.units[i];
				if (!u.alive) continue;
				const ux = lerp(u.prevX ?? u.x, u.x, alpha);
				const uy = lerp(u.prevY ?? u.y, u.y, alpha);
				this.drawCombatant(g, u, center.x + ux, center.y + uy, timeSec);
			}
			if (this.sim.activeArenaSession.bossAoeTargetPos) {
				const bp = this.sim.activeArenaSession.bossAoeTargetPos;
				const pulse = 0.25 + Math.sin(timeSec * 8) * 0.15;
				ci(
					vfx,
					center.x + bp.x,
					center.y + bp.y,
					180,
					{ color: 0xef4444, alpha: pulse },
					{ color: 0xfca5a5, width: 3 }
				);
			}
		}

		// 4. Step and render 60 FPS Projectiles, Slash Arcs, Lightning & Death Spirits
		this.stepAndDrawVisualEffects(vfx, dt, timeSec);

		// 5. Draw Kings (2.5D Citadel Thrones with Banners & HP Bars)
		for (const team of ['west', 'east'] as const) {
			const king = this.sim.kings[team];
			const kp = getKingWorldPos(team, this.getTeamLaneCount(team));
			if (!this.isInView(kp.x, kp.y, 240)) continue;
			const hpRatio = Math.max(0, Math.min(1, king.hp / Math.max(1, king.maxHp)));
			const darkBuff = king.darkForcesActiveTimer > 0;
			const bannerColor = darkBuff ? 0x9333ea : team === 'west' ? 0x2563eb : 0xdc2626;
			const glowColor = darkBuff ? 0xc084fc : team === 'west' ? 0x38bdf8 : 0xfb7185;
			const corePulse = 7 + Math.sin(timeSec * 4) * 1.8;

			// Shadow & outer citadel keep base
			el(g, kp.x, kp.y + 18, 72, 32, 0x000000, undefined, 0.4);
			rr(g, kp.x - 54, kp.y - 42, 108, 84, 16, 0x334155, { color: 0xfbbf24, width: 3 });
			rr(g, kp.x - 38, kp.y - 54, 76, 76, 12, 0x1e293b, { color: bannerColor, width: 3 });
			for (const [bx, by] of [
				[kp.x - 46, kp.y - 36],
				[kp.x + 46, kp.y - 36],
				[kp.x - 46, kp.y + 30],
				[kp.x + 46, kp.y + 30]
			]) {
				ci(g, bx, by, 14, 0x475569, { color: 0x0f172a, width: 2 });
			}
			pg(
				g,
				[kp.x, kp.y - 38, kp.x + 22, kp.y - 14, kp.x, kp.y + 12, kp.x - 22, kp.y - 14],
				bannerColor,
				{ color: glowColor, width: 2 }
			);
			ci(g, kp.x, kp.y - 14, corePulse, 0xfef08a);

			// Crisp HP Bar above Citadel
			rc(g, kp.x - 68, kp.y - 78, 136, 12, 0x0c1017, { color: 0x544738, width: 1.5 });
			rc(
				g,
				kp.x - 66,
				kp.y - 76,
				Math.round(132 * hpRatio),
				8,
				team === 'west' ? 0x38bdf8 : 0xef4444
			);
		}
	}

	private drawFighterSprite(
		g: Graphics,
		vfx: Graphics,
		owner: LtdPlayerState,
		defId: string,
		wx: number,
		wy: number,
		isSelected: boolean,
		isUnderConstruction = false,
		buildProgress = 0,
		maxBuildProgress = 0.8
	): void {
		const hero = LTD_HEROES_MAP.get(defId);
		const f = LTD_FIGHTERS_MAP.get(defId);
		const arch = hero
			? resolveUnitVisualArchetype(hero.id, hero.raceTheme, 'ranged', 6, false, true)
			: f
				? resolveUnitVisualArchetype(f.id, f.raceTheme, f.role, f.tier, false, false)
				: resolveUnitVisualArchetype(defId, 'Альянс', 'melee', 1);

		const ringRadius = Math.round(16 * arch.scale);
		if (isSelected) {
			el(g, wx, wy + 5, ringRadius + 5, (ringRadius + 5) * 0.55, undefined, {
				color: 0xfacc15,
				width: 2.5
			});
		} else if (isUnderConstruction) {
			el(
				g,
				wx,
				wy + 5,
				ringRadius + 2,
				(ringRadius + 2) * 0.52,
				0xfbbf24,
				{
					color: 0xfde047,
					width: 1.5
				},
				0.16
			);
		} else {
			el(g, wx, wy + 5, ringRadius, ringRadius * 0.5, owner.color.num, undefined, 0.22);
		}
		const spriteScale = hero ? 1.15 : 0.72 + (f?.tier ?? 1) * 0.05;
		if (!this.isInView(wx, wy, 140)) return;
		drawUnitSilhouette(
			isUnderConstruction ? vfx : g,
			arch.silhouetteKind,
			isUnderConstruction ? 0xfbbf24 : owner.color.num,
			wx,
			wy,
			spriteScale * (isUnderConstruction ? 0.88 : 1),
			owner.team === 'west' ? 1 : -1
		);
		if (isUnderConstruction) {
			const pct = Math.max(0.05, Math.min(1, buildProgress / Math.max(0.1, maxBuildProgress)));
			rc(vfx, wx - 18, wy - 28, 36, 5, 0x0f172a, { color: 0xf59e0b, width: 1 });
			rc(vfx, wx - 17, wy - 27, Math.round(34 * pct), 3, 0xfacc15);
		}
	}

	private drawCombatant(
		g: Graphics,
		u: LtdCombatant,
		wx: number,
		wy: number,
		timeSec: number
	): void {
		if (!this.isInView(wx, wy, 140)) return;
		const f = LTD_FIGHTERS_MAP.get(u.defId);
		const raceTheme = f?.raceTheme ?? (u.isBoss ? 'Демони' : u.isMob ? 'Нежить' : 'Альянс');
		const arch = resolveUnitVisualArchetype(
			u.defId,
			raceTheme,
			u.role,
			f?.tier ?? 2,
			u.isBoss,
			u.isHero
		);

		const spriteScale = u.isBoss ? 1.95 : u.isHero ? 1.15 : u.isMob ? 0.76 : 0.78;
		const accentHex = u.isBoss ? 0xf43f5e : u.side === 'west' ? 0x38bdf8 : 0xfb7185;
		const dir = u.facing ?? (u.side === 'west' ? 1 : -1);
		const phase = wx * 0.05 + wy * 0.03;
		const walkBob = u.isMoving
			? Math.abs(Math.sin(timeSec * 12 + phase)) * 3.2
			: Math.sin(timeSec * 3.5 + phase) * 0.8;
		const atkLunge =
			u.attackAnimTimer && u.attackAnimTimer > 0 ? dir * (u.attackAnimTimer / 0.28) * 7.5 : 0;
		const drawX = wx + atkLunge;
		const drawY = wy - walkBob;

		const r = Math.round(14 * spriteScale);
		el(g, wx, wy + r * 0.65, r * 1.1, r * 0.48, undefined, {
			color: u.side === 'west' ? 0x38bdf8 : 0xf43f5e,
			width: 1.4,
			alpha: 0.42
		});
		drawUnitSilhouette(g, arch.silhouetteKind, accentHex, drawX, drawY, spriteScale, dir);

		const hpPct = Math.max(0, Math.min(1, u.hp / Math.max(1, u.maxHp)));
		if (hpPct < 1 || u.isBoss || u.isHero) {
			const bw = u.isBoss ? 92 : 28;
			rc(g, drawX - bw / 2, drawY - r - 12, bw, 5, 0x0f172a, { color: 0x334155, width: 1 });
			rc(
				g,
				drawX - bw / 2 + 1,
				drawY - r - 11,
				Math.round((bw - 2) * hpPct),
				3,
				u.side === 'west' ? 0x22c55e : 0xef4444
			);
		}
	}

	public destroy(): void {
		this.destroyed = true;
		if (this.boundPointerMove) {
			window.removeEventListener('pointermove', this.boundPointerMove);
			this.boundPointerMove = null;
		}
		if (this.boundPointerUp) {
			window.removeEventListener('pointerup', this.boundPointerUp);
			this.boundPointerUp = null;
		}
		if (this.boundKeyDown) {
			window.removeEventListener('keydown', this.boundKeyDown);
			this.boundKeyDown = null;
		}
		if (this.boundKeyUp) {
			window.removeEventListener('keyup', this.boundKeyUp);
			this.boundKeyUp = null;
		}
		try {
			this.app.destroy();
		} catch {
			// Ignore Pixi destroy errors during rapid unmount
		}
	}
}
