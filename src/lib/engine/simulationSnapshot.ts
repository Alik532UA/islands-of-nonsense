import type { Simulation, DebrisItem } from './simulation';
import type {
	Building,
	BuildingPerformance,
	Castle,
	CombatVfxEvent,
	Corpse,
	FloatingText,
	GoldCoin,
	GroundItem,
	InventoryItem,
	Lane,
	LightningEffect,
	MatchTeam,
	PlayerState,
	Projectile,
	Unit,
	WorkerState
} from './types';
import type { CoinMode, DecorationObstacle } from './constants';
import type { GameModeConfig } from './gameModes';
import { BotAI } from './botAI';

export interface SimulationPrivateSnapshotState {
	rngState: number;
	lastCastleHpSnapshot: Record<MatchTeam, number>;
	nextCombatVfxId: number;
	nextGroundItemSeq: number;
}

export interface SimulationBotSnapshot {
	team: MatchTeam;
	slot: number | undefined;
	decisionTimer: number;
	lastBotCannonFireTime: number;
}

export interface SimulationSnapshot {
	tick: number;
	gameTime: number;
	isRunning: boolean;
	speed: number;
	round: number;
	targetWins: number;
	score: Record<MatchTeam, number>;
	winner: MatchTeam | null;
	roundWinner: MatchTeam | null;
	matchWinner: MatchTeam | null;
	teamSize: number;
	bannedRaces: string[];
	gameModeConfig: GameModeConfig;
	castles: Record<MatchTeam, Castle>;
	allPlayers: PlayerState[];
	units: Unit[];
	buildings: Building[];
	projectiles: Projectile[];
	floatingTexts: FloatingText[];
	debris: DebrisItem[];
	corpses: Corpse[];
	decorations: DecorationObstacle[];
	decorationSeed: number;
	incomeTimer: number;
	incomeInterval: number;
	raceSkillCooldown: Record<MatchTeam, number>;
	castleInvulnerableTimer: Record<MatchTeam, number>;
	castleOverchargeTimer: Record<MatchTeam, number>;
	castleCannonUpgraded: Record<MatchTeam, boolean>;
	castleCannonAutoMode: Record<MatchTeam, 'short' | 'long' | null>;
	castleCannonAutoPlayerSlot: Record<MatchTeam, number | undefined>;
	itemCooldowns: Record<MatchTeam, Record<string, number>>;
	rescueStrikeCooldown: Record<MatchTeam, number>;
	teamBotRescueCooldown: Record<MatchTeam, number>;
	castleHpLossRate: Record<MatchTeam, number>;
	greatAssemblyTimer: Record<MatchTeam, number>;
	rescueStrikeEffects: Simulation['rescueStrikeEffects'];
	splashEffects: Simulation['splashEffects'];
	lightningEffects: LightningEffect[];
	combatVfx: CombatVfxEvent[];
	bossSpawnTimer: number;
	bossIndex: number;
	lastBossLane: Lane;
	lastBossId: number;
	activeBossInstanceId: string | null;
	goldCoins: GoldCoin[];
	groundItems: GroundItem[];
	coinSpawnTimer: number;
	coinSpawnInterval: number;
	coinMode: CoinMode;
	buildingStats: Record<string, BuildingPerformance>;
	lastCastleAttackAlert: Record<MatchTeam, number>;
	lastLowCastleHpAlert: Record<MatchTeam, number>;
	brokenBridge: 'top' | 'mid' | 'bottom' | null;
	bridgeRepairProgress: number;
	lastBotBridgeRepairTime: Record<MatchTeam, number>;
	nextUnitId: number;
	nextBuildingId: number;
	nextProjectileId: number;
	nextTextId: number;
	nextCoinId: number;
	nextCorpseId: number;
	nextDebrisId: number;
	castleCooldowns: Record<MatchTeam, number>;
	incomeCarry: [string, number][];
	bots: SimulationBotSnapshot[];
	privateState: SimulationPrivateSnapshotState;
}

function cloneShallowArray<T extends object>(items: readonly T[]): T[] {
	const out = new Array<T>(items.length);
	for (let i = 0; i < items.length; i++) {
		out[i] = { ...items[i] };
	}
	return out;
}

function cloneTeamNumberRecord(record: Record<MatchTeam, number>): Record<MatchTeam, number> {
	return { west: record.west, east: record.east };
}

function cloneTeamBooleanRecord(record: Record<MatchTeam, boolean>): Record<MatchTeam, boolean> {
	return { west: record.west, east: record.east };
}

function cloneInventoryItem(item: InventoryItem): InventoryItem {
	return item.autoAttack ? { ...item, autoAttack: { ...item.autoAttack } } : { ...item };
}

function cloneWorkerState(worker: WorkerState): WorkerState {
	return {
		...worker,
		path: worker.path ? cloneShallowArray(worker.path) : undefined,
		buildQueue: worker.buildQueue ? [...worker.buildQueue] : undefined,
		pendingRescueStrike: worker.pendingRescueStrike
			? { ...worker.pendingRescueStrike }
			: worker.pendingRescueStrike,
		inventory: worker.inventory
			? worker.inventory.map((slot) => (slot ? cloneInventoryItem(slot) : null))
			: undefined,
		pendingItemOrder: worker.pendingItemOrder
			? { ...worker.pendingItemOrder }
			: worker.pendingItemOrder
	};
}

function clonePlayerState(player: PlayerState): PlayerState {
	return {
		...player,
		color: { ...player.color },
		forge: { ...player.forge },
		worker: player.worker ? cloneWorkerState(player.worker) : undefined,
		stats: {
			...player.stats,
			damageByAttackType: player.stats.damageByAttackType
				? { ...player.stats.damageByAttackType }
				: undefined,
			damageByArmorType: player.stats.damageByArmorType
				? { ...player.stats.damageByArmorType }
				: undefined
		}
	};
}

function cloneUnit(unit: Unit): Unit {
	return {
		...unit,
		path: unit.path ? cloneShallowArray(unit.path) : undefined,
		buffs: unit.buffs ? cloneShallowArray(unit.buffs) : undefined,
		abilities: unit.abilities ? [...unit.abilities] : undefined
	};
}

function cloneBuilding(building: Building): Building {
	return {
		...building,
		aura: building.aura ? { ...building.aura } : undefined
	};
}

function cloneCastle(castle: Castle): Castle {
	return {
		...castle,
		color: castle.color ? { ...castle.color } : undefined
	};
}

function cloneBuildingStats(
	stats: Record<string, BuildingPerformance>
): Record<string, BuildingPerformance> {
	const out: Record<string, BuildingPerformance> = {};
	for (const key in stats) {
		out[key] = { ...stats[key] };
	}
	return out;
}

function cloneSnapshotData(
	source: {
		tick: number;
		gameTime: number;
		isRunning: boolean;
		speed: number;
		round: number;
		targetWins: number;
		score: Record<MatchTeam, number>;
		winner: MatchTeam | null;
		roundWinner: MatchTeam | null;
		matchWinner: MatchTeam | null;
		teamSize: number;
		bannedRaces: string[];
		gameModeConfig: GameModeConfig;
		castles: Record<MatchTeam, Castle>;
		allPlayers: PlayerState[];
		units: Unit[];
		buildings: Building[];
		projectiles: Projectile[];
		floatingTexts: FloatingText[];
		debris: DebrisItem[];
		corpses: Corpse[];
		decorations: DecorationObstacle[];
		decorationSeed: number;
		incomeTimer: number;
		incomeInterval: number;
		raceSkillCooldown: Record<MatchTeam, number>;
		castleInvulnerableTimer: Record<MatchTeam, number>;
		castleOverchargeTimer: Record<MatchTeam, number>;
		castleCannonUpgraded: Record<MatchTeam, boolean>;
		castleCannonAutoMode: Record<MatchTeam, 'short' | 'long' | null>;
		castleCannonAutoPlayerSlot: Record<MatchTeam, number | undefined>;
		itemCooldowns: Record<MatchTeam, Record<string, number>>;
		rescueStrikeCooldown: Record<MatchTeam, number>;
		teamBotRescueCooldown: Record<MatchTeam, number>;
		castleHpLossRate: Record<MatchTeam, number>;
		greatAssemblyTimer: Record<MatchTeam, number>;
		rescueStrikeEffects: Simulation['rescueStrikeEffects'];
		splashEffects: Simulation['splashEffects'];
		lightningEffects: LightningEffect[];
		combatVfx: CombatVfxEvent[];
		bossSpawnTimer: number;
		bossIndex: number;
		lastBossLane: Lane;
		lastBossId: number;
		activeBossInstanceId: string | null;
		goldCoins: GoldCoin[];
		groundItems: GroundItem[];
		coinSpawnTimer: number;
		coinSpawnInterval: number;
		coinMode: CoinMode;
		buildingStats: Record<string, BuildingPerformance>;
		lastCastleAttackAlert: Record<MatchTeam, number>;
		lastLowCastleHpAlert: Record<MatchTeam, number>;
		brokenBridge: 'top' | 'mid' | 'bottom' | null;
		bridgeRepairProgress: number;
		lastBotBridgeRepairTime: Record<MatchTeam, number>;
		nextUnitId: number;
		nextBuildingId: number;
		nextProjectileId: number;
		nextTextId: number;
		nextCoinId: number;
		nextCorpseId: number;
		nextDebrisId: number;
	},
	castleCooldowns: Record<MatchTeam, number>,
	incomeCarry: readonly [string, number][],
	bots: readonly SimulationBotSnapshot[],
	privateState: SimulationPrivateSnapshotState
): SimulationSnapshot {
	return {
		tick: source.tick,
		gameTime: source.gameTime,
		isRunning: source.isRunning,
		speed: source.speed,
		round: source.round,
		targetWins: source.targetWins,
		score: cloneTeamNumberRecord(source.score),
		winner: source.winner,
		roundWinner: source.roundWinner,
		matchWinner: source.matchWinner,
		teamSize: source.teamSize,
		bannedRaces: [...source.bannedRaces],
		gameModeConfig: {
			...source.gameModeConfig,
			bannedRaces: source.gameModeConfig.bannedRaces
				? [...source.gameModeConfig.bannedRaces]
				: undefined
		},
		castles: {
			west: cloneCastle(source.castles.west),
			east: cloneCastle(source.castles.east)
		},
		allPlayers: source.allPlayers.map(clonePlayerState),
		units: source.units.map(cloneUnit),
		buildings: source.buildings.map(cloneBuilding),
		projectiles: cloneShallowArray(source.projectiles),
		floatingTexts: cloneShallowArray(source.floatingTexts),
		debris: cloneShallowArray(source.debris),
		corpses: cloneShallowArray(source.corpses),
		decorations: cloneShallowArray(source.decorations),
		decorationSeed: source.decorationSeed,
		incomeTimer: source.incomeTimer,
		incomeInterval: source.incomeInterval,
		raceSkillCooldown: cloneTeamNumberRecord(source.raceSkillCooldown),
		castleInvulnerableTimer: cloneTeamNumberRecord(source.castleInvulnerableTimer),
		castleOverchargeTimer: cloneTeamNumberRecord(source.castleOverchargeTimer),
		castleCannonUpgraded: cloneTeamBooleanRecord(source.castleCannonUpgraded),
		castleCannonAutoMode: {
			west: source.castleCannonAutoMode.west,
			east: source.castleCannonAutoMode.east
		},
		castleCannonAutoPlayerSlot: {
			west: source.castleCannonAutoPlayerSlot.west,
			east: source.castleCannonAutoPlayerSlot.east
		},
		itemCooldowns: {
			west: { ...source.itemCooldowns.west },
			east: { ...source.itemCooldowns.east }
		},
		rescueStrikeCooldown: cloneTeamNumberRecord(source.rescueStrikeCooldown),
		teamBotRescueCooldown: cloneTeamNumberRecord(source.teamBotRescueCooldown),
		castleHpLossRate: cloneTeamNumberRecord(source.castleHpLossRate),
		greatAssemblyTimer: cloneTeamNumberRecord(source.greatAssemblyTimer),
		rescueStrikeEffects: cloneShallowArray(source.rescueStrikeEffects),
		splashEffects: cloneShallowArray(source.splashEffects),
		lightningEffects: cloneShallowArray(source.lightningEffects),
		combatVfx: cloneShallowArray(source.combatVfx),
		bossSpawnTimer: source.bossSpawnTimer,
		bossIndex: source.bossIndex,
		lastBossLane: source.lastBossLane,
		lastBossId: source.lastBossId,
		activeBossInstanceId: source.activeBossInstanceId,
		goldCoins: cloneShallowArray(source.goldCoins),
		groundItems: source.groundItems.map((gi) => ({
			...gi,
			item: cloneInventoryItem(gi.item)
		})),
		coinSpawnTimer: source.coinSpawnTimer,
		coinSpawnInterval: source.coinSpawnInterval,
		coinMode: source.coinMode,
		buildingStats: cloneBuildingStats(source.buildingStats),
		lastCastleAttackAlert: cloneTeamNumberRecord(source.lastCastleAttackAlert),
		lastLowCastleHpAlert: cloneTeamNumberRecord(source.lastLowCastleHpAlert),
		brokenBridge: source.brokenBridge,
		bridgeRepairProgress: source.bridgeRepairProgress,
		lastBotBridgeRepairTime: cloneTeamNumberRecord(source.lastBotBridgeRepairTime),
		nextUnitId: source.nextUnitId,
		nextBuildingId: source.nextBuildingId,
		nextProjectileId: source.nextProjectileId,
		nextTextId: source.nextTextId,
		nextCoinId: source.nextCoinId,
		nextCorpseId: source.nextCorpseId,
		nextDebrisId: source.nextDebrisId,
		castleCooldowns: cloneTeamNumberRecord(castleCooldowns),
		incomeCarry: incomeCarry.map(([key, val]) => [key, val] as [string, number]),
		bots: cloneShallowArray(bots),
		privateState: {
			rngState: privateState.rngState,
			lastCastleHpSnapshot: cloneTeamNumberRecord(privateState.lastCastleHpSnapshot),
			nextCombatVfxId: privateState.nextCombatVfxId,
			nextGroundItemSeq: privateState.nextGroundItemSeq
		}
	};
}

/**
 * Captures an isolated deterministic snapshot of all simulation and subsystem state
 * using typed structural cloning (avoiding generic structuredClone overhead).
 */
export function exportSimulationSnapshot(
	sim: Simulation,
	privateState: SimulationPrivateSnapshotState
): SimulationSnapshot {
	return cloneSnapshotData(
		sim,
		sim.combatSystem.defenseSystem.castleCooldowns,
		sim.economySystem.exportCarryState(),
		sim.bots.map((bot) => bot.getChecksumState()),
		privateState
	);
}

/**
 * Restores a previously exported snapshot in-place, rebinding team/bot references and spatial grid.
 */
export function restoreSimulationSnapshot(
	sim: Simulation,
	rawSnapshot: SimulationSnapshot,
	applyPrivateState: (privateState: SimulationPrivateSnapshotState) => void
): void {
	const snap = cloneSnapshotData(
		rawSnapshot,
		rawSnapshot.castleCooldowns,
		rawSnapshot.incomeCarry,
		rawSnapshot.bots,
		rawSnapshot.privateState
	);

	sim.tick = snap.tick;
	sim.gameTime = snap.gameTime;
	sim.isRunning = snap.isRunning;
	sim.speed = snap.speed;
	sim.round = snap.round;
	sim.targetWins = snap.targetWins;
	sim.score = snap.score;
	sim.winner = snap.winner;
	sim.roundWinner = snap.roundWinner;
	sim.matchWinner = snap.matchWinner;
	sim.teamSize = snap.teamSize;
	sim.bannedRaces = snap.bannedRaces;
	sim.gameModeConfig = snap.gameModeConfig;
	sim.castles = snap.castles;
	sim.allPlayers = snap.allPlayers;
	sim.teamMembers = {
		west: sim.allPlayers.filter((p) => p.team === 'west'),
		east: sim.allPlayers.filter((p) => p.team === 'east')
	};
	sim.players = {
		west: sim.teamMembers.west[0],
		east: sim.teamMembers.east[0]
	};
	sim.units = snap.units;
	sim.buildings = snap.buildings;
	sim.projectiles = snap.projectiles;
	sim.floatingTexts = snap.floatingTexts;
	sim.debris = snap.debris;
	sim.corpses = snap.corpses;
	sim.decorations = snap.decorations;
	sim.decorationSeed = snap.decorationSeed;
	sim.incomeTimer = snap.incomeTimer;
	sim.incomeInterval = snap.incomeInterval;
	sim.raceSkillCooldown = snap.raceSkillCooldown;
	sim.castleInvulnerableTimer = snap.castleInvulnerableTimer;
	sim.castleOverchargeTimer = snap.castleOverchargeTimer;
	sim.castleCannonUpgraded = snap.castleCannonUpgraded;
	sim.castleCannonAutoMode = snap.castleCannonAutoMode;
	sim.castleCannonAutoPlayerSlot = snap.castleCannonAutoPlayerSlot;
	sim.itemCooldowns = snap.itemCooldowns;
	sim.rescueStrikeCooldown = snap.rescueStrikeCooldown;
	sim.teamBotRescueCooldown = snap.teamBotRescueCooldown;
	sim.castleHpLossRate = snap.castleHpLossRate;
	sim.greatAssemblyTimer = snap.greatAssemblyTimer;
	sim.rescueStrikeEffects = snap.rescueStrikeEffects;
	sim.splashEffects = snap.splashEffects;
	sim.lightningEffects = snap.lightningEffects;
	sim.combatVfx = snap.combatVfx;
	sim.bossSpawnTimer = snap.bossSpawnTimer;
	sim.bossIndex = snap.bossIndex;
	sim.lastBossLane = snap.lastBossLane;
	sim.lastBossId = snap.lastBossId;
	sim.activeBossInstanceId = snap.activeBossInstanceId;
	sim.goldCoins = snap.goldCoins;
	sim.groundItems = snap.groundItems;
	sim.coinSpawnTimer = snap.coinSpawnTimer;
	sim.coinSpawnInterval = snap.coinSpawnInterval;
	sim.coinMode = snap.coinMode;
	sim.buildingStats = snap.buildingStats;
	sim.lastCastleAttackAlert = snap.lastCastleAttackAlert;
	sim.lastLowCastleHpAlert = snap.lastLowCastleHpAlert;
	sim.brokenBridge = snap.brokenBridge;
	sim.bridgeRepairProgress = snap.bridgeRepairProgress;
	sim.lastBotBridgeRepairTime = snap.lastBotBridgeRepairTime;
	sim.nextUnitId = snap.nextUnitId;
	sim.nextBuildingId = snap.nextBuildingId;
	sim.nextProjectileId = snap.nextProjectileId;
	sim.nextTextId = snap.nextTextId;
	sim.nextCoinId = snap.nextCoinId;
	sim.nextCorpseId = snap.nextCorpseId;
	sim.nextDebrisId = snap.nextDebrisId;

	sim.combatSystem.defenseSystem.castleCooldowns = snap.castleCooldowns;
	sim.economySystem.restoreCarryState(snap.incomeCarry);

	sim.bots = snap.bots.map((botSnap) => {
		const matchedPlayer =
			typeof botSnap.slot === 'number'
				? sim.allPlayers.find((p) => p.slot === botSnap.slot)
				: sim.players[botSnap.team];
		const bot = new BotAI(sim, botSnap.team, matchedPlayer);
		bot.restoreSnapshotState(botSnap.decisionTimer, matchedPlayer, botSnap.lastBotCannonFireTime);
		return bot;
	});

	sim.spatialGrid.clear();
	for (const unit of sim.units) {
		if (unit.state !== 'DEAD') {
			sim.spatialGrid.insert(unit);
		}
	}

	applyPrivateState(snap.privateState);
	sim.notifyStateChanged();
}
