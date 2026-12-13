import type { MatchTeam } from '$lib/engine/types';
import {
	LTD_ARENA_COMPRESS_MAX_H,
	LTD_ARENA_COMPRESS_MAX_W,
	LTD_ARENA_WORK_HALF_X,
	LTD_EVENT_PREP_SEC,
	LTD_GRID_COLS,
	LTD_GRID_ROWS,
	LTD_GRID_STEP,
	LTD_PAIR_BATTLE_WAVES,
	LTD_TOURNAMENT_WAVES
} from '../constants';
import { LTD_FIGHTERS_MAP, getBaseFightersByTier } from '../data/ltdData';
import type { LtdCombatant, LtdEventMatchup, LtdPlayerState } from '../types';
import { buildFighterCombatant } from './combatEngine';
import { DeterministicRng } from './prng';

export type ScheduledEventKind = 'tournament1x1' | 'pair2v2' | 'raidBoss';

export function getScheduledEventAfterWave(
	wave: number,
	activeCount: number,
	westActiveCount: number,
	eastActiveCount: number,
	allAllies: boolean
): ScheduledEventKind | null {
	if (wave === 20) return 'raidBoss';
	if ((LTD_TOURNAMENT_WAVES as readonly number[]).includes(wave)) {
		return activeCount >= 1 ? 'tournament1x1' : null;
	}
	if ((LTD_PAIR_BATTLE_WAVES as readonly number[]).includes(wave)) {
		if (activeCount < 4) return null;
		if (!allAllies && (westActiveCount < 2 || eastActiveCount < 2)) {
			return null;
		}
		return 'pair2v2';
	}
	return null;
}

export function getEventWatchdogTimeoutSec(
	playerCount: number,
	prepSec = LTD_EVENT_PREP_SEC
): number {
	return prepSec + Math.max(600, playerCount * Math.max(0, playerCount - 1) * 33 + 150);
}

export function buildTournament1x1Matchups(
	activePlayers: readonly LtdPlayerState[]
): LtdEventMatchup[] {
	const matchups: LtdEventMatchup[] = [];
	const armed = activePlayers.filter(
		(p) => p.fighters.length > 0 && !p.eliminated && !p.disconnected
	);
	if (armed.length === 1) {
		// Solo N=1: single arena challenge vs random non-flying army of equal value
		return [
			{
				index: 0,
				westSlots: [armed[0].slot],
				eastSlots: [],
				winnerSide: null,
				damageBySlot: {}
			}
		];
	}
	let idx = 0;
	for (let i = 0; i < armed.length; i++) {
		for (let j = i + 1; j < armed.length; j++) {
			matchups.push({
				index: idx++,
				westSlots: [armed[i].slot],
				eastSlots: [armed[j].slot],
				winnerSide: null,
				damageBySlot: {}
			});
		}
	}
	return matchups;
}

export function buildPairBattleMatchups(
	activePlayers: readonly LtdPlayerState[],
	allAllies: boolean,
	rng: DeterministicRng
): LtdEventMatchup[] {
	const armed = activePlayers.filter(
		(p) => p.fighters.length > 0 && !p.eliminated && !p.disconnected
	);
	if (armed.length < 4) return [];

	if (allAllies) {
		const shuffled = rng.shuffle([...armed]);
		const half = Math.floor(shuffled.length / 2);
		if (half < 2) return [];
		return [
			{
				index: 0,
				westSlots: shuffled.slice(0, half).map((p) => p.slot),
				eastSlots: shuffled.slice(half, half * 2).map((p) => p.slot),
				winnerSide: null,
				damageBySlot: {}
			}
		];
	}

	const west = armed.filter((p) => p.team === 'west');
	const east = armed.filter((p) => p.team === 'east');
	if (west.length < 2 || east.length < 2) return [];

	return [
		{
			index: 0,
			westSlots: west.map((p) => p.slot),
			eastSlots: east.map((p) => p.slot),
			winnerSide: null,
			damageBySlot: {}
		}
	];
}

/**
 * Generates solo N=1 event enemy wave (<= 8 random fighters matching 100% of player's armyValue).
 */
export function buildSoloTournamentOpponents(
	targetValue: number,
	rng: DeterministicRng
): LtdCombatant[] {
	const pool: LtdCombatant[] = [];
	let spent = 0;
	const maxUnits = 8;
	const candidates = [
		...getBaseFightersByTier(2),
		...getBaseFightersByTier(3),
		...getBaseFightersByTier(4),
		...getBaseFightersByTier(5)
	];
	for (let i = 0; i < maxUnits && spent < targetValue; i++) {
		const remaining = targetValue - spent;
		const affordable = candidates.filter((c) => c.cost <= remaining);
		const picked =
			affordable.length > 0
				? affordable[rng.nextInt(0, affordable.length)]
				: getBaseFightersByTier(1)[0];
		spent += picked.cost;
		pool.push(
			buildFighterCombatant({
				instanceId: `solo_opp_${i}`,
				def: picked,
				ownerSlot: 99,
				side: 'east',
				laneId: 0,
				x: -350 + i * 100,
				y: picked.role === 'ranged' ? 680 : 420
			})
		);
	}
	return pool;
}

/**
 * Builds 1-to-1 arena copy formation for one or more players per side,
 * applying scale compression only if exceeding 1950 width or 2200 depth,
 * and honoring top/bottom coin flip (`topSideOwner`) for fairness.
 */
export function buildArenaSideCopies(
	players: readonly LtdPlayerState[],
	side: MatchTeam,
	topSideOwner: MatchTeam,
	arenaSeqPrefix: string
): LtdCombatant[] {
	if (players.length === 0) return [];
	const copies: LtdCombatant[] = [];
	const laneSpanW = LTD_GRID_COLS * LTD_GRID_STEP; // 768
	const laneSpanH = LTD_GRID_ROWS * LTD_GRID_STEP; // 1536
	const rawTotalWidth = players.length * laneSpanW + (players.length - 1) * 80;
	const scaleX =
		rawTotalWidth > LTD_ARENA_COMPRESS_MAX_W ? LTD_ARENA_COMPRESS_MAX_W / rawTotalWidth : 1;
	const scaleY = laneSpanH > LTD_ARENA_COMPRESS_MAX_H ? LTD_ARENA_COMPRESS_MAX_H / laneSpanH : 1;

	const isTop = side === topSideOwner;
	const frontBaseY = isTop ? -180 : 180;
	const depthDir = isTop ? -1 : 1;

	for (let pIdx = 0; pIdx < players.length; pIdx++) {
		const player = players[pIdx];
		const centerXOffset =
			players.length === 1
				? 0
				: (-rawTotalWidth / 2 + laneSpanW / 2 + pIdx * (laneSpanW + 80)) * scaleX;

		for (let fIdx = 0; fIdx < player.fighters.length; fIdx++) {
			const pf = player.fighters[fIdx];
			const def = LTD_FIGHTERS_MAP.get(pf.defId);
			if (!def || def.isSummon) continue;

			const localX = (pf.gridX - LTD_GRID_COLS / 2 + 0.5) * LTD_GRID_STEP * scaleX;
			const clampedX = Math.max(
				-LTD_ARENA_WORK_HALF_X,
				Math.min(LTD_ARENA_WORK_HALF_X, centerXOffset + localX)
			);
			// gridY = 0 is front (closest to wave entry), higher gridY is deeper back
			const depthOffset = pf.gridY * LTD_GRID_STEP * scaleY * 0.55;
			const y = frontBaseY + depthDir * depthOffset;

			copies.push(
				buildFighterCombatant({
					instanceId: `${arenaSeqPrefix}_${side}_${player.slot}_${fIdx}`,
					def,
					ownerSlot: player.slot,
					side,
					laneId: 0,
					x: Math.round(clampedX),
					y: Math.round(y),
					temperLevel: pf.temperLevel,
					applyRangedDelay: true
				})
			);
		}
	}

	return copies;
}
