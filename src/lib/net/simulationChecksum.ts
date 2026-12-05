import type { Simulation } from '$lib/engine/simulation';

const MAX_KEY_ORDER_CACHE_ENTRIES = 128;
const keyOrderCache = new Map<string, readonly string[]>();

function getSortedKeys(value: object): readonly string[] {
	const keys = Object.keys(value);
	if (keys.length <= 1) return keys;
	const shape = keys.join('\u0000');
	const cached = keyOrderCache.get(shape);
	if (cached) return cached;

	keys.sort();
	if (keyOrderCache.size >= MAX_KEY_ORDER_CACHE_ENTRIES) {
		const oldestShape = keyOrderCache.keys().next().value;
		if (oldestShape !== undefined) keyOrderCache.delete(oldestShape);
	}
	keyOrderCache.set(shape, keys);
	return keys;
}

/**
 * Hash individual gameplay entities rather than aggregate sums: compensating changes
 * to two units must not hide a divergence. Presentation-only state is excluded.
 */
export function computeSimStateSignature(sim: Simulation): { checksum: string; raw: string } {
	const state = {
		tick: sim.tick,
		gameTime: sim.gameTime,
		round: sim.round,
		score: sim.score,
		winner: sim.winner,
		roundWinner: sim.roundWinner,
		matchWinner: sim.matchWinner,
		castles: sim.castles,
		players: sim.allPlayers,
		units: sim.units,
		buildings: sim.buildings,
		projectiles: sim.projectiles,
		debris: sim.debris,
		decorations: sim.decorations,
		goldCoins: sim.goldCoins,
		groundItems: sim.groundItems,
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
		bossSpawnTimer: sim.bossSpawnTimer,
		bossIndex: sim.bossIndex,
		lastBossLane: sim.lastBossLane,
		lastBossId: sim.lastBossId,
		activeBossInstanceId: sim.activeBossInstanceId,
		coinSpawnTimer: sim.coinSpawnTimer,
		brokenBridge: sim.brokenBridge,
		bridgeRepairProgress: sim.bridgeRepairProgress,
		lastBotBridgeRepairTime: sim.lastBotBridgeRepairTime,
		nextUnitId: sim.nextUnitId,
		nextBuildingId: sim.nextBuildingId,
		nextProjectileId: sim.nextProjectileId,
		nextCoinId: sim.nextCoinId,
		privateState: sim.getChecksumState(),
		bots: sim.bots.map((bot) => bot.getChecksumState()),
		rng: sim.getRngState()
	};
	let first = 0x811c9dc5;
	let second = 0x9e3779b9;
	const activeObjects = new Set<object>();
	const appendChar = (character: number) => {
		first = Math.imul(first ^ character, 0x01000193);
		second = Math.imul(second ^ character, 0x85ebca6b);
	};
	const append = (text: string) => {
		for (let i = 0; i < text.length; i++) {
			const character = text.charCodeAt(i);
			first = Math.imul(first ^ character, 0x01000193);
			second = Math.imul(second ^ character, 0x85ebca6b);
		}
	};
	const appendQuotedString = (text: string) => {
		const prevFirst = first;
		const prevSecond = second;
		appendChar(34);
		for (let i = 0; i < text.length; i++) {
			const code = text.charCodeAt(i);
			if (code < 0x20 || code === 34 || code === 92 || (code >= 0xd800 && code <= 0xdfff)) {
				first = prevFirst;
				second = prevSecond;
				append(JSON.stringify(text));
				return;
			}
			first = Math.imul(first ^ code, 0x01000193);
			second = Math.imul(second ^ code, 0x85ebca6b);
		}
		appendChar(34);
	};
	const appendValue = (value: unknown, inArray = false): void => {
		if (value === null) {
			append('null');
			return;
		}
		switch (typeof value) {
			case 'string':
				appendQuotedString(value);
				return;
			case 'number':
				append(Number.isFinite(value) ? String(value) : 'null');
				return;
			case 'boolean':
				append(value ? 'true' : 'false');
				return;
			case 'undefined':
			case 'function':
			case 'symbol':
				if (inArray) append('null');
				return;
			case 'bigint':
				throw new TypeError('Cannot checksum a BigInt simulation value');
		}

		if (activeObjects.has(value)) {
			throw new TypeError('Cannot checksum a circular simulation state');
		}
		activeObjects.add(value);
		if (Array.isArray(value)) {
			appendChar(91);
			for (let i = 0; i < value.length; i++) {
				if (i > 0) appendChar(44);
				appendValue(value[i], true);
			}
			appendChar(93);
		} else {
			appendChar(123);
			let hasProperty = false;
			for (const key of getSortedKeys(value)) {
				const child = (value as Record<string, unknown>)[key];
				if (child === undefined || typeof child === 'function' || typeof child === 'symbol') {
					continue;
				}
				if (hasProperty) appendChar(44);
				appendQuotedString(key);
				appendChar(58);
				appendValue(child);
				hasProperty = true;
			}
			appendChar(125);
		}
		activeObjects.delete(value);
	};
	appendValue(state);
	const checksum =
		(first >>> 0).toString(16).padStart(8, '0') + (second >>> 0).toString(16).padStart(8, '0');
	return {
		checksum,
		raw: `tick=${sim.tick} round=${sim.round} players=${sim.allPlayers.length} buildings=${sim.buildings.length} units=${sim.units.length} rng=${sim.getRngState()}`
	};
}

export function computeSimStateChecksum(sim: Simulation): string {
	return computeSimStateSignature(sim).checksum;
}
