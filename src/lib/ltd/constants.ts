export const LTD_SIM_TICK_DT = 0.05; // 20 Hz deterministic core step (interpolated to 60 FPS in renderer)
export const LTD_EVENT_AGGREGATION_WINDOW = 0.1; // 100 ms combat aggregation

export const LTD_START_GOLD = 750;
export const LTD_START_LUMBER = 150;
export const LTD_FOOD_CEILING = 250;
export const LTD_FARM_GOLD_COST = 20;
export const LTD_FARM_LUMBER_COST = 60;
export const LTD_FARM_FOOD_BONUS = 8;

export const LTD_INITIAL_PREP_SEC = 80;
export const LTD_EVENT_PREP_SEC = 45;
export const LTD_EVENT_PAUSE_SEC = 6;
export const LTD_SUMMARY_PAUSE_SEC = 10;
export const LTD_EVENT_FIGHT_LIMIT_SEC = 60;
export const LTD_BOSS_FIGHT_LIMIT_SEC = 200;

export const LTD_LANE_COUNT = 8;
export const LTD_LANE_WIDTH = 900;
export const LTD_LANE_BUILD_HEIGHT = 1630;
export const LTD_LANE_TOTAL_HEIGHT = 2400;
export const LTD_GRID_STEP = 64;
export const LTD_GRID_COLS = 12; // 12 * 64 = 768 inside 900 lane width
export const LTD_GRID_ROWS = 24; // 24 * 64 = 1536 inside 1630 build height

export const LTD_ARENA_WIDTH = 2016;
export const LTD_ARENA_WORK_HALF_X = 975;
export const LTD_ARENA_HEIGHT = 2400;
export const LTD_ARENA_COMPRESS_MAX_W = 1950;
export const LTD_ARENA_COMPRESS_MAX_H = 2200;
export const LTD_RANGED_MARCH_DELAY_SEC = 1.5;

export const LTD_BUILDER_TELEPORT_WALL_MARGIN = 200;
export const LTD_BUILDER_MOVE_SPEED = 480;
export const LTD_BUILDER_BUILD_RADIUS = 52;
export const LTD_BUILDER_BUILD_TIME_HUMAN = 0.8;
export const LTD_BUILDER_BUILD_TIME_BOT = 0.5;

export const LTD_LANE_GAP_X = 80;
export const LTD_WEST_ORIGIN_X = 200;
export const LTD_ARENA_ORIGIN_X = 4200;
export const LTD_EAST_ORIGIN_X = 6500;
export const LTD_WORLD_WIDTH = 10600;
export const LTD_WORLD_HEIGHT = LTD_LANE_TOTAL_HEIGHT + 600;

export function getLtdLaneOrigin(
	_laneIndex1to8: number,
	team: 'west' | 'east',
	indexOnTeam0to3: number
): { x: number; y: number; w: number; h: number } {
	const baseX =
		team === 'west'
			? LTD_WEST_ORIGIN_X + indexOnTeam0to3 * (LTD_LANE_WIDTH + LTD_LANE_GAP_X)
			: LTD_EAST_ORIGIN_X + indexOnTeam0to3 * (LTD_LANE_WIDTH + LTD_LANE_GAP_X);
	return {
		x: baseX,
		y: 250,
		w: LTD_LANE_WIDTH,
		h: LTD_LANE_TOTAL_HEIGHT
	};
}

export function getLtdKingWorldPos(
	team: 'west' | 'east',
	teamLaneCount = 4
): { x: number; y: number } {
	const count = Math.max(1, Math.min(4, teamLaneCount));
	const totalSpan = count * LTD_LANE_WIDTH + Math.max(0, count - 1) * LTD_LANE_GAP_X;
	const baseX = team === 'west' ? LTD_WEST_ORIGIN_X : LTD_EAST_ORIGIN_X;
	return {
		x: baseX + totalSpan / 2,
		y: 250 + LTD_LANE_TOTAL_HEIGHT - 170
	};
}

export function getLtdArenaCenterWorldPos(): { x: number; y: number } {
	return {
		x: LTD_ARENA_ORIGIN_X + LTD_ARENA_WIDTH / 2,
		y: 250 + LTD_ARENA_HEIGHT / 2
	};
}

export function ltdGridCellToLocal(gridX: number, gridY: number): { x: number; y: number } {
	const gridLeft = (LTD_LANE_WIDTH - LTD_GRID_COLS * LTD_GRID_STEP) / 2;
	const gridTop = 180;
	return {
		x: gridLeft + (gridX + 0.5) * LTD_GRID_STEP,
		y: gridTop + (gridY + 0.5) * LTD_GRID_STEP
	};
}

export function ltdGridCellToWorld(
	laneOriginX: number,
	laneOriginY: number,
	gridX: number,
	gridY: number
): { x: number; y: number } {
	const local = ltdGridCellToLocal(gridX, gridY);
	return {
		x: laneOriginX + local.x,
		y: laneOriginY + local.y
	};
}

export function ltdWorldToGridCell(
	laneOriginX: number,
	laneOriginY: number,
	worldX: number,
	worldY: number
): { gridX: number; gridY: number } | null {
	const gridLeft = laneOriginX + (LTD_LANE_WIDTH - LTD_GRID_COLS * LTD_GRID_STEP) / 2;
	const gridTop = laneOriginY + 180;
	const gx = Math.floor((worldX - gridLeft) / LTD_GRID_STEP);
	const gy = Math.floor((worldY - gridTop) / LTD_GRID_STEP);
	if (gx < 0 || gx >= LTD_GRID_COLS || gy < 0 || gy >= LTD_GRID_ROWS) return null;
	if (worldY > laneOriginY + LTD_LANE_BUILD_HEIGHT) return null;
	return { gridX: gx, gridY: gy };
}

export const LTD_KING_BASE_HP = 9800;
export const LTD_KING_BASE_DAMAGE = 140;
export const LTD_KING_BASE_ARMOR = 5;
export const LTD_KING_ATTACK_COOLDOWN = 1.1;
export const LTD_KING_BACKPACK_SLOTS = 6;

export const LTD_TOURNAMENT_WAVES = [3, 6, 9, 12, 15, 18] as const;
export const LTD_PAIR_BATTLE_WAVES = [4, 8, 13, 16] as const;
export const LTD_REWARD_CHOICE_WAVES = [5, 10, 15, 20] as const;
export const LTD_TEMPER_UNLOCK_WAVE = 8;

export const LTD_BOSS_COPY_SLOW_NORMAL = 0.65;
export const LTD_BOSS_COPY_SLOW_CROWDED = 0.8;
export const LTD_BOSS_CROWDED_THRESHOLD = 220;
export const LTD_BOSS_AOE_RADIUS = 500;
export const LTD_BOSS_AOE_MAX_HP_PCT = 0.2;
export const LTD_BOSS_ENRAGE_HP_PCT = 0.33;
export const LTD_BOSS_ENRAGE_AS_BONUS = 0.6;
export const LTD_BOSS_ATTACK_CD = 2.5;

export const LTD_SELL_REFUND_STANDARD = 0.5;
export const LTD_FIRST_CLEAR_GOLD_MULT = 7;

export function getWavePrepSeconds(wave: number): number {
	if (wave <= 1) return LTD_INITIAL_PREP_SEC;
	return 40 + wave;
}
