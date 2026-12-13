<script lang="ts">
	import { onMount } from 'svelte';
	import { t } from '$lib/i18n';
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import type { LtdSimulation } from '../engine/ltdSimulation';
	import { LTD_ARENA_HEIGHT, LTD_ARENA_WIDTH } from '../constants';
	import {
		getArenaCenterWorldPos,
		getKingWorldPos,
		getLaneOrigin,
		gridCellToWorld,
		LTD_ARENA_ORIGIN_X,
		LTD_WORLD_HEIGHT,
		LTD_WORLD_WIDTH
	} from '../renderer/ltdVisualRegistry';

	let {
		sim,
		cameraX = 600,
		cameraY = 900,
		zoom = 0.72,
		onMinimapClick,
		onZoomIn,
		onZoomOut,
		onFocusLane
	}: {
		sim: LtdSimulation;
		cameraX?: number;
		cameraY?: number;
		zoom?: number;
		onMinimapClick: (worldX: number, worldY: number) => void;
		onZoomIn: () => void;
		onZoomOut: () => void;
		onFocusLane: () => void;
	} = $props();

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let isCollapsed = $state(false);
	let isDragging = $state(false);

	const MAP_WIDTH = 340;
	const MAP_HEIGHT = 122;

	function toWorld(clientX: number, clientY: number) {
		if (!canvasEl) return;
		const rect = canvasEl.getBoundingClientRect();
		const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
		const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
		onMinimapClick(nx * LTD_WORLD_WIDTH, ny * LTD_WORLD_HEIGHT);
	}

	function renderMinimap() {
		if (!canvasEl || isCollapsed) return;
		const ctx = canvasEl.getContext('2d');
		if (!ctx) return;

		const sx = MAP_WIDTH / LTD_WORLD_WIDTH;
		const sy = MAP_HEIGHT / LTD_WORLD_HEIGHT;

		// Ocean backdrop matching Castle Fight Minimap
		ctx.fillStyle = '#012e4a';
		ctx.fillRect(0, 0, MAP_WIDTH, MAP_HEIGHT);

		// Lanes & Kings per side
		for (const team of ['west', 'east'] as const) {
			const members = sim.allPlayers.filter((p) => p.team === team);
			const laneCount = Math.max(1, members.length);
			for (let i = 0; i < laneCount; i++) {
				const o = getLaneOrigin(i + 1, team, i);
				// Lane green island
				ctx.fillStyle = '#275d16';
				ctx.strokeStyle = '#1a420e';
				ctx.lineWidth = 1;
				ctx.fillRect(o.x * sx, o.y * sy, o.w * sx, o.h * sy);
				ctx.strokeRect(o.x * sx, o.y * sy, o.w * sx, o.h * sy);

				// Road strip
				ctx.fillStyle = '#7a6348';
				ctx.fillRect((o.x + o.w * 0.42) * sx, o.y * sy, o.w * 0.16 * sx, o.h * sy);
			}

			// Team King Sanctuary Island & Icon
			const kp = getKingWorldPos(team, laneCount);
			ctx.fillStyle = '#2a661b';
			ctx.beginPath();
			ctx.ellipse(kp.x * sx, kp.y * sy, Math.max(14, laneCount * 9), 7, 0, 0, Math.PI * 2);
			ctx.fill();

			ctx.fillStyle = team === 'west' ? '#38bdf8' : '#ef4444';
			ctx.fillRect(kp.x * sx - 4, kp.y * sy - 4, 8, 8);
			ctx.strokeStyle = '#fde047';
			ctx.lineWidth = 1;
			ctx.strokeRect(kp.x * sx - 4, kp.y * sy - 4, 8, 8);
		}

		// Central Event Arena Island
		const ac = getArenaCenterWorldPos();
		ctx.fillStyle = '#1f5523';
		ctx.fillRect(LTD_ARENA_ORIGIN_X * sx, 250 * sy, LTD_ARENA_WIDTH * sx, LTD_ARENA_HEIGHT * sy);
		ctx.strokeStyle = '#38bdf8';
		ctx.lineWidth = 1;
		ctx.strokeRect(LTD_ARENA_ORIGIN_X * sx, 250 * sy, LTD_ARENA_WIDTH * sx, LTD_ARENA_HEIGHT * sy);

		// Placed fighters & builders
		for (const p of sim.allPlayers) {
			if (p.eliminated || p.disconnected) continue;
			const members = sim.allPlayers.filter((m) => m.team === p.team);
			const idx = Math.max(0, members.indexOf(p));
			const origin = getLaneOrigin(p.laneId, p.team, idx);

			ctx.fillStyle = p.color.hex;
			for (const pf of p.fighters) {
				const pos = gridCellToWorld(origin.x, origin.y, pf.gridX, pf.gridY);
				ctx.fillRect(pos.x * sx - 1, pos.y * sy - 1, 2, 2);
			}

			// Builder blip
			const bx = (origin.x + p.builderPos.x) * sx;
			const by = (origin.y + p.builderPos.y) * sy;
			ctx.fillStyle = '#fde047';
			ctx.beginPath();
			ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
			ctx.fill();
		}

		// Active lane units & arena combatants
		if (sim.phase === 'WAVE_ACTIVE') {
			for (const runtime of sim.laneSessions.values()) {
				const owner = sim.getPlayerBySlot(runtime.ownerSlot);
				if (!owner) continue;
				const members = sim.allPlayers.filter((m) => m.team === owner.team);
				const idx = Math.max(0, members.indexOf(owner));
				const origin = getLaneOrigin(owner.laneId, owner.team, idx);
				const cx = origin.x + origin.w / 2;
				const refY = origin.y + 180;
				if (!runtime.cleared) {
					for (const u of runtime.session.units) {
						if (!u.alive) continue;
						ctx.fillStyle = u.isMob ? '#fb7185' : '#4ade80';
						ctx.fillRect((cx + u.x) * sx - 1, (refY - u.y) * sy - 1, 2, 2);
					}
				}
				for (const leak of runtime.leakedToKing) {
					if (!leak.unit.alive) continue;
					ctx.fillStyle = '#f97316';
					ctx.fillRect(leak.worldX * sx - 1.5, leak.worldY * sy - 1.5, 3, 3);
				}
			}
		}

		if (sim.activeArenaSession) {
			for (const u of sim.activeArenaSession.units) {
				if (!u.alive) continue;
				ctx.fillStyle = u.isBoss ? '#f43f5e' : u.side === 'west' ? '#38bdf8' : '#fb7185';
				ctx.fillRect((ac.x + u.x) * sx - 1.5, (ac.y + u.y) * sy - 1.5, 3, 3);
			}
		}

		// Camera frustum box
		const screenW = typeof window !== 'undefined' ? window.innerWidth : 1280;
		const screenH = typeof window !== 'undefined' ? window.innerHeight : 720;
		const vw = screenW / Math.max(0.2, zoom);
		const vh = screenH / Math.max(0.2, zoom);
		ctx.strokeStyle = '#fef08a';
		ctx.lineWidth = 1.5;
		ctx.strokeRect((cameraX - vw / 2) * sx, (cameraY - vh / 2) * sy, vw * sx, vh * sy);
	}

	onMount(() => {
		let animId = 0;
		let last = 0;
		const loop = (now: number) => {
			if (now - last >= 55) {
				last = now;
				renderMinimap();
			}
			animId = requestAnimationFrame(loop);
		};
		animId = requestAnimationFrame(loop);
		const stopDrag = () => (isDragging = false);
		window.addEventListener('mouseup', stopDrag);
		return () => {
			cancelAnimationFrame(animId);
			window.removeEventListener('mouseup', stopDrag);
		};
	});
</script>

{#if isCollapsed}
	<button
		type="button"
		onclick={() => (isCollapsed = false)}
		class="lg-hud-panel pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 border-t-2 border-x-2 border-b-0 border-[#544738]/80 rounded-t-lg text-amber-300 cursor-pointer"
		aria-label={t('minimap.show')}
	>
		<UiIcon name="map" class="w-3.5 h-3.5 text-amber-400" />
		<UiIcon name="chevronUp" class="w-4 h-4" />
		<span class="text-[9.5px] font-bold uppercase tracking-wider">{t('minimap.map')}</span>
	</button>
{:else}
	<div class="flex items-end gap-1.5 pointer-events-auto">
		<!-- Compact Touch/Zoom Controls Strip (matching Castle Fight Minimap flank) -->
		<div class="hidden sm:flex flex-col gap-1 mb-1">
			<button
				type="button"
				onclick={onZoomIn}
				class="w-8 h-8 rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow cursor-pointer"
				aria-label={t('arena.zoomInAria')}
				title={t('arena.zoomInTitle')}
			>
				<UiIcon name="zoomIn" class="w-4 h-4" />
			</button>
			<button
				type="button"
				onclick={onZoomOut}
				class="w-8 h-8 rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow cursor-pointer"
				aria-label={t('arena.zoomOutAria')}
				title={t('arena.zoomOutTitle')}
			>
				<UiIcon name="zoomOut" class="w-4 h-4" />
			</button>
			<button
				type="button"
				onclick={onFocusLane}
				class="w-8 h-8 rounded-lg bg-[#2a241b] hover:bg-[#3d3427] border border-[#78654c] text-[#d4af37] flex items-center justify-center shadow cursor-pointer"
				aria-label={t('ltd.camLane')}
				title={t('ltd.camLane')}
			>
				<UiIcon name="compass" class="w-4 h-4" />
			</button>
		</div>

		<!-- Minimap Frame -->
		<div
			class="lg-hud-panel relative rounded-t-xl rounded-b-none border-t-2 border-x-2 border-b-0 border-[#544738]/80 select-none h-[126px] w-[300px] sm:w-[344px] shrink-0 overflow-hidden"
		>
			<canvas
				bind:this={canvasEl}
				width={MAP_WIDTH}
				height={MAP_HEIGHT}
				onmousedown={(e) => {
					isDragging = true;
					toWorld(e.clientX, e.clientY);
				}}
				onmousemove={(e) => {
					if (isDragging) toWorld(e.clientX, e.clientY);
				}}
				class="cursor-crosshair block w-full h-full"
				title={t('minimap.arenaTitle')}
			></canvas>
			<button
				type="button"
				onclick={() => (isCollapsed = true)}
				onmousedown={(e) => e.stopPropagation()}
				class="absolute bottom-0 right-0 z-10 w-6 h-6 rounded-tl-md border-t border-l bg-[#1a1510]/85 hover:bg-[#2a241b] border-[#78654c] flex items-center justify-center text-[#d4af37] cursor-pointer"
				aria-label={t('minimap.hide')}
				title={t('minimap.hide')}
			>
				<UiIcon name="chevronDown" class="w-3.5 h-3.5" />
			</button>
		</div>
	</div>
{/if}
