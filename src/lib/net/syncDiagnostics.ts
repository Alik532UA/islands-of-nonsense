import type { Simulation } from '$lib/engine/simulation';
import type { Move } from './roomTypes';
import { computeSimStateSignature } from './simulationChecksum';

export function buildHistoryDigest(history: readonly Move[]): { count: number; hash: string } {
	const digestRaw = history
		.map((move) => {
			const payload = move.payload ?? {};
			return `${move.seq}:${move.type}:${payload.tick ?? ''}:${payload.playerSlot ?? ''}:${payload.race ?? ''}:${payload.buildingType ?? ''}:${payload.x ?? ''},${payload.y ?? ''}:${payload.worldX ?? ''},${payload.worldY ?? ''}:${payload.targetId ?? ''}:${payload.commanderId ?? ''}:${payload.itemId ?? ''}:${payload.forgeType ?? ''}:${payload.shiftKey ? 1 : 0}`;
		})
		.join('|');
	let hash = 5381;
	for (let index = 0; index < digestRaw.length; index++) {
		hash = ((hash << 5) + hash + digestRaw.charCodeAt(index)) & 0xffffffff;
	}
	return { count: history.length, hash: (hash >>> 0).toString(16) };
}

interface ForensicLogOptions {
	sim: Simulation;
	localUid: string;
	localTeam: 'west' | 'east';
	localSlot: number;
	uidToSlot: ReadonlyMap<string, number>;
	appliedHistory: readonly Move[];
	syncLog: readonly string[];
	clockOffsetMs?: number;
	selfEchoRttMs?: number;
	effectiveLeadTicks?: number;
}

export function buildForensicLog(options: ForensicLogOptions): string {
	const signature = computeSimStateSignature(options.sim);
	const allSequences = options.appliedHistory.map((move) => move.seq);
	const { hash: historyHash } = buildHistoryDigest(options.appliedHistory);
	const workersSummary = options.sim.allPlayers
		.filter((player) => player.worker)
		.map((player) => {
			const worker = player.worker!;
			const mode = worker.isBuilding
				? 'build'
				: worker.isRepairing
					? 'repair'
					: worker.targetBuildingId
						? 'to_bld'
						: 'idle';
			return `${player.slot ?? 0}:(${Math.round(worker.x)},${Math.round(worker.y)}):${mode}${worker.targetBuildingId ? `->${worker.targetBuildingId}` : ''}`;
		})
		.join('|');
	const buildingsSummary = options.sim.buildings
		.map(
			(building) =>
				`${building.defId}@(${building.tileX},${building.tileY}):${Math.round(building.hp)}/${building.maxHp}${building.hp < building.maxHp ? ':wip' : ''}`
		)
		.join('|');
	const historyLines = options.appliedHistory.slice(-60).map((move) => {
		const payload = move.payload ?? {};
		const entry: Record<string, unknown> = {
			seq: move.seq,
			by: move.by.slice(0, 8),
			type: move.type,
			at: move.at ?? null,
			tick: payload.tick ?? null,
			slot: payload.playerSlot ?? null,
			team: payload.team ?? null
		};
		if (payload.race !== undefined) entry.race = payload.race;
		if (payload.buildingType !== undefined) entry.bld = payload.buildingType;
		if (payload.x !== undefined) entry.x = payload.x;
		if (payload.y !== undefined) entry.y = payload.y;
		if (payload.worldX !== undefined) entry.wx = Math.round(payload.worldX);
		if (payload.worldY !== undefined) entry.wy = Math.round(payload.worldY);
		if (payload.targetId !== undefined) entry.target = payload.targetId;
		if (payload.commanderId !== undefined) entry.cmd = payload.commanderId;
		if (payload.itemId !== undefined) entry.item = payload.itemId;
		if (payload.forgeType !== undefined) entry.forge = payload.forgeType;
		if (payload.shiftKey) entry.shift = true;
		return JSON.stringify(entry);
	});
	return [
		`localUid=${options.localUid} team=${options.localTeam} slot=${options.localSlot} running=${options.sim.isRunning} clockOffsetMs=${options.clockOffsetMs ?? 0} echoRttMs=${options.selfEchoRttMs ?? 0} leadTicks=${options.effectiveLeadTicks ?? 0}`,
		`uidToSlot=${JSON.stringify(Object.fromEntries(options.uidToSlot))}`,
		`historyCount=${options.appliedHistory.length} historyHash=${historyHash} seqs=${JSON.stringify(allSequences)}`,
		`currentSig=${signature.checksum} raw=${signature.raw}`,
		`workers=${workersSummary}`,
		`buildings=${buildingsSummary}`,
		`--- SYNC EVENTS (${options.syncLog.length}) ---`,
		...options.syncLog,
		`--- APPLIED HISTORY (last ${historyLines.length}/${options.appliedHistory.length}) ---`,
		...historyLines
	].join('\n');
}
