import type { DeterministicGameSim } from '$lib/engine/simInterface';
import { ALL_PLAYER_COLORS, type MatchTeam } from '$lib/engine/types';
import {
	getLtdKingWorldPos,
	getLtdLaneOrigin,
	LTD_BOSS_ATTACK_CD,
	LTD_BUILDER_BUILD_RADIUS,
	LTD_BUILDER_BUILD_TIME_BOT,
	LTD_BUILDER_BUILD_TIME_HUMAN,
	LTD_BUILDER_MOVE_SPEED,
	LTD_BUILDER_TELEPORT_WALL_MARGIN,
	LTD_EVENT_FIGHT_LIMIT_SEC,
	LTD_EVENT_PAUSE_SEC,
	LTD_EVENT_PREP_SEC,
	LTD_FARM_FOOD_BONUS,
	LTD_FARM_GOLD_COST,
	LTD_FARM_LUMBER_COST,
	LTD_FIRST_CLEAR_GOLD_MULT,
	LTD_FOOD_CEILING,
	LTD_GRID_COLS,
	LTD_GRID_ROWS,
	LTD_GRID_STEP,
	LTD_INITIAL_PREP_SEC,
	LTD_LANE_BUILD_HEIGHT,
	LTD_LANE_WIDTH,
	LTD_REWARD_CHOICE_WAVES,
	LTD_SIM_TICK_DT,
	LTD_SUMMARY_PAUSE_SEC,
	LTD_TEMPER_UNLOCK_WAVE,
	getWavePrepSeconds,
	ltdGridCellToLocal
} from '../constants';
import {
	LTD_BOSS_CONFIG,
	LTD_BUILDERS,
	LTD_BUILDERS_MAP,
	LTD_CUPS_MAP,
	LTD_ECONOMY,
	LTD_FIGHTERS_MAP,
	LTD_HEROES_MAP,
	LTD_MERCENARIES_MAP,
	LTD_WAVES_MAP,
	getBaseFightersByTier,
	getPrStrongFightersByTier
} from '../data/ltdData';
import type {
	LtdChatMessage,
	LtdCombatant,
	LtdCupDef,
	LtdEventState,
	LtdKingState,
	LtdModifiers,
	LtdPhase,
	LtdPickMode,
	LtdPlayerState,
	LtdSimulationConfig
} from '../types';
import { buildFighterCombatant, LtdCombatSession } from './combatEngine';
import {
	buildArenaSideCopies,
	buildPairBattleMatchups,
	buildSoloTournamentOpponents,
	buildTournament1x1Matchups,
	getEventWatchdogTimeoutSec,
	getScheduledEventAfterWave
} from './eventScheduler';
import {
	buyKingLumberUpgrade,
	buyKingShopItem,
	createInitialKingState,
	getKingBonusStats,
	getWave10SupportBonus
} from './kingAndShop';
import { DeterministicRng } from './prng';
import { assignTournamentTitles, getLeakJokeForWave } from './titles';

export interface LtdPendingReward {
	wave: number;
	resolvedBySlot: Record<number, boolean>;
}

export interface LtdSimulationSnapshot {
	tick: number;
	gameTime: number;
	waveElapsedSec: number;
	isRunning: boolean;
	speed: number;
	wave: number;
	maxWave: number;
	phase: LtdPhase;
	phaseTimer: number;
	winner: MatchTeam | null;
	winningPlayerSlot: number | null;
	activeCupNumber: number | null;
	tournamentCount: number;
	pendingFinalSoloChoice: boolean;
	players: LtdPlayerState[];
	kings: Record<MatchTeam, LtdKingState>;
	eventState: LtdEventState | null;
	pendingReward: LtdPendingReward | null;
	usedTitles: string[];
	rngState: number;
	nextInstanceSeq: number;
}

export interface LtdLeakedMob {
	unit: LtdCombatant;
	worldX: number;
	worldY: number;
	prevWorldX: number;
	prevWorldY: number;
	facing: 1 | -1;
	waypointStage: 'lane_exit' | 'king';
	atKing: boolean;
}

export interface LtdKingAttackFx {
	team: MatchTeam;
	fromX: number;
	fromY: number;
	toX: number;
	toY: number;
	timer: number;
}

export interface LtdLaneCombatRuntime {
	ownerSlot: number;
	laneOriginX: number;
	laneOriginY: number;
	laneIndexOnTeam: number;
	session: LtdCombatSession;
	cleared: boolean;
	leakedToKing: LtdLeakedMob[];
}

export class LtdSimulation implements DeterministicGameSim<LtdSimulationSnapshot> {
	public config: LtdSimulationConfig;
	public pickMode: LtdPickMode;
	public modifiers: LtdModifiers;
	public tick = 0;
	public gameTime = 0;
	public waveElapsedSec = 0;
	public isRunning = true;
	public speed = 1.0;
	public stateVersion = 0;

	public wave = 1;
	public maxWave = 20;
	public phase: LtdPhase = 'PREP_INITIAL';
	public phaseTimer = LTD_INITIAL_PREP_SEC;
	public winner: MatchTeam | null = null;
	public winningPlayerSlot: number | null = null;
	public pendingFinalSoloChoice = false;

	public allPlayers: LtdPlayerState[] = [];
	public kings: Record<MatchTeam, LtdKingState>;
	public activeCupNumber: number | null = null;
	public tournamentCount = 0;
	public eventState: LtdEventState | null = null;
	public pendingReward: LtdPendingReward | null = null;

	public laneSessions = new Map<number, LtdLaneCombatRuntime>();
	public kingAttackFx: LtdKingAttackFx[] = [];
	public activeArenaSession: LtdCombatSession | null = null;
	public chatLog: LtdChatMessage[] = [];
	public statLogLines: string[] = [];

	private rng: DeterministicRng;
	private stepAccumulator = 0;
	private nextInstanceSeq = 1;
	private usedTitles = new Set<string>();
	private firstClearAwardedThisWave = false;

	constructor(config: LtdSimulationConfig) {
		this.config = config;
		this.pickMode = config.pickMode;
		this.modifiers = {
			cc: true,
			hg: true,
			gg: true,
			ch: false,
			sm: false,
			mm: false,
			nm: false,
			cb: false,
			ac: false,
			nc: false,
			ns: false,
			eq: false,
			allAllies: false,
			allowContinuation: true,
			...config.modifiers
		};
		if (config.isRunning !== undefined) {
			this.isRunning = config.isRunning;
		}
		this.rng = new DeterministicRng(config.seed ?? 20261212);

		const totalPlayers = Math.max(1, config.slots.length);
		this.kings = {
			west: createInitialKingState('west', totalPlayers),
			east: createInitialKingState('east', totalPlayers)
		};

		const standardBuilders = LTD_BUILDERS.filter((b) => !b.isProphet && !b.isHybrid);
		const hostBuilderId =
			config.slots[0]?.builderId && LTD_BUILDERS_MAP.has(config.slots[0].builderId)
				? config.slots[0].builderId!
				: standardBuilders[0].id;

		for (const slotSpec of config.slots) {
			let builderId = slotSpec.builderId ?? standardBuilders[0].id;
			if (this.pickMode === 'pr') {
				builderId = 'b_52_prophet';
			} else if (this.pickMode === 'ph') {
				builderId = 'b_53_hybrid';
			} else if (this.pickMode === 'ar') {
				builderId = standardBuilders[this.rng.nextInt(0, standardBuilders.length)].id;
			} else if (this.pickMode === 'hp') {
				builderId = hostBuilderId;
			} else if (!LTD_BUILDERS_MAP.has(builderId)) {
				builderId = standardBuilders[(slotSpec.slot - 1) % standardBuilders.length].id;
			}

			const color =
				ALL_PLAYER_COLORS.find((c) => c.id === slotSpec.colorId) ??
				ALL_PLAYER_COLORS[(slotSpec.slot - 1) % ALL_PLAYER_COLORS.length];

			const player: LtdPlayerState = {
				id: `ltd_p${slotSpec.slot}`,
				slot: slotSpec.slot,
				team: slotSpec.team,
				laneId: slotSpec.slot,
				name: slotSpec.name,
				isBot: slotSpec.isBot,
				botDifficulty: slotSpec.botDifficulty ?? 15,
				color,
				builderId,
				gold: LTD_ECONOMY.startGold,
				lumber: LTD_ECONOMY.startLumber,
				foodUsed: 0,
				foodMax: LTD_ECONOMY.startFoodLimit,
				farmsCount: 0,
				lumberWorkersCount: 1,
				lumberCapBonus: 0,
				income: 0,
				temperLevel: 0,
				armyValue: 0,
				fighters: [],
				prPool: [],
				altar: { nextBoostPct: 0, autoEnabled: false, usedInMatch: false },
				mercQueue: [],
				builderPos: { x: LTD_LANE_WIDTH / 2, y: LTD_LANE_BUILD_HEIGHT - 160 },
				prevBuilderPos: { x: LTD_LANE_WIDTH / 2, y: LTD_LANE_BUILD_HEIGHT - 160 },
				builderFacing: slotSpec.team === 'west' ? 1 : -1,
				builderState: 'idle',
				builderTargetFighterId: null,
				builderQueue: [],
				leakedThisWave: 0,
				totalLeaked: 0,
				waveClearTime: null,
				eventWins: 0,
				eventDamage: 0,
				championGoldEarned: 0,
				assignedTitles: [],
				eliminated: false,
				disconnected: false
			};

			if (this.pickMode === 'pr') {
				player.prPool = this.rollPrPoolForPlayer();
			}

			this.allPlayers.push(player);
			this.statLogLines.push(`P;${player.slot};${player.team};${player.name};${player.builderId}`);
		}

		this.announceWaveUpcoming(1);
	}

	public getRngState(): number {
		return this.rng.getState();
	}

	public getActiveCup(): LtdCupDef | null {
		return this.activeCupNumber ? (LTD_CUPS_MAP.get(this.activeCupNumber) ?? null) : null;
	}

	public getPlayerBySlot(slot: number): LtdPlayerState | undefined {
		return this.allPlayers.find((p) => p.slot === slot);
	}

	private pushChat(kind: LtdChatMessage['kind'], textUk: string, textEn: string): void {
		this.chatLog.push({
			id: `msg_${this.nextInstanceSeq++}`,
			timeSec: Math.round(this.gameTime * 10) / 10,
			kind,
			textUk,
			textEn
		});
		if (this.chatLog.length > 150) {
			this.chatLog.shift();
		}
	}

	/**
	 * Rolls 6 tier fighters for -pr mode, guaranteeing at least 1 strong fighter per tier from 04_ДАННЫЕ 2.7.
	 */
	private rollPrPoolForPlayer(): string[] {
		const pool: string[] = [];
		for (const tier of [1, 2, 3, 4, 5, 6] as const) {
			const strong = getPrStrongFightersByTier(tier);
			const all = getBaseFightersByTier(tier);
			const chosen =
				strong.length > 0 && this.rng.chance(0.75)
					? strong[this.rng.nextInt(0, strong.length)]
					: all.length > 0
						? all[this.rng.nextInt(0, all.length)]
						: strong[this.rng.nextInt(0, strong.length)];
			if (chosen) pool.push(chosen.id);
		}
		return pool;
	}

	public getAvailableFightersForPlayer(player: LtdPlayerState): string[] {
		if (this.pickMode === 'pr') {
			return player.prPool;
		}
		const builder = LTD_BUILDERS_MAP.get(player.builderId);
		if (!builder) return [];
		return [
			...builder.tierFighters[1],
			...builder.tierFighters[2],
			...builder.tierFighters[3],
			...builder.tierFighters[4],
			...builder.tierFighters[5],
			...builder.tierFighters[6]
		];
	}

	private announceWaveUpcoming(waveNum: number): void {
		const w = LTD_WAVES_MAP.get(waveNum);
		if (!w) return;
		this.pushChat(
			'wave',
			`Хвиля ${w.wave}: ${w.nameUk} (${w.traitNameUk})`,
			`Wave ${w.wave}: ${w.nameEn} (${w.traitNameEn})`
		);
	}

	public recomputePlayerArmyMetrics(player: LtdPlayerState): void {
		let val = 0;
		let food = 0;
		for (const pf of player.fighters) {
			const def = LTD_FIGHTERS_MAP.get(pf.defId);
			if (!def) continue;
			val += def.cost;
			food += def.food;
		}
		player.armyValue = val;
		player.foodUsed = food;
	}

	// ==================== PLAYER COMMANDS ====================

	public pickBuilder(slot: number, builderId: string): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		if (this.pickMode === 'pr') return false;
		if (this.wave > 1 && !this.modifiers.cb) return false;
		if (!LTD_BUILDERS_MAP.has(builderId)) return false;

		player.builderId = builderId;
		this.stateVersion++;
		return true;
	}

	public buyFighter(slot: number, defId: string, gridX: number, gridY: number): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated || player.disconnected) return false;
		if (
			this.phase === 'WAVE_ACTIVE' ||
			this.phase === 'EVENT_FIGHT' ||
			this.phase === 'BOSS_FIGHT' ||
			this.phase === 'FINAL_FIGHT'
		) {
			return false;
		}
		const allowed = this.getAvailableFightersForPlayer(player);
		if (!allowed.includes(defId)) return false;

		const def = LTD_FIGHTERS_MAP.get(defId);
		if (!def || def.upgradeFrom !== null || def.isSummon) return false;
		if (gridX < 0 || gridX >= LTD_GRID_COLS || gridY < 0 || gridY >= LTD_GRID_ROWS) return false;
		if (player.fighters.some((f) => f.gridX === gridX && f.gridY === gridY)) return false;
		if (player.gold < def.cost) return false;
		if (player.foodUsed + def.food > player.foodMax) return false;

		const maxBuild = player.isBot ? LTD_BUILDER_BUILD_TIME_BOT : LTD_BUILDER_BUILD_TIME_HUMAN;
		const instanceId = `pf_${this.nextInstanceSeq++}`;
		player.gold -= def.cost;
		player.fighters.push({
			instanceId,
			defId: def.id,
			ownerSlot: player.slot,
			gridX,
			gridY,
			temperLevel: player.temperLevel,
			totalGoldInvested: def.cost,
			isUnderConstruction: true,
			buildProgress: 0,
			maxBuildProgress: maxBuild
		});
		this.assignBuilderToFighter(player, instanceId);
		this.recomputePlayerArmyMetrics(player);
		this.stateVersion++;
		return true;
	}

	private assignBuilderToFighter(player: LtdPlayerState, fighterId: string): void {
		if (!player.builderTargetFighterId) {
			player.builderTargetFighterId = fighterId;
			player.builderState = 'moving';
		} else {
			player.builderQueue.push(fighterId);
		}
	}

	private dequeueNextBuilderTarget(player: LtdPlayerState): boolean {
		while (player.builderQueue.length > 0) {
			const nextId = player.builderQueue.shift()!;
			const next = player.fighters.find((f) => f.instanceId === nextId && f.isUnderConstruction);
			if (next) {
				player.builderTargetFighterId = next.instanceId;
				player.builderState = 'moving';
				return true;
			}
		}
		player.builderTargetFighterId = null;
		player.builderState = 'idle';
		return false;
	}

	private updateBuilders(dt: number): void {
		for (const p of this.allPlayers) {
			if (p.eliminated || p.disconnected) continue;
			p.prevBuilderPos.x = p.builderPos.x;
			p.prevBuilderPos.y = p.builderPos.y;

			let target = p.builderTargetFighterId
				? p.fighters.find((f) => f.instanceId === p.builderTargetFighterId && f.isUnderConstruction)
				: undefined;
			if (!target) {
				if (!this.dequeueNextBuilderTarget(p)) continue;
				target = p.fighters.find((f) => f.instanceId === p.builderTargetFighterId);
				if (!target) continue;
			}

			const site = ltdGridCellToLocal(target.gridX, target.gridY);
			const dx = site.x - p.builderPos.x;
			const dy = site.y - p.builderPos.y;
			const dist = Math.hypot(dx, dy);
			if (Math.abs(dx) > 2) {
				p.builderFacing = dx >= 0 ? 1 : -1;
			}

			if (dist > LTD_BUILDER_BUILD_RADIUS) {
				p.builderState = 'moving';
				const stepDist = Math.min(
					dist - LTD_BUILDER_BUILD_RADIUS * 0.6,
					LTD_BUILDER_MOVE_SPEED * dt
				);
				if (stepDist > 0 && dist > 0.001) {
					p.builderPos.x += (dx / dist) * stepDist;
					p.builderPos.y += (dy / dist) * stepDist;
				}
			} else {
				p.builderState = 'building';
				const maxProg = target.maxBuildProgress ?? LTD_BUILDER_BUILD_TIME_HUMAN;
				target.buildProgress = Math.min(maxProg, (target.buildProgress ?? 0) + dt);
				if (target.buildProgress >= maxProg) {
					target.isUnderConstruction = false;
					target.buildProgress = maxProg;
					p.builderTargetFighterId = null;
					this.dequeueNextBuilderTarget(p);
					this.stateVersion++;
				}
			}
		}
	}

	private completePendingConstructions(): void {
		for (const p of this.allPlayers) {
			let lastCompleted: { gridX: number; gridY: number } | null = null;
			for (const pf of p.fighters) {
				if (pf.isUnderConstruction) {
					pf.isUnderConstruction = false;
					pf.buildProgress = pf.maxBuildProgress ?? LTD_BUILDER_BUILD_TIME_HUMAN;
					lastCompleted = { gridX: pf.gridX, gridY: pf.gridY };
				}
			}
			if (lastCompleted && p.builderTargetFighterId) {
				const site = ltdGridCellToLocal(lastCompleted.gridX, lastCompleted.gridY);
				p.builderPos.x = site.x;
				p.builderPos.y = Math.min(LTD_LANE_BUILD_HEIGHT - 80, site.y + 36);
			}
			p.builderTargetFighterId = null;
			p.builderQueue = [];
			p.builderState = 'idle';
		}
	}

	public upgradeFighter(slot: number, instanceId: string, targetDefId: string): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		if (
			this.phase === 'WAVE_ACTIVE' ||
			this.phase === 'EVENT_FIGHT' ||
			this.phase === 'BOSS_FIGHT' ||
			this.phase === 'FINAL_FIGHT'
		) {
			return false;
		}
		const placed = player.fighters.find((f) => f.instanceId === instanceId);
		if (!placed || placed.isUnderConstruction) return false;

		const curDef = LTD_FIGHTERS_MAP.get(placed.defId);
		const nextDef = LTD_FIGHTERS_MAP.get(targetDefId);
		if (!curDef || !nextDef || !curDef.upgradesTo.includes(targetDefId)) return false;

		const cost =
			nextDef.upgradeCost > 0 ? nextDef.upgradeCost : Math.max(0, nextDef.cost - curDef.cost);
		if (player.gold < cost) return false;

		const foodDelta = Math.max(0, nextDef.food - curDef.food);
		if (player.foodUsed + foodDelta > player.foodMax) return false;

		player.gold -= cost;
		placed.defId = nextDef.id;
		placed.totalGoldInvested += cost;
		this.recomputePlayerArmyMetrics(player);
		this.stateVersion++;
		return true;
	}

	public sellFighter(slot: number, instanceId: string): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		if (
			this.phase === 'WAVE_ACTIVE' ||
			this.phase === 'EVENT_FIGHT' ||
			this.phase === 'BOSS_FIGHT' ||
			this.phase === 'FINAL_FIGHT'
		) {
			return false;
		}
		const idx = player.fighters.findIndex((f) => f.instanceId === instanceId);
		if (idx === -1) return false;

		const pf = player.fighters[idx];
		const def = LTD_FIGHTERS_MAP.get(pf.defId);
		const refundFactor = pf.isUnderConstruction
			? 1.0
			: def?.armorType === 'fort'
				? LTD_ECONOMY.sellRefundStructureFighter
				: LTD_ECONOMY.sellRefundStandard;
		const refund = Math.floor(pf.totalGoldInvested * refundFactor);
		player.gold += refund;
		if (pf.isUnderConstruction && pf.totalLumberInvested) {
			player.lumber += pf.totalLumberInvested;
		}
		player.fighters.splice(idx, 1);
		player.builderQueue = player.builderQueue.filter((id) => id !== instanceId);
		if (player.builderTargetFighterId === instanceId) {
			player.builderTargetFighterId = null;
			this.dequeueNextBuilderTarget(player);
		}
		this.recomputePlayerArmyMetrics(player);
		this.stateVersion++;
		return true;
	}

	public buildFarm(slot: number): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		if (player.foodMax >= LTD_FOOD_CEILING) return false;
		if (player.gold < LTD_FARM_GOLD_COST || player.lumber < LTD_FARM_LUMBER_COST) return false;

		player.gold -= LTD_FARM_GOLD_COST;
		player.lumber -= LTD_FARM_LUMBER_COST;
		player.farmsCount++;
		player.foodMax = Math.min(LTD_FOOD_CEILING, player.foodMax + LTD_FARM_FOOD_BONUS);
		this.stateVersion++;
		return true;
	}

	public hireLumberWorker(slot: number): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		if (player.gold < LTD_ECONOMY.lumberWorker.goldCost) return false;

		player.gold -= LTD_ECONOMY.lumberWorker.goldCost;
		player.lumberWorkersCount++;
		this.stateVersion++;
		return true;
	}

	public sendMercenary(slot: number, mercId: string): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		const merc = LTD_MERCENARIES_MAP.get(mercId);
		if (!merc) return false;
		if (player.lumber < merc.lumberCost) return false;

		const opposingTeam: MatchTeam = player.team === 'west' ? 'east' : 'west';
		const targets = this.allPlayers.filter(
			(p) => p.team === opposingTeam && !p.eliminated && !p.disconnected
		);
		const fallbackAll = this.allPlayers.filter(
			(p) => p.slot !== player.slot && !p.eliminated && !p.disconnected
		);
		const pool = targets.length > 0 ? targets : fallbackAll;
		if (pool.length === 0) return false;

		player.lumber -= merc.lumberCost;
		player.income += merc.incomeBonus;
		if (merc.lumberCounterBonus) {
			player.lumberCapBonus += merc.lumberCounterBonus;
		}
		const target = pool[(this.wave + player.slot) % pool.length];
		target.mercQueue.push(merc.id);
		this.stateVersion++;
		return true;
	}

	public setAltarBoost(
		slot: number,
		pct: 0 | 10 | 20 | 30 | 40 | 50,
		autoEnabled?: boolean
	): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		if (pct === 0) {
			player.altar.nextBoostPct = 0;
			player.altar.autoEnabled = false;
		} else {
			player.altar.nextBoostPct = pct;
			player.altar.usedInMatch = true;
			if (autoEnabled !== undefined) {
				player.altar.autoEnabled = autoEnabled;
			}
		}
		this.stateVersion++;
		return true;
	}

	public disableAltarAuto(slot: number): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		player.altar.autoEnabled = false;
		this.stateVersion++;
		return true;
	}

	public buyKingShop(slot: number, itemId: string): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		const king = this.kings[player.team];
		const res = buyKingShopItem(player, king, itemId);
		if (res.ok) this.stateVersion++;
		return res.ok;
	}

	public buyKingUpgrade(slot: number, kind: 'hp5' | 'hp1' | 'darkPresence' | 'ability1'): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		const king = this.kings[player.team];
		const res = buyKingLumberUpgrade(player, king, kind);
		if (res.ok) this.stateVersion++;
		return res.ok;
	}

	public castKingSkill(slot: number, skill: 'presence' | 'darkForces'): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		const king = this.kings[player.team];
		if (skill === 'presence') {
			if (!king.darkPresenceBought || king.mana < 300) return false;
			king.mana -= 300;
			// Damages all leaked enemies currently near the king
			for (const runtime of this.laneSessions.values()) {
				const owner = this.getPlayerBySlot(runtime.ownerSlot);
				if (owner?.team !== player.team) continue;
				for (const mob of runtime.leakedToKing) {
					if (mob.unit.alive) {
						mob.unit.hp -= 350;
						if (mob.unit.hp <= 0) {
							mob.unit.alive = false;
							mob.unit.hp = 0;
						}
					}
				}
			}
			this.stateVersion++;
			return true;
		}
		if (king.mana < 375) return false;
		king.mana -= 375;
		king.darkForcesActiveTimer = 20;
		this.stateVersion++;
		return true;
	}

	public temperArmy(slot: number): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		if (this.wave < LTD_TEMPER_UNLOCK_WAVE) return false;
		if (player.temperLevel >= LTD_ECONOMY.temper.maxLevel) return false;

		const cost = LTD_ECONOMY.temper.goldCostBase * (player.temperLevel + 1);
		if (player.gold < cost) return false;

		player.gold -= cost;
		player.temperLevel++;
		for (const pf of player.fighters) {
			pf.temperLevel = player.temperLevel;
		}
		this.stateVersion++;
		return true;
	}

	public chooseWaveReward(
		slot: number,
		choice: 'gold' | 'lumber' | 'kingHeal' | 'gamble'
	): boolean {
		if (!this.pendingReward) return false;
		if (this.pendingReward.resolvedBySlot[slot]) return false;
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;

		const wKey = String(this.pendingReward.wave);
		const goldAmt = LTD_ECONOMY.rewardChoices.goldByWave[wKey] ?? 150;
		const lumberAmt = LTD_ECONOMY.rewardChoices.lumberByWave[wKey] ?? 180;

		if (choice === 'gold') {
			player.gold += goldAmt;
		} else if (choice === 'lumber') {
			player.lumber += lumberAmt;
		} else if (choice === 'kingHeal') {
			this.kings[player.team].healsRemaining++;
		} else if (choice === 'gamble') {
			if (this.rng.chance(LTD_ECONOMY.rewardChoices.gambleChance)) {
				player.gold += Math.round(goldAmt * LTD_ECONOMY.rewardChoices.gambleMultiplier);
			}
		}

		this.pendingReward.resolvedBySlot[slot] = true;
		const active = this.allPlayers.filter((p) => !p.eliminated && !p.disconnected);
		if (active.every((p) => this.pendingReward?.resolvedBySlot[p.slot])) {
			this.pendingReward = null;
		}
		this.stateVersion++;
		return true;
	}

	public teleportBuilder(slot: number, worldX: number, worldY: number): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated) return false;
		const minX = LTD_BUILDER_TELEPORT_WALL_MARGIN;
		const maxX = Math.max(minX, LTD_LANE_WIDTH - LTD_BUILDER_TELEPORT_WALL_MARGIN);
		const minY = LTD_BUILDER_TELEPORT_WALL_MARGIN;
		const maxY = Math.max(minY, LTD_LANE_BUILD_HEIGHT - LTD_BUILDER_TELEPORT_WALL_MARGIN);
		player.builderPos.x = Math.max(minX, Math.min(maxX, Math.round(worldX)));
		player.builderPos.y = Math.max(minY, Math.min(maxY, Math.round(worldY)));
		player.prevBuilderPos.x = player.builderPos.x;
		player.prevBuilderPos.y = player.builderPos.y;
		this.stateVersion++;
		return true;
	}

	public transferResource(
		fromSlot: number,
		toSlot: number,
		kind: 'gold' | 'lumber',
		amount: number
	): boolean {
		if (amount <= 0 || !Number.isFinite(amount)) return false;
		const from = this.getPlayerBySlot(fromSlot);
		const to = this.getPlayerBySlot(toSlot);
		if (!from || !to || from.team !== to.team || from.slot === to.slot) return false;
		if (to.eliminated || to.disconnected) return false;

		const qty = Math.floor(amount);
		if (kind === 'gold') {
			if (from.gold < qty) return false;
			from.gold -= qty;
			to.gold += qty;
		} else {
			if (from.lumber < qty) return false;
			from.lumber -= qty;
			to.lumber += qty;
		}
		this.stateVersion++;
		return true;
	}

	public hireHero(slot: number, heroId: string, gridX: number, gridY: number): boolean {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.eliminated || player.disconnected) return false;
		if (
			this.phase === 'WAVE_ACTIVE' ||
			this.phase === 'EVENT_FIGHT' ||
			this.phase === 'BOSS_FIGHT' ||
			this.phase === 'FINAL_FIGHT'
		) {
			return false;
		}
		if (gridX < 0 || gridX >= LTD_GRID_COLS || gridY < 0 || gridY >= LTD_GRID_ROWS) return false;
		const hero = LTD_HEROES_MAP.get(heroId);
		if (!hero) return false;
		if (player.gold < hero.costGold || player.lumber < hero.costLumber) return false;
		if (player.foodUsed + hero.food > player.foodMax) return false;
		if (player.fighters.some((f) => f.defId === hero.id)) return false;
		if (player.fighters.some((f) => f.gridX === gridX && f.gridY === gridY)) return false;

		const maxBuild = player.isBot ? LTD_BUILDER_BUILD_TIME_BOT : LTD_BUILDER_BUILD_TIME_HUMAN;
		const instanceId = `pf_${this.nextInstanceSeq++}`;
		player.gold -= hero.costGold;
		player.lumber -= hero.costLumber;
		player.fighters.push({
			instanceId,
			defId: hero.id,
			ownerSlot: player.slot,
			gridX,
			gridY,
			temperLevel: player.temperLevel,
			totalGoldInvested: hero.costGold,
			totalLumberInvested: hero.costLumber,
			isUnderConstruction: true,
			buildProgress: 0,
			maxBuildProgress: maxBuild
		});
		this.assignBuilderToFighter(player, instanceId);
		player.armyValue += hero.costGold;
		player.foodUsed += hero.food;
		this.stateVersion++;
		return true;
	}

	public disconnectPlayer(slot: number): void {
		const player = this.getPlayerBySlot(slot);
		if (!player || player.disconnected) return;
		player.disconnected = true;
		player.fighters = [];
		player.builderTargetFighterId = null;
		player.builderQueue = [];
		player.builderState = 'idle';
		player.armyValue = 0;
		player.foodUsed = 0;
		this.laneSessions.delete(slot);
		this.statLogLines.push(`L;${Math.round(this.gameTime)};${slot};${this.wave}`);
		this.pushChat(
			'system',
			`Гравець ${player.name} вийшов з партії.`,
			`Player ${player.name} left the match.`
		);

		if (this.eventState) {
			this.eventState.matchups = this.eventState.matchups.filter(
				(m) => !m.westSlots.includes(slot) && !m.eastSlots.includes(slot)
			);
			if (this.eventState.currentMatchupIndex >= this.eventState.matchups.length) {
				this.finishCurrentEvent();
			}
		}
		this.stateVersion++;
	}

	public startWaveEarly(): boolean {
		if (this.phase !== 'PREP_INITIAL') return false;
		this.phaseTimer = 0;
		this.startWave(this.wave);
		return true;
	}

	public chooseFinalSoloDecision(decision: 'finish' | 'continue'): boolean {
		if (!this.pendingFinalSoloChoice || this.phase !== 'FINAL_PREP') return false;
		this.pendingFinalSoloChoice = false;
		if (decision === 'finish') {
			const solo = this.allPlayers.find((p) => !p.eliminated && !p.disconnected);
			this.winner = solo?.team ?? 'west';
			this.winningPlayerSlot = solo?.slot ?? null;
			this.phase = 'MATCH_OVER';
		} else {
			this.maxWave = 30;
			this.wave = 21;
			this.phase = 'PREP_INITIAL';
			this.phaseTimer = getWavePrepSeconds(21);
			this.announceWaveUpcoming(21);
		}
		this.stateVersion++;
		return true;
	}

	// ==================== SIMULATION STEPPING ====================

	private isMatchOver(): boolean {
		return Boolean(this.winner) || this.phase === 'MATCH_OVER';
	}

	public getInterpolationAlpha(): number {
		if (!this.isRunning || this.isMatchOver()) return 1;
		return Math.max(0, Math.min(1, this.stepAccumulator / LTD_SIM_TICK_DT));
	}

	public step(dt: number): void {
		if (!this.isRunning || this.isMatchOver()) return;

		this.stepAccumulator += dt * this.speed;
		let guard = 0;
		while (this.stepAccumulator >= LTD_SIM_TICK_DT && guard < 200) {
			this.stepAccumulator -= LTD_SIM_TICK_DT;
			this.stepFixed(LTD_SIM_TICK_DT);
			guard++;
			if (this.isMatchOver()) break;
		}
	}

	private stepFixed(dt: number): void {
		this.tick++;
		this.gameTime += dt;

		// Tick King passive regen, mana, dark forces timer
		for (const team of ['west', 'east'] as const) {
			const k = this.kings[team];
			if (k.darkForcesActiveTimer > 0) {
				k.darkForcesActiveTimer = Math.max(0, k.darkForcesActiveTimer - dt);
			}
			if (k.mana < k.maxMana) {
				k.mana = Math.min(k.maxMana, k.mana + 4 * dt);
			}
			const bonus = getKingBonusStats(k);
			if (bonus.hpRegenPerSec > 0 && k.hp > 0 && k.hp < k.maxHp) {
				k.hp = Math.min(k.maxHp, k.hp + bonus.hpRegenPerSec * dt);
			}
			if (k.cooldownTimer > 0) {
				k.cooldownTimer = Math.max(0, k.cooldownTimer - dt);
			}
		}

		switch (this.phase) {
			case 'PREP_INITIAL':
				this.updateBuilders(dt);
				this.phaseTimer -= dt;
				if (this.phaseTimer <= 0) {
					this.startWave(this.wave);
				}
				break;

			case 'WAVE_ACTIVE':
				this.stepActiveWave(dt);
				break;

			case 'WAVE_SUMMARY':
				this.updateBuilders(dt);
				this.phaseTimer -= dt;
				if (this.phaseTimer <= 0) {
					this.transitionAfterWaveSummary();
				}
				break;

			case 'EVENT_PREP':
			case 'BOSS_PREP':
			case 'FINAL_PREP':
				this.updateBuilders(dt);
				if (this.pendingFinalSoloChoice) break;
				this.phaseTimer -= dt;
				if (this.phaseTimer <= 0) {
					if (this.phase === 'EVENT_PREP') this.startNextEventMatchup();
					else if (this.phase === 'BOSS_PREP') this.startBossFight();
					else if (this.phase === 'FINAL_PREP') this.startFinalFight();
				}
				break;

			case 'EVENT_FIGHT':
			case 'BOSS_FIGHT':
			case 'FINAL_FIGHT':
				this.stepActiveEventFight(dt);
				break;

			case 'EVENT_SUMMARY':
				this.updateBuilders(dt);
				this.phaseTimer -= dt;
				if (this.phaseTimer <= 0) {
					this.advanceToNextWavePrep();
				}
				break;
		}
	}

	private startWave(waveNum: number): void {
		this.completePendingConstructions();

		// Kick empty-army AFK players on waves 3..19 (when multiple players exist)
		const activeList = this.allPlayers.filter((p) => !p.eliminated && !p.disconnected);
		if (waveNum >= 3 && waveNum <= 19 && activeList.length > 1) {
			for (const p of activeList) {
				if (p.armyValue < 1) {
					p.eliminated = true;
					this.pushChat(
						'system',
						`${p.name} виключений за порожню армію на хвилі ${waveNum}.`,
						`${p.name} removed for empty army on wave ${waveNum}.`
					);
				}
			}
		}

		this.phase = 'WAVE_ACTIVE';
		this.waveElapsedSec = 0;
		this.firstClearAwardedThisWave = false;
		this.laneSessions.clear();
		this.kingAttackFx = [];
		this.stateVersion++;

		const waveDef = LTD_WAVES_MAP.get(waveNum)!;
		const westCount = this.allPlayers.filter(
			(p) => p.team === 'west' && !p.eliminated && !p.disconnected
		).length;
		const eastCount = this.allPlayers.filter(
			(p) => p.team === 'east' && !p.eliminated && !p.disconnected
		).length;
		const supportBonus = waveNum === 10 ? getWave10SupportBonus(westCount, eastCount) : null;

		for (const p of this.allPlayers) {
			if (p.eliminated || p.disconnected) continue;
			p.leakedThisWave = 0;
			p.waveClearTime = null;

			const teamMembers = this.allPlayers.filter((m) => m.team === p.team);
			const idxOnTeam = Math.max(0, teamMembers.indexOf(p));
			const origin = getLtdLaneOrigin(p.laneId, p.team, idxOnTeam);

			const units: LtdCombatant[] = [];
			// Build player fighters & heroes on their lane (aligned 1:1 with gridCellToWorld)
			for (let i = 0; i < p.fighters.length; i++) {
				const pf = p.fighters[i];
				const x = (pf.gridX - LTD_GRID_COLS / 2 + 0.5) * LTD_GRID_STEP;
				const y = -(pf.gridY + 0.5) * LTD_GRID_STEP;
				const heroDef = LTD_HEROES_MAP.get(pf.defId);
				if (heroDef) {
					units.push(
						buildFighterCombatant({
							instanceId: `lane_${p.slot}_h_${i}`,
							def: {
								id: heroDef.id,
								tier: 6,
								nameUk: heroDef.nameUk,
								nameEn: heroDef.nameEn,
								cost: heroDef.costGold,
								upgradeFrom: null,
								upgradeCost: 0,
								upgradesTo: [],
								food: heroDef.food,
								role: 'ranged',
								raceTheme: heroDef.raceTheme,
								isHero: true,
								hp: heroDef.hp,
								mana: heroDef.mana,
								armor: heroDef.armor,
								armorType: heroDef.armorType,
								damageMin: heroDef.damageMin,
								damageMax: heroDef.damageMax,
								attackType: heroDef.attackType,
								cooldown: heroDef.cooldown,
								range: heroDef.range,
								speed: heroDef.speed,
								abilities: heroDef.abilities,
								auras: heroDef.auras
							},
							ownerSlot: p.slot,
							side: 'west', // Player defenders are 'west' inside their isolated lane combat
							laneId: p.laneId,
							x,
							y,
							temperLevel: pf.temperLevel,
							applyRangedDelay: true
						})
					);
					continue;
				}
				const fDef = LTD_FIGHTERS_MAP.get(pf.defId);
				if (!fDef) continue;
				units.push(
					buildFighterCombatant({
						instanceId: `lane_${p.slot}_f_${i}`,
						def: fDef,
						ownerSlot: p.slot,
						side: 'west',
						laneId: p.laneId,
						x,
						y,
						temperLevel: pf.temperLevel,
						applyRangedDelay: true
					})
				);
			}

			// Spawn wave mobs (with Altar boost, -eq modifier, swarm trait)
			const boostPct = p.altar.nextBoostPct;
			const extraMobs = Math.floor((waveDef.count * boostPct) / 100);
			let mobCount = waveDef.count + extraMobs;
			if (this.modifiers.eq) mobCount *= 10;
			const isSwarm = waveDef.traitId === 'swarm';
			if (isSwarm) mobCount *= 2;

			const baseKillGold = LTD_ECONOMY.mobKillGold[waveNum - 1] ?? 10;
			const mobGold = isSwarm ? Math.max(1, Math.floor(baseKillGold / 2)) : baseKillGold;

			for (let m = 0; m < mobCount; m++) {
				const isCarrier = (m + 1) % waveDef.traitCarrierStep === 0;
				const isFrontTank = waveDef.traitId === 'front_tanks' && m < 10;
				let mobHp = Math.round(
					waveDef.hp * waveDef.hpBalanceMult * (isSwarm ? 0.5 : 1) * (isFrontTank ? 2 : 1)
				);
				let mobDmg = Math.round(waveDef.damage * waveDef.dmgBalanceMult * (isSwarm ? 0.5 : 1));
				mobHp = Math.max(5, mobHp);
				mobDmg = Math.max(1, mobDmg);

				const shieldHp = waveDef.traitId === 'shield' ? Math.round(mobHp * 0.12) : 0;
				units.push({
					instanceId: `lane_${p.slot}_m_${m}`,
					defId: waveDef.code,
					nameUk: waveDef.nameUk,
					nameEn: waveDef.nameEn,
					ownerSlot: 0,
					side: 'east',
					laneId: p.laneId,
					x: -360 + (m % 12) * 65,
					y: 30 + Math.floor(m / 12) * 24,
					hp: mobHp,
					maxHp: mobHp,
					shieldHp,
					baseArmor: waveDef.armor,
					armorType: waveDef.armorType,
					baseDamageMin: mobDmg,
					baseDamageMax: mobDmg,
					attackType: waveDef.attackType,
					baseCooldown: waveDef.cooldown,
					cooldownTimer: 0,
					range: waveDef.range,
					baseSpeed: waveDef.speed,
					role: waveDef.range > 150 ? 'ranged' : 'melee',
					abilities: [],
					auras: [],
					mana: 0,
					maxMana: 0,
					isHero: Boolean(waveDef.isHero),
					isSummon: false,
					isBoss: false,
					isMob: true,
					isBeast: Boolean(waveDef.isBeast),
					bountyGold: mobGold,
					rangeDelayRemaining: 0,
					sprintRemaining: waveDef.traitId === 'sprint' ? 12 : 0,
					hasReincarnated: false,
					evasionPct: 0,
					thornsPct: 0,
					lifestealPct: 0,
					regenPerSec: 0,
					stunTimer: 0,
					poisonTimer: 0,
					poisonDps: 0,
					slowTimer: 0,
					slowPct: 0,
					armorShred: 0,
					armorShredTimer: 0,
					spiritFlameTimer: 0,
					waterShieldTimer: 0,
					reflectPct: isFrontTank ? 0.25 : 0,
					isTraitCarrier: isCarrier,
					traitId: waveDef.traitId,
					synergyBuffs: {
						damagePct: 0,
						attackSpeedPct: 0,
						critChance: 0,
						critMult: 1,
						reincarnateOnce: false
					},
					damageDealt: 0,
					kills: 0,
					alive: true
				});
			}

			// Spawn queued mercenaries
			for (let q = 0; q < p.mercQueue.length; q++) {
				const merc = LTD_MERCENARIES_MAP.get(p.mercQueue[q]);
				if (!merc) continue;
				units.push({
					instanceId: `lane_${p.slot}_merc_${q}`,
					defId: merc.id,
					nameUk: merc.nameUk,
					nameEn: merc.nameEn,
					ownerSlot: 0,
					side: 'east',
					laneId: p.laneId,
					x: -200 + (q % 6) * 70,
					y: 50 + Math.floor(q / 6) * 28,
					hp: merc.hp,
					maxHp: merc.hp,
					shieldHp: 0,
					baseArmor: merc.armor,
					armorType: merc.armorType,
					baseDamageMin: merc.damageMin,
					baseDamageMax: merc.damageMax,
					attackType: merc.attackType,
					baseCooldown: merc.cooldown,
					cooldownTimer: 0,
					range: merc.range,
					baseSpeed: merc.speed,
					role: merc.role,
					abilities: merc.abilities,
					auras: merc.auras,
					mana: 0,
					maxMana: 0,
					isHero: false,
					isSummon: false,
					isBoss: false,
					isMob: true,
					isBeast: false,
					bountyGold: merc.bountyGold,
					rangeDelayRemaining: 0,
					sprintRemaining: 0,
					hasReincarnated: false,
					evasionPct: 0,
					thornsPct: 0,
					lifestealPct: 0,
					regenPerSec: 0,
					stunTimer: 0,
					poisonTimer: 0,
					poisonDps: 0,
					slowTimer: 0,
					slowPct: 0,
					armorShred: 0,
					armorShredTimer: 0,
					spiritFlameTimer: 0,
					waterShieldTimer: 0,
					reflectPct: 0,
					isTraitCarrier: false,
					traitId: 'none',
					synergyBuffs: {
						damagePct: 0,
						attackSpeedPct: 0,
						critChance: 0,
						critMult: 1,
						reincarnateOnce: false
					},
					damageDealt: 0,
					kills: 0,
					alive: true
				});
			}
			p.mercQueue = [];

			// Reset single-wave altar boost unless autoEnabled
			if (!p.altar.autoEnabled) {
				p.altar.nextBoostPct = 0;
			}

			// Wave 10 support indicator for weaker side
			if (supportBonus && supportBonus.team === p.team) {
				this.pushChat(
					'wave',
					`Підмога для ${p.team === 'west' ? 'Заходу' : 'Сходу'}: +${supportBonus.lions} левів, +${supportBonus.turtles} черепах.`,
					`Support for ${p.team}: +${supportBonus.lions} lions, +${supportBonus.turtles} turtles.`
				);
			}

			const session = new LtdCombatSession(units, {
				seed: (this.rng.getState() ^ (p.slot * 7919) ^ (waveNum * 313)) >>> 0,
				timeLimitSec: 120,
				activeCup: this.getActiveCup(),
				cupDisabled: false,
				recordLog: true
			});

			this.laneSessions.set(p.slot, {
				ownerSlot: p.slot,
				laneOriginX: origin.x,
				laneOriginY: origin.y,
				laneIndexOnTeam: idxOnTeam,
				session,
				cleared: false,
				leakedToKing: []
			});
		}

		this.stateVersion++;
	}

	private stepActiveWave(dt: number): void {
		this.waveElapsedSec += dt;
		for (let i = this.kingAttackFx.length - 1; i >= 0; i--) {
			this.kingAttackFx[i].timer -= dt;
			if (this.kingAttackFx[i].timer <= 0) {
				this.kingAttackFx.splice(i, 1);
			}
		}

		let allLanesDone = true;

		for (const runtime of this.laneSessions.values()) {
			const player = this.getPlayerBySlot(runtime.ownerSlot);
			if (!player || player.eliminated || player.disconnected) continue;

			if (!runtime.cleared) {
				const prevLogLen = runtime.session.log.length;
				runtime.session.step(dt);
				// Pay player gold for any mob deaths on their lane
				for (let i = prevLogLen; i < runtime.session.log.length; i++) {
					const ev = runtime.session.log[i];
					if (ev.type === 'DEATH') {
						const dead = runtime.session.units.find((u) => u.instanceId === ev.targetId);
						if (dead && dead.side === 'east') {
							player.gold += dead.bountyGold;
						}
					}
				}

				const aliveDefenders = runtime.session.units.some((u) => u.alive && u.side === 'west');
				const aliveMobs = runtime.session.units.filter((u) => u.alive && u.side === 'east');

				if (aliveMobs.length === 0) {
					runtime.cleared = true;
					player.waveClearTime = this.waveElapsedSec;
					if (!this.firstClearAwardedThisWave && player.leakedThisWave === 0) {
						this.firstClearAwardedThisWave = true;
						const bonus = LTD_FIRST_CLEAR_GOLD_MULT * this.wave;
						player.gold += bonus;
						this.pushChat(
							'economy',
							`${player.name} першим зачистив хвилю ${this.wave} (+${bonus} золота)!`,
							`${player.name} cleared wave ${this.wave} first (+${bonus} gold)!`
						);
					}
				} else if (!aliveDefenders || runtime.session.finished) {
					// Surviving mobs leak to the team's King and march down the lane & bridge
					runtime.cleared = true;
					const laneCenterX = runtime.laneOriginX + LTD_LANE_WIDTH / 2;
					const laneRefY = runtime.laneOriginY + 180;
					const exitY = runtime.laneOriginY + LTD_LANE_BUILD_HEIGHT + 120;
					runtime.leakedToKing = aliveMobs.map((m) => {
						const wx = laneCenterX + m.x;
						const wy = laneRefY - m.y;
						return {
							unit: m,
							worldX: wx,
							worldY: wy,
							prevWorldX: wx,
							prevWorldY: wy,
							facing: m.facing ?? 1,
							waypointStage: wy < exitY ? 'lane_exit' : 'king',
							atKing: false
						};
					});
					player.leakedThisWave += aliveMobs.length;
					player.totalLeaked += aliveMobs.length;

					if (this.modifiers.gg) {
						const allies = this.allPlayers.filter(
							(al) => al.team === player.team && al.slot !== player.slot && !al.eliminated
						);
						for (const al of allies) {
							al.gold += aliveMobs.length * 2;
						}
					}
				}
			}

			// Process leaked mobs marching down the lane/bridge and fighting the King
			const aliveLeaks = runtime.leakedToKing.filter((m) => m.unit.alive);
			if (aliveLeaks.length > 0) {
				allLanesDone = false;
				const teamLaneCount = Math.max(
					1,
					this.allPlayers.filter((m) => m.team === player.team).length
				);
				const kingPos = getLtdKingWorldPos(player.team, teamLaneCount);
				const laneExitX = runtime.laneOriginX + LTD_LANE_WIDTH / 2;
				const laneExitY = runtime.laneOriginY + LTD_LANE_BUILD_HEIGHT + 120;

				const atKingMobs: LtdLeakedMob[] = [];
				for (const leak of aliveLeaks) {
					leak.prevWorldX = leak.worldX;
					leak.prevWorldY = leak.worldY;
					if (!leak.atKing) {
						const tx = leak.waypointStage === 'lane_exit' ? laneExitX : kingPos.x;
						const ty = leak.waypointStage === 'lane_exit' ? laneExitY : kingPos.y;
						const dx = tx - leak.worldX;
						const dy = ty - leak.worldY;
						if (Math.abs(dx) > 0.2) leak.facing = dx >= 0 ? 1 : -1;
						const dist = Math.hypot(dx, dy);
						const marchSpeed = Math.max(220, leak.unit.baseSpeed * 1.65);
						const stepDist = Math.min(dist, marchSpeed * dt);
						if (dist > 0.001) {
							leak.worldX += (dx / dist) * stepDist;
							leak.worldY += (dy / dist) * stepDist;
						}
						if (leak.waypointStage === 'lane_exit' && dist - stepDist <= 28) {
							leak.waypointStage = 'king';
						} else if (leak.waypointStage === 'king' && dist - stepDist <= 125) {
							leak.atKing = true;
						}
					}
					if (leak.atKing) {
						atKingMobs.push(leak);
					}
				}

				if (atKingMobs.length > 0) {
					this.stepKingVsLeaks(player, this.kings[player.team], atKingMobs, kingPos, dt);
				}
				if (this.kings[player.team].hp <= 0) {
					this.winner = player.team === 'west' ? 'east' : 'west';
					this.phase = 'MATCH_OVER';
					this.pushChat(
						'system',
						`Король ${player.team === 'west' ? 'Заходу' : 'Сходу'} загинув!`,
						`The ${player.team} King has fallen!`
					);
					this.stateVersion++;
					return;
				}
			} else if (!runtime.cleared) {
				allLanesDone = false;
			}
		}

		if (allLanesDone) {
			this.finishActiveWave();
		}
	}

	private stepKingVsLeaks(
		owner: LtdPlayerState,
		king: LtdKingState,
		leaks: LtdLeakedMob[],
		kingPos: { x: number; y: number },
		dt: number
	): void {
		const bonus = getKingBonusStats(king);
		// King attacks up to 5 leaked mobs (bounce/cleave) when cooldown ready
		if (king.cooldownTimer <= 0 && leaks.length > 0) {
			king.cooldownTimer = king.attackCooldown / (1 + bonus.attackSpeedPct);
			const kingDmg = king.baseDamage + bonus.damageBonus;
			const maxTargets = Math.min(5, leaks.length);
			for (let t = 0; t < maxTargets; t++) {
				const leak = leaks[t];
				const target = leak.unit;
				const dmg = t === 0 ? kingDmg : Math.round(kingDmg * 0.65);
				const actual = Math.min(target.hp, dmg);
				target.hp -= actual;
				if (bonus.lifestealPct > 0 && king.hp < king.maxHp) {
					king.hp = Math.min(king.maxHp, king.hp + actual * bonus.lifestealPct);
				}
				if (target.hp <= 0) {
					target.alive = false;
					target.hp = 0;
					if (this.modifiers.hg) {
						king.killGoldPool += target.bountyGold;
					} else {
						owner.gold += target.bountyGold;
					}
				}
				if (t === 0) {
					this.kingAttackFx.push({
						team: king.team,
						fromX: kingPos.x,
						fromY: kingPos.y - 16,
						toX: leak.worldX,
						toY: leak.worldY,
						timer: 0.28
					});
				}
			}
		}

		// Leaked mobs hit the King
		for (const leak of leaks) {
			const mob = leak.unit;
			if (!mob.alive) continue;
			mob.cooldownTimer -= dt;
			if (mob.cooldownTimer <= 0) {
				mob.cooldownTimer = mob.baseCooldown;
				const red =
					(0.06 * (king.armor + bonus.armorBonus)) / (1 + 0.06 * (king.armor + bonus.armorBonus));
				const dmg = Math.max(1, Math.round(mob.baseDamageMax * (1 - red)));
				king.hp = Math.max(0, king.hp - dmg);
			}
		}

		// Auto-heal when below 40% HP
		if (king.hp > 0 && king.hp < king.maxHp * 0.4 && king.healsRemaining > 0) {
			king.healsRemaining--;
			king.hp = Math.min(king.maxHp, king.hp + Math.round(king.maxHp * 0.3));
			this.pushChat(
				'system',
				`Автозцілення Короля ${king.team === 'west' ? 'Заходу' : 'Сходу'}! Залишилось: ${king.healsRemaining}`,
				`${king.team} King auto-healed! Remaining: ${king.healsRemaining}`
			);
		}
	}

	private finishActiveWave(): void {
		this.laneSessions.clear();
		this.kingAttackFx = [];
		const active = this.allPlayers.filter((p) => !p.eliminated && !p.disconnected);

		// 1. King kill pool payout split by team
		for (const team of ['west', 'east'] as const) {
			const king = this.kings[team];
			const members = active.filter((p) => p.team === team);
			if (king.killGoldPool > 0 && members.length > 0) {
				const share = Math.floor(king.killGoldPool / members.length);
				for (const m of members) m.gold += share;
			}
			king.killGoldPool = 0;
		}

		// 2. Wave reward OO[wave]
		const bonusArr = this.pickMode === 'pr' ? LTD_ECONOMY.waveBonusPR : LTD_ECONOMY.waveBonusNormal;
		const waveReward = bonusArr[this.wave - 1] ?? 100;

		// 3. Income BI + Lumber workers + Champion call
		for (const p of active) {
			p.gold += waveReward + p.income;
			if (this.modifiers.cc) {
				p.gold += p.championGoldEarned;
				p.championGoldEarned = 0;
			}
			const lumberGain = p.lumberWorkersCount * LTD_ECONOMY.lumberWorker.lumberPerWave;
			p.lumber += lumberGain;
			if (this.modifiers.ns) {
				const cap = Math.max(
					LTD_ECONOMY.lumberWorker.minStockpileCap,
					p.lumberWorkersCount * LTD_ECONOMY.lumberWorker.stockpileCapPerWorker + p.lumberCapBonus
				);
				if (p.lumber > cap) p.lumber = cap;
			}
			if (this.pickMode === 'pr') {
				p.prPool = this.rollPrPoolForPlayer();
			}
		}

		// Joke for biggest leaker
		const leakers = active
			.filter((p) => p.leakedThisWave > 0)
			.sort((a, b) => b.leakedThisWave - a.leakedThisWave);
		if (leakers.length > 0) {
			const joke = getLeakJokeForWave(this.wave);
			this.pushChat(
				'joke',
				`${leakers[0].name} пропустив ${leakers[0].leakedThisWave}: ${joke.uk}`,
				`${leakers[0].name} leaked ${leakers[0].leakedThisWave}: ${joke.en}`
			);
		}

		// King extra heal after waves 15 and 19
		if (this.wave === 15 || this.wave === 19) {
			this.kings.west.healsRemaining++;
			this.kings.east.healsRemaining++;
		}

		// Reward choice on waves 5, 10, 15, 20
		if ((LTD_REWARD_CHOICE_WAVES as readonly number[]).includes(this.wave)) {
			this.pendingReward = { wave: this.wave, resolvedBySlot: {} };
			for (const p of active) {
				if (p.isBot) {
					this.chooseWaveReward(p.slot, 'gold');
				}
			}
		}

		this.statLogLines.push(this.getControlLineD());
		this.phase = 'WAVE_SUMMARY';
		this.phaseTimer = LTD_EVENT_PAUSE_SEC;
		this.stateVersion++;
	}

	private transitionAfterWaveSummary(): void {
		const active = this.allPlayers.filter((p) => !p.eliminated && !p.disconnected);
		const westActive = active.filter((p) => p.team === 'west').length;
		const eastActive = active.filter((p) => p.team === 'east').length;

		const evKind = getScheduledEventAfterWave(
			this.wave,
			active.length,
			westActive,
			eastActive,
			Boolean(this.modifiers.allAllies)
		);

		if (evKind === 'raidBoss') {
			this.prepareRaidBoss();
			return;
		}
		if (evKind === 'tournament1x1' || evKind === 'pair2v2') {
			const matchups =
				evKind === 'tournament1x1'
					? buildTournament1x1Matchups(active)
					: buildPairBattleMatchups(active, Boolean(this.modifiers.allAllies), this.rng);
			if (matchups.length > 0) {
				this.eventState = {
					kind: evKind,
					afterWave: this.wave,
					matchups,
					currentMatchupIndex: 0,
					prepTimer: LTD_EVENT_PREP_SEC,
					fightTimer: 0,
					pauseTimer: 0,
					watchdogTimer: getEventWatchdogTimeoutSec(active.length, LTD_EVENT_PREP_SEC),
					topSideOwner: this.rng.chance(0.5) ? 'west' : 'east',
					bossLevel: 0,
					bossEnraged: false,
					bossAoeTimer: 0,
					bossAoeTargetPos: null
				};
				this.phase = 'EVENT_PREP';
				this.phaseTimer = LTD_EVENT_PREP_SEC;
				this.pushChat(
					'event',
					evKind === 'tournament1x1'
						? `Турнір 1x1 після хвилі ${this.wave}! Підготовка ${LTD_EVENT_PREP_SEC} с.`
						: `Парні бої після хвилі ${this.wave}! Підготовка ${LTD_EVENT_PREP_SEC} с.`,
					evKind === 'tournament1x1'
						? `1x1 Tournament after wave ${this.wave}! Prep ${LTD_EVENT_PREP_SEC}s.`
						: `Pair Battles after wave ${this.wave}! Prep ${LTD_EVENT_PREP_SEC}s.`
				);
				this.stateVersion++;
				return;
			}
		}

		this.advanceToNextWavePrep();
	}

	private advanceToNextWavePrep(): void {
		if (this.wave >= this.maxWave) {
			// Continuation waves completed (wave 30)
			const alive = this.allPlayers.find((p) => !p.eliminated && !p.disconnected);
			this.winner = alive?.team ?? 'west';
			this.phase = 'MATCH_OVER';
			this.stateVersion++;
			return;
		}
		this.wave++;
		this.phase = 'PREP_INITIAL';
		this.phaseTimer = getWavePrepSeconds(this.wave);
		this.announceWaveUpcoming(this.wave);
		this.stateVersion++;
	}

	private startNextEventMatchup(): void {
		this.completePendingConstructions();
		if (!this.eventState) return;
		const m = this.eventState.matchups[this.eventState.currentMatchupIndex];
		if (!m) {
			this.finishCurrentEvent();
			return;
		}

		this.eventState.topSideOwner = this.rng.chance(0.5) ? 'west' : 'east';
		const westPlayers = m.westSlots
			.map((s) => this.getPlayerBySlot(s))
			.filter((p): p is LtdPlayerState => Boolean(p));
		const eastPlayers = m.eastSlots
			.map((s) => this.getPlayerBySlot(s))
			.filter((p): p is LtdPlayerState => Boolean(p));

		const westCopies = buildArenaSideCopies(
			westPlayers,
			'west',
			this.eventState.topSideOwner,
			`ev_${this.wave}_${m.index}`
		);
		const eastCopies =
			eastPlayers.length > 0
				? buildArenaSideCopies(
						eastPlayers,
						'east',
						this.eventState.topSideOwner,
						`ev_${this.wave}_${m.index}`
					)
				: buildSoloTournamentOpponents(westPlayers[0]?.armyValue ?? 150, this.rng);

		const isTourney =
			this.eventState.kind === 'tournament1x1' || this.eventState.kind === 'finalAllies';
		this.activeArenaSession = new LtdCombatSession([...westCopies, ...eastCopies], {
			seed: (this.rng.getState() ^ (this.wave * 97) ^ (m.index * 53)) >>> 0,
			timeLimitSec: LTD_EVENT_FIGHT_LIMIT_SEC,
			activeCup: this.getActiveCup(),
			cupDisabled: isTourney,
			recordLog: true
		});
		this.phase = this.eventState.kind.startsWith('final') ? 'FINAL_FIGHT' : 'EVENT_FIGHT';
		this.stateVersion++;
	}

	private prepareRaidBoss(): void {
		const active = this.allPlayers.filter((p) => !p.eliminated && !p.disconnected);
		const sumValue = active.reduce((s, p) => s + p.armyValue, 0);
		const targetHp = LTD_BOSS_CONFIG.valueToTargetHpMult * sumValue;
		let bossLevel = LTD_BOSS_CONFIG.levels.length - 1;
		for (const lvl of LTD_BOSS_CONFIG.levels) {
			if (lvl.hp >= targetHp) {
				bossLevel = lvl.level;
				break;
			}
		}

		this.eventState = {
			kind: 'raidBoss',
			afterWave: 20,
			matchups: [
				{
					index: 0,
					westSlots: active.map((p) => p.slot),
					eastSlots: [],
					winnerSide: null,
					damageBySlot: {}
				}
			],
			currentMatchupIndex: 0,
			prepTimer: 10,
			fightTimer: 0,
			pauseTimer: 0,
			watchdogTimer: LTD_BOSS_CONFIG.timeLimitSec + 30,
			topSideOwner: 'west',
			bossLevel,
			bossEnraged: false,
			bossAoeTimer: LTD_BOSS_CONFIG.aoePauseByPhaseSec.above66,
			bossAoeTargetPos: null
		};
		this.phase = 'BOSS_PREP';
		this.phaseTimer = 10;
		this.pushChat(
			'event',
			`Рейд-Бос (рівень ${bossLevel + 1})! Усі армії об'єднуються!`,
			`Raid Boss (level ${bossLevel + 1})! All armies unite!`
		);
		this.stateVersion++;
	}

	private startBossFight(): void {
		this.completePendingConstructions();
		if (!this.eventState) return;
		const active = this.allPlayers.filter((p) => !p.eliminated && !p.disconnected);
		const copies = buildArenaSideCopies(active, 'west', 'west', 'boss_ally');
		const bossLvl = LTD_BOSS_CONFIG.levels[this.eventState.bossLevel] ?? LTD_BOSS_CONFIG.levels[0];

		const bossUnit: LtdCombatant = {
			instanceId: 'raid_boss_01',
			defId: `boss_lvl_${bossLvl.level}`,
			nameUk: `Володар Безодні Рів.${bossLvl.level + 1}`,
			nameEn: `Abyssal Raid Boss Lv.${bossLvl.level + 1}`,
			ownerSlot: 0,
			side: 'east',
			laneId: 0,
			x: 0,
			y: 450,
			hp: bossLvl.hp,
			maxHp: bossLvl.hp,
			shieldHp: 0,
			baseArmor: 10,
			armorType: 'hero',
			baseDamageMin: bossLvl.damage,
			baseDamageMax: bossLvl.damage,
			attackType: 'chaos',
			baseCooldown: LTD_BOSS_ATTACK_CD,
			cooldownTimer: 0,
			range: 140,
			baseSpeed: 135,
			role: 'melee',
			abilities: [],
			auras: [],
			mana: 0,
			maxMana: 0,
			isHero: true,
			isSummon: false,
			isBoss: true,
			isMob: false,
			isBeast: false,
			bountyGold: 0,
			rangeDelayRemaining: 0,
			sprintRemaining: 0,
			hasReincarnated: false,
			evasionPct: 0,
			thornsPct: 0,
			lifestealPct: 0,
			regenPerSec: 0,
			stunTimer: 0,
			poisonTimer: 0,
			poisonDps: 0,
			slowTimer: 0,
			slowPct: 0,
			armorShred: 0,
			armorShredTimer: 0,
			spiritFlameTimer: 0,
			waterShieldTimer: 0,
			reflectPct: 0,
			isTraitCarrier: false,
			traitId: 'none',
			synergyBuffs: {
				damagePct: 0,
				attackSpeedPct: 0,
				critChance: 0,
				critMult: 1,
				reincarnateOnce: false
			},
			damageDealt: 0,
			kills: 0,
			alive: true
		};

		this.activeArenaSession = new LtdCombatSession([...copies, bossUnit], {
			seed: (this.rng.getState() ^ 0xbeef20) >>> 0,
			timeLimitSec: LTD_BOSS_CONFIG.timeLimitSec,
			activeCup: this.getActiveCup(),
			cupDisabled: false,
			bossMode: true,
			recordLog: false
		});
		this.phase = 'BOSS_FIGHT';
		this.stateVersion++;
	}

	private prepareFinalEvent(): void {
		const active = this.allPlayers.filter((p) => !p.eliminated && !p.disconnected);
		if (active.length <= 1) {
			this.eventState = {
				kind: 'finalSolo',
				afterWave: 20,
				matchups: [],
				currentMatchupIndex: 0,
				prepTimer: 0,
				fightTimer: 0,
				pauseTimer: 0,
				watchdogTimer: 0,
				topSideOwner: 'west',
				bossLevel: 0,
				bossEnraged: false,
				bossAoeTimer: 0,
				bossAoeTargetPos: null
			};
			this.phase = 'FINAL_PREP';
			this.pendingFinalSoloChoice = true;
			this.stateVersion++;
			return;
		}

		const isAllies = Boolean(this.modifiers.allAllies);
		const west = active.filter((p) => p.team === 'west');
		const east = active.filter((p) => p.team === 'east');
		const useTeamFinal = !isAllies && west.length > 0 && east.length > 0;

		const matchups = useTeamFinal
			? [
					{
						index: 0,
						westSlots: west.map((p) => p.slot),
						eastSlots: east.map((p) => p.slot),
						winnerSide: null,
						damageBySlot: {}
					}
				]
			: buildTournament1x1Matchups(active);

		this.eventState = {
			kind: useTeamFinal ? 'finalTeam' : 'finalAllies',
			afterWave: 20,
			matchups,
			currentMatchupIndex: 0,
			prepTimer: LTD_EVENT_PREP_SEC,
			fightTimer: 0,
			pauseTimer: 0,
			watchdogTimer: getEventWatchdogTimeoutSec(active.length, LTD_EVENT_PREP_SEC),
			topSideOwner: this.rng.chance(0.5) ? 'west' : 'east',
			bossLevel: 0,
			bossEnraged: false,
			bossAoeTimer: 0,
			bossAoeTargetPos: null
		};
		this.phase = 'FINAL_PREP';
		this.phaseTimer = LTD_EVENT_PREP_SEC;
		this.pushChat(
			'event',
			`ФІНАЛ через ${LTD_EVENT_PREP_SEC} с!`,
			`FINAL in ${LTD_EVENT_PREP_SEC}s!`
		);
		this.stateVersion++;
	}

	private startFinalFight(): void {
		this.startNextEventMatchup();
	}

	private stepActiveEventFight(dt: number): void {
		if (!this.eventState) return;
		this.eventState.watchdogTimer -= dt;
		if (this.eventState.pauseTimer > 0) {
			this.eventState.pauseTimer -= dt;
			if (this.eventState.pauseTimer <= 0) {
				this.startNextEventMatchup();
			}
			return;
		}
		if (!this.activeArenaSession) return;

		this.activeArenaSession.step(dt);
		if (this.activeArenaSession.finished || this.eventState.watchdogTimer <= 0) {
			const res = this.activeArenaSession.getResult();
			const m = this.eventState.matchups[this.eventState.currentMatchupIndex];
			if (m) {
				m.winnerSide = res.winnerSide === 'draw' ? 'west' : res.winnerSide;
				m.damageBySlot = { ...res.damageBySlot };
				for (const [slotStr, dmg] of Object.entries(res.damageBySlot)) {
					const p = this.getPlayerBySlot(Number(slotStr));
					if (p) p.eventDamage += Math.round(dmg);
				}
				const winSlots = m.winnerSide === 'west' ? m.westSlots : m.eastSlots;
				if (this.eventState.kind !== 'raidBoss') {
					for (const s of winSlots) {
						const p = this.getPlayerBySlot(s);
						if (p) p.eventWins++;
					}
				}
			}

			this.activeArenaSession = null;
			this.eventState.currentMatchupIndex++;
			if (this.eventState.currentMatchupIndex >= this.eventState.matchups.length) {
				this.finishCurrentEvent();
			} else {
				this.eventState.pauseTimer = LTD_EVENT_PAUSE_SEC;
			}
		}
	}

	private finishCurrentEvent(): void {
		if (!this.eventState) return;
		const ev = this.eventState;

		if (ev.kind === 'raidBoss') {
			this.eventState = null;
			this.prepareFinalEvent();
			return;
		}

		if (ev.kind === 'finalTeam') {
			const finalMatch = ev.matchups[0];
			this.winner = finalMatch?.winnerSide ?? 'west';
			this.phase = 'MATCH_OVER';
			this.eventState = null;
			this.pushChat(
				'event',
				`Перемога сторони ${this.winner === 'west' ? 'Заходу' : 'Сходу'} у Фіналі!`,
				`${this.winner} team wins the Final together!`
			);
			this.stateVersion++;
			return;
		}

		if (ev.kind === 'finalAllies') {
			const wins = new Map<number, number>();
			for (const m of ev.matchups) {
				const winners = m.winnerSide === 'west' ? m.westSlots : m.eastSlots;
				for (const s of winners) wins.set(s, (wins.get(s) ?? 0) + 1);
			}
			const sorted = this.allPlayers
				.filter((p) => !p.eliminated && !p.disconnected)
				.sort(
					(a, b) =>
						(wins.get(b.slot) ?? 0) - (wins.get(a.slot) ?? 0) || b.eventDamage - a.eventDamage
				);
			const champ = sorted[0];
			this.winner = champ?.team ?? 'west';
			this.winningPlayerSlot = champ?.slot ?? null;
			this.phase = 'MATCH_OVER';
			this.eventState = null;
			this.stateVersion++;
			return;
		}

		if (ev.kind === 'tournament1x1') {
			this.tournamentCount = Math.min(6, this.tournamentCount + 1);
			const tourneyWins = new Map<number, number>();
			for (const m of ev.matchups) {
				const winners = m.winnerSide === 'west' ? m.westSlots : m.eastSlots;
				for (const s of winners) tourneyWins.set(s, (tourneyWins.get(s) ?? 0) + 1);
			}
			const sorted = this.allPlayers
				.filter((p) => !p.eliminated && !p.disconnected)
				.sort(
					(a, b) =>
						(tourneyWins.get(b.slot) ?? 0) - (tourneyWins.get(a.slot) ?? 0) ||
						b.eventDamage - a.eventDamage
				);
			const winnerSlot = sorted[0]?.slot ?? null;
			this.activeCupNumber = this.tournamentCount;
			const cup = this.getActiveCup();
			if (cup && sorted[0]) {
				this.pushChat(
					'cup',
					`${sorted[0].name} отримує ${cup.nameUk}!`,
					`${sorted[0].name} receives ${cup.nameEn}!`
				);
			}
			const titles = assignTournamentTitles(this.allPlayers, winnerSlot, this.usedTitles);
			for (const tAssign of titles) {
				const pl = this.getPlayerBySlot(tAssign.slot);
				if (pl) {
					this.pushChat(
						'title',
						`${pl.name}: ${tAssign.titleUk}`,
						`${pl.name}: ${tAssign.titleEn}`
					);
				}
			}
		}

		this.eventState = null;
		this.phase = 'EVENT_SUMMARY';
		this.phaseTimer = LTD_SUMMARY_PAUSE_SEC;
		this.stateVersion++;
	}

	public getControlLineD(): string {
		let unitCount = 0;
		let coordSum = 0;
		const golds: number[] = [];
		for (const p of this.allPlayers) {
			golds.push(p.gold);
			unitCount += p.fighters.length;
			for (const f of p.fighters) {
				coordSum += f.gridX + f.gridY;
			}
		}
		return `D;${this.wave};${unitCount};${coordSum};${golds.join(',')}`;
	}

	public exportSnapshot(): LtdSimulationSnapshot {
		return structuredClone({
			tick: this.tick,
			gameTime: this.gameTime,
			waveElapsedSec: this.waveElapsedSec,
			isRunning: this.isRunning,
			speed: this.speed,
			wave: this.wave,
			maxWave: this.maxWave,
			phase: this.phase,
			phaseTimer: this.phaseTimer,
			winner: this.winner,
			winningPlayerSlot: this.winningPlayerSlot,
			activeCupNumber: this.activeCupNumber,
			tournamentCount: this.tournamentCount,
			pendingFinalSoloChoice: this.pendingFinalSoloChoice,
			players: this.allPlayers,
			kings: this.kings,
			eventState: this.eventState,
			pendingReward: this.pendingReward,
			usedTitles: [...this.usedTitles],
			rngState: this.rng.getState(),
			nextInstanceSeq: this.nextInstanceSeq
		});
	}

	public restoreSnapshot(snapshot: LtdSimulationSnapshot): void {
		const snap = structuredClone(snapshot);
		this.tick = snap.tick;
		this.gameTime = snap.gameTime;
		this.waveElapsedSec = snap.waveElapsedSec;
		this.isRunning = snap.isRunning;
		this.speed = snap.speed;
		this.wave = snap.wave;
		this.maxWave = snap.maxWave;
		this.phase = snap.phase;
		this.phaseTimer = snap.phaseTimer;
		this.winner = snap.winner;
		this.winningPlayerSlot = snap.winningPlayerSlot;
		this.activeCupNumber = snap.activeCupNumber;
		this.tournamentCount = snap.tournamentCount;
		this.pendingFinalSoloChoice = snap.pendingFinalSoloChoice;
		this.allPlayers = snap.players;
		this.kings = snap.kings;
		this.eventState = snap.eventState;
		this.pendingReward = snap.pendingReward;
		this.usedTitles = new Set(snap.usedTitles);
		this.rng.setState(snap.rngState);
		this.nextInstanceSeq = snap.nextInstanceSeq;
		this.laneSessions.clear();
		this.kingAttackFx = [];
		this.activeArenaSession = null;
		this.stateVersion++;
	}
}
