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
	Lane,
	LightningEffect,
	MatchTeam,
	PlayerState,
	Projectile,
	Unit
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

/**
 * Captures an isolated deterministic snapshot of all simulation and subsystem state.
 */
export function exportSimulationSnapshot(
	sim: Simulation,
	privateState: SimulationPrivateSnapshotState
): SimulationSnapshot {
	return structuredClone({
		tick: sim.tick,
		gameTime: sim.gameTime,
		isRunning: sim.isRunning,
		speed: sim.speed,
		round: sim.round,
		targetWins: sim.targetWins,
		score: sim.score,
		winner: sim.winner,
		roundWinner: sim.roundWinner,
		matchWinner: sim.matchWinner,
		teamSize: sim.teamSize,
		bannedRaces: sim.bannedRaces,
		gameModeConfig: sim.gameModeConfig,
		castles: sim.castles,
		allPlayers: sim.allPlayers,
		units: sim.units,
		buildings: sim.buildings,
		projectiles: sim.projectiles,
		floatingTexts: sim.floatingTexts,
		debris: sim.debris,
		corpses: sim.corpses,
		decorations: sim.decorations,
		decorationSeed: sim.decorationSeed,
		incomeTimer: sim.incomeTimer,
		incomeInterval: sim.incomeInterval,
		raceSkillCooldown: sim.raceSkillCooldown,
		castleInvulnerableTimer: sim.castleInvulnerableTimer,
		castleOverchargeTimer: sim.castleOverchargeTimer,
		castleCannonUpgraded: sim.castleCannonUpgraded,
		castleCannonAutoMode: sim.castleCannonAutoMode,
		castleCannonAutoPlayerSlot: sim.castleCannonAutoPlayerSlot,
		itemCooldowns: sim.itemCooldowns,
		rescueStrikeCooldown: sim.rescueStrikeCooldown,
		teamBotRescueCooldown: sim.teamBotRescueCooldown,
		castleHpLossRate: sim.castleHpLossRate,
		greatAssemblyTimer: sim.greatAssemblyTimer,
		rescueStrikeEffects: sim.rescueStrikeEffects,
		splashEffects: sim.splashEffects,
		lightningEffects: sim.lightningEffects,
		combatVfx: sim.combatVfx,
		bossSpawnTimer: sim.bossSpawnTimer,
		bossIndex: sim.bossIndex,
		lastBossLane: sim.lastBossLane,
		lastBossId: sim.lastBossId,
		activeBossInstanceId: sim.activeBossInstanceId,
		goldCoins: sim.goldCoins,
		groundItems: sim.groundItems,
		coinSpawnTimer: sim.coinSpawnTimer,
		coinSpawnInterval: sim.coinSpawnInterval,
		coinMode: sim.coinMode,
		buildingStats: sim.buildingStats,
		lastCastleAttackAlert: sim.lastCastleAttackAlert,
		lastLowCastleHpAlert: sim.lastLowCastleHpAlert,
		brokenBridge: sim.brokenBridge,
		bridgeRepairProgress: sim.bridgeRepairProgress,
		lastBotBridgeRepairTime: sim.lastBotBridgeRepairTime,
		nextUnitId: sim.nextUnitId,
		nextBuildingId: sim.nextBuildingId,
		nextProjectileId: sim.nextProjectileId,
		nextTextId: sim.nextTextId,
		nextCoinId: sim.nextCoinId,
		nextCorpseId: sim.nextCorpseId,
		nextDebrisId: sim.nextDebrisId,
		castleCooldowns: sim.combatSystem.defenseSystem.castleCooldowns,
		incomeCarry: sim.economySystem.exportCarryState(),
		bots: sim.bots.map((bot) => bot.getChecksumState()),
		privateState
	});
}

/**
 * Restores a previously exported snapshot in-place, rebinding team/bot references and spatial grid.
 */
export function restoreSimulationSnapshot(
	sim: Simulation,
	rawSnapshot: SimulationSnapshot,
	applyPrivateState: (privateState: SimulationPrivateSnapshotState) => void
): void {
	const snap = structuredClone(rawSnapshot);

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
