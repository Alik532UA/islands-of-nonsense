import { describe, it, expect, vi } from 'vitest';
import { MatchSync, computeSimStateChecksum, computeSimStateSignature } from './matchSync';
import { LocalRoom } from './localRoom';
import {
	buildOnlineSimulationConfig,
	createOnlineSimulation,
	pickNextTeamSlot
} from './onlineMatchSetup';
import { validatePlayerMove } from './actionValidation';
import type { Member, Move, RoomInfo } from './roomTypes';

describe('Online Deterministic Parity & Team Slot Sync', () => {
	const baseInfo: RoomInfo = {
		gameId: 'castlefight',
		rulesVersion: 2,
		seed: 424242,
		status: 'playing',
		hostUid: 'u_west_1',
		createdAt: 1000,
		config: {
			modeId: 'standard',
			teamSize: 2,
			targetWins: 2,
			coinMode: 'normal'
		},
		roster: [
			{ uid: 'u_west_1', name: 'WestLead', team: 'west', race: 'Альянс' },
			{ uid: 'u_west_2', name: 'WestAlly', team: 'west', race: 'random' },
			{ uid: 'u_east_1', name: 'EastLead', team: 'east', race: 'Орки' },
			{ uid: 'u_east_2', name: 'EastAlly', team: 'east', race: 'random' }
		]
	};

	const members: Member[] = [
		{ uid: 'u_west_1', name: 'WestLead', role: 'player', team: 'west', order: 1, slot: 1 },
		{ uid: 'u_west_2', name: 'WestAlly', role: 'player', team: 'west', order: 2, slot: 3 },
		{ uid: 'u_east_1', name: 'EastLead', role: 'player', team: 'east', order: 3, slot: 2 },
		{ uid: 'u_east_2', name: 'EastAlly', role: 'player', team: 'east', order: 4, slot: 4 }
	];

	it('maintains identical simulation state and checksums across 2v2 peers over 600 ticks', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initB = createOnlineSimulation(baseInfo, members, 'u_east_2');

		expect(initA.localTeam).toBe('west');
		expect(initA.localSlot).toBe(1);
		expect(initB.localTeam).toBe('east');
		expect(initB.localSlot).toBe(4);

		// Seeded random races, bridges, and decorations must match identically
		expect(initA.sim.brokenBridge).toBe(initB.sim.brokenBridge);
		expect(initA.sim.decorationSeed).toBe(initB.sim.decorationSeed);
		expect(initA.sim.allPlayers.map((p) => p.race)).toEqual(
			initB.sim.allPlayers.map((p) => p.race)
		);

		const room = new LocalRoom(baseInfo, members);
		const desyncsA: number[] = [];
		const desyncsB: number[] = [];

		const syncWestAlly = new MatchSync({
			sim: initA.sim,
			transport: room.transport({ as: 'u_west_2' }),
			localUid: 'u_west_2',
			localTeam: 'west',
			localSlot: 3,
			uidToSlot: initA.uidToSlot,
			onDesync: (info) => desyncsA.push(info.tick)
		});

		const syncEastAlly = new MatchSync({
			sim: initB.sim,
			transport: room.transport({ as: 'u_east_2' }),
			localUid: 'u_east_2',
			localTeam: 'east',
			localSlot: 4,
			uidToSlot: initB.uidToSlot,
			onDesync: (info) => desyncsB.push(info.tick)
		});

		// Grant matching mid-game resources so teammates can build Commander Hall (250g/250w) and Forge
		for (const p of [...initA.sim.allPlayers, ...initB.sim.allPlayers]) {
			p.gold = 1000;
			p.lumber = 1000;
		}

		// Teammate in slot 3 constructs a Commander Hall and waits until finished
		await syncWestAlly.dispatch('BUILD', { buildingType: 'cg12_commander', x: 25, y: 20 });
		expect(initA.sim.buildings.length).toBe(1);
		expect(initB.sim.buildings.length).toBe(1);
		for (let t = 0; t < 900; t++) {
			initA.sim.step(1 / 60);
			initB.sim.step(1 / 60);
			if (initA.sim.tick % 150 === 0) {
				await syncWestAlly.broadcastChecksum();
				await syncEastAlly.broadcastChecksum();
			}
			if (!initA.sim.buildings[0]?.isUnderConstruction) {
				break;
			}
		}
		expect(initA.sim.buildings[0]?.isUnderConstruction).toBe(false);
		expect(initB.sim.buildings[0]?.isUnderConstruction).toBe(false);

		// Both teams build forge / pick commander on different slots
		await syncEastAlly.dispatch('BUILD', { buildingType: 'cg11_forge', x: 25, y: 20 });
		await syncWestAlly.dispatch('SELECT_COMMANDER', { commanderId: 'random' });

		for (let t = 0; t < 360; t++) {
			initA.sim.step(1 / 60);
			initB.sim.step(1 / 60);
			if (initA.sim.tick % 150 === 0) {
				await syncWestAlly.broadcastChecksum();
				await syncEastAlly.broadcastChecksum();
			}
		}

		expect(desyncsA).toEqual([]);
		expect(desyncsB).toEqual([]);
		expect(computeSimStateChecksum(initA.sim)).toBe(computeSimStateChecksum(initB.sim));
		expect(initA.sim.allPlayers.map((p) => p.commander)).toEqual(
			initB.sim.allPlayers.map((p) => p.commander)
		);
		// Verify ally commander was credited to slot 3 (not defaulted to slot 1)
		const slot3PlayerA = initA.sim.allPlayers.find((p) => p.slot === 3);
		const slot1PlayerA = initA.sim.allPlayers.find((p) => p.slot === 1);
		expect(slot3PlayerA?.commander).toBeGreaterThan(0);
		expect(slot3PlayerA?.isRandomCommander).toBe(true);
		expect(slot1PlayerA?.commander).toBe(0);

		syncWestAlly.dispose();
		syncEastAlly.dispose();
	});

	it('pauses all four clients and resumes after verified parity and a 3s ready barrier', async () => {
		const uids = ['u_west_1', 'u_west_2', 'u_east_1', 'u_east_2'];
		const room = new LocalRoom(baseInfo, members);
		const states = uids.map((uid) => {
			const init = createOnlineSimulation(baseInfo, members, uid);
			const statusEvents: import('./matchSync').DesyncRecoveryStatus[] = [];
			const state: {
				sim: typeof init.sim;
				statusEvents: typeof statusEvents;
				desyncTicks: number[];
			} = {
				sim: init.sim,
				statusEvents,
				desyncTicks: []
			};
			const sync = new MatchSync({
				sim: state.sim,
				transport: room.transport({ as: uid }),
				localUid: uid,
				localTeam: init.localTeam,
				localSlot: init.localSlot,
				uidToSlot: init.uidToSlot,
				createResyncSimulation: () => createOnlineSimulation(baseInfo, members, uid).sim,
				onSimResynced: (nextSim) => {
					state.sim = nextSim;
				},
				onDesync: (info) => state.desyncTicks.push(info.tick),
				onDesyncRecoveryChange: (status) => state.statusEvents.push(status)
			});
			return { uid, state, sync };
		});

		for (let tick = 0; tick < 120; tick++) {
			for (const player of states) player.state.sim.step(1 / 60);
		}
		const divergent = states.find((player) => player.uid === 'u_east_2')!;
		divergent.state.sim.castles.west.hp = 1111;

		await states[0].sync.broadcastChecksum();
		const deadline = Date.now() + 5500;
		while (Date.now() < deadline && states.some((player) => player.sync.isPausedForDesync)) {
			await new Promise((resolve) => setTimeout(resolve, 25));
		}

		expect(
			states.every((player) => !player.sync.isPausedForDesync),
			states.map((player) => player.sync.getForensicLog()).join('\n\n')
		).toBe(true);
		expect(states.every((player) => player.state.sim.tick === 120)).toBe(true);
		expect(new Set(states.map((player) => computeSimStateChecksum(player.state.sim))).size).toBe(1);
		for (const player of states) {
			expect(player.state.statusEvents.some((status) => status.phase === 'paused')).toBe(true);
			expect(player.state.statusEvents.some((status) => status.phase === 'replaying')).toBe(true);
			expect(
				player.state.statusEvents.some(
					(status) => status.phase === 'countdown' && status.countdown === 3
				)
			).toBe(true);
		}
		expect(
			divergent.state.statusEvents.some((status) => status.offendingUids.includes('u_east_2'))
		).toBe(true);

		for (const player of states) player.sync.dispose();
	}, 7000);

	it('routes peer recovery through the room host and replays pause/resume history', async () => {
		const duoMembers = members.filter(
			(member) => member.uid === 'u_west_1' || member.uid === 'u_east_1'
		);
		const duoInfo: RoomInfo = {
			...baseInfo,
			config: { ...baseInfo.config, teamSize: 1 },
			roster: baseInfo.roster?.filter(
				(player) => player.uid === 'u_west_1' || player.uid === 'u_east_1'
			)
		};
		const room = new LocalRoom(duoInfo, duoMembers);
		const initHost = createOnlineSimulation(duoInfo, duoMembers, 'u_west_1');
		const initPeer = createOnlineSimulation(duoInfo, duoMembers, 'u_east_1');
		let hostSim = initHost.sim;
		let peerSim = initPeer.sim;
		const moves: Move[] = [];
		const stopWatching = room.transport().watch((snapshot) => {
			moves.splice(0, moves.length, ...snapshot.moves);
		});
		const hostSync = new MatchSync({
			sim: hostSim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initHost.uidToSlot,
			getRecoveryCoordinatorUid: () => 'u_west_1',
			createResyncSimulation: () => createOnlineSimulation(duoInfo, duoMembers, 'u_west_1').sim,
			onSimResynced: (sim) => {
				hostSim = sim;
			}
		});
		const peerSync = new MatchSync({
			sim: peerSim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: initPeer.uidToSlot,
			getRecoveryCoordinatorUid: () => 'u_west_1',
			createResyncSimulation: () => createOnlineSimulation(duoInfo, duoMembers, 'u_east_1').sim,
			onSimResynced: (sim) => {
				peerSim = sim;
			}
		});

		try {
			for (let tick = 0; tick < 30; tick++) {
				hostSim.step(1 / 60);
				peerSim.step(1 / 60);
			}
			expect(await hostSync.dispatch('PAUSE')).toBe(true);
			await vi.waitFor(() => {
				expect(hostSim.isRunning).toBe(false);
				expect(peerSim.isRunning).toBe(false);
			});
			expect(await hostSync.dispatch('RESUME')).toBe(true);
			for (let tick = hostSim.tick; tick < 120; tick++) {
				hostSim.step(1 / 60);
				peerSim.step(1 / 60);
			}

			peerSim.castles.west.hp = 1111;
			await hostSync.broadcastChecksum();
			await vi.waitFor(() => expect(moves.some((move) => move.type === 'RESYNC_BEGIN')).toBe(true));
			expect(moves.find((move) => move.type === 'RESYNC_REQUEST')?.by).toBe('u_east_1');
			expect(moves.find((move) => move.type === 'RESYNC_BEGIN')?.by).toBe('u_west_1');

			await vi.waitFor(
				() => {
					expect(hostSync.getForensicLog()).toContain('RESYNC_DONE');
					expect(peerSync.getForensicLog()).toContain('RESYNC_DONE');
					expect(hostSync.isPausedForDesync).toBe(false);
					expect(peerSync.isPausedForDesync).toBe(false);
				},
				{ timeout: 6000 }
			);
			expect(hostSim.tick).toBe(120);
			expect(peerSim.tick).toBe(120);
			expect(computeSimStateChecksum(hostSim)).toBe(computeSimStateChecksum(peerSim));
		} finally {
			hostSync.dispose();
			peerSync.dispose();
			stopWatching();
		}
	}, 9000);

	it('completes the recovery barrier for all 14 player slots', async () => {
		const fullMembers: Member[] = Array.from({ length: 14 }, (_, index) => ({
			uid: `player_${index + 1}`,
			name: `Player ${index + 1}`,
			role: 'player',
			team: index % 2 === 0 ? 'west' : 'east',
			order: index + 1,
			slot: index + 1
		}));
		const info: RoomInfo = {
			...baseInfo,
			hostUid: fullMembers[0].uid,
			config: { ...baseInfo.config, teamSize: 7 },
			roster: fullMembers.map((member) => ({
				uid: member.uid,
				name: member.name,
				team: member.team,
				slot: member.slot
			}))
		};
		const room = new LocalRoom(info, fullMembers);
		const syncs = fullMembers.map(({ uid }) => {
			const init = createOnlineSimulation(info, fullMembers, uid);
			return new MatchSync({
				sim: init.sim,
				transport: room.transport({ as: uid }),
				localUid: uid,
				localTeam: init.localTeam,
				localSlot: init.localSlot,
				uidToSlot: init.uidToSlot,
				createResyncSimulation: () => createOnlineSimulation(info, fullMembers, uid).sim
			});
		});
		try {
			expect(await syncs[0].dispatch('RESYNC_BEGIN', { tick: 0 })).toBe(true);
			await vi.waitFor(() => expect(syncs.every((sync) => !sync.isPausedForDesync)).toBe(true), {
				timeout: 5000
			});
			expect(new Set(syncs.map((sync) => sync.getSimChecksum())).size).toBe(1);
		} finally {
			syncs.forEach((sync) => sync.dispose());
		}
	}, 7000);

	it('restores an ongoing recovery for a reconnecting player and a late spectator', async () => {
		const spectator: Member = { uid: 'observer', name: 'Observer', role: 'spectator', order: 5 };
		const roomMembers = [...members, spectator];
		const room = new LocalRoom(baseInfo, roomMembers);
		const peer = room.transport({ as: 'u_east_1' });
		const checksum = computeSimStateChecksum(
			createOnlineSimulation(baseInfo, members, 'u_east_1').sim
		);
		await peer.append({ seq: 1, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 0 } });
		await peer.append({
			seq: 2,
			by: 'u_east_1',
			type: 'RESYNC_CHECKSUM',
			payload: { tick: 0, recoverySeq: 1, checksum }
		});
		await peer.append({
			seq: 3,
			by: 'u_east_1',
			type: 'RESYNC_READY',
			payload: { tick: 0, recoverySeq: 1 }
		});
		const slots = { u_west_1: 1, u_east_1: 2 };
		const createSync = (uid: string) => {
			const init = createOnlineSimulation(baseInfo, roomMembers, uid);
			return new MatchSync({
				sim: init.sim,
				transport: room.transport({ as: uid }),
				localUid: uid,
				localTeam: init.localTeam,
				uidToSlot: slots,
				createResyncSimulation: () => createOnlineSimulation(baseInfo, roomMembers, uid).sim
			});
		};
		const player = createSync('u_west_1');
		const observer = createSync('observer');
		try {
			expect(player.isPausedForDesync).toBe(true);
			expect(observer.isPausedForDesync).toBe(true);
			await vi.waitFor(() => {
				expect(player.getForensicLog()).toContain('RESYNC_DONE');
				expect(observer.getForensicLog()).toContain('RESYNC_DONE');
			});
			await vi.waitFor(async () => {
				const appended = await peer.append({
					seq: player.getAppliedSeq() + 1,
					by: 'u_east_1',
					type: 'RESYNC_RESUME',
					payload: { tick: 0, recoverySeq: 1 }
				});
				expect(appended).toBe(true);
			});
			await vi.waitFor(
				() => {
					expect(player.isPausedForDesync).toBe(false);
					expect(observer.isPausedForDesync).toBe(false);
				},
				{ timeout: 5000 }
			);
			expect(player.getSimChecksum()).toBe(observer.getSimChecksum());
		} finally {
			player.dispose();
			observer.dispose();
		}
	}, 7000);

	it('reconstructs the clock events of a completed recovery without restarting it', async () => {
		const room = new LocalRoom(baseInfo, members);
		const east = room.transport({ as: 'u_east_1' });
		const west = room.transport({ as: 'u_west_1' });
		const checksum = computeSimStateChecksum(
			createOnlineSimulation(baseInfo, members, 'u_west_1').sim
		);
		await east.append({ seq: 1, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 0 } });
		await east.append({
			seq: 2,
			by: 'u_east_1',
			type: 'RESYNC_CHECKSUM',
			payload: { tick: 0, recoverySeq: 1, checksum }
		});
		await west.append({
			seq: 3,
			by: 'u_west_1',
			type: 'RESYNC_CHECKSUM',
			payload: { tick: 0, recoverySeq: 1, checksum }
		});
		await east.append({
			seq: 4,
			by: 'u_east_1',
			type: 'RESYNC_READY',
			payload: { tick: 0, recoverySeq: 1 }
		});
		await west.append({
			seq: 5,
			by: 'u_west_1',
			type: 'RESYNC_READY',
			payload: { tick: 0, recoverySeq: 1 }
		});
		room.tick(3000);
		await east.append({
			seq: 6,
			by: 'u_east_1',
			type: 'RESYNC_RESUME',
			payload: { tick: 0, recoverySeq: 1 }
		});
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const applied: Move[] = [];
		const sync = new MatchSync({
			sim: init.sim,
			transport: west,
			localUid: 'u_west_1',
			localTeam: init.localTeam,
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim,
			onCommandApplied: (move) => applied.push(move)
		});
		try {
			expect(sync.isPausedForDesync).toBe(false);
			expect(applied.map((move) => [move.type, move.at])).toEqual([
				['RESYNC_BEGIN', 1_000_000],
				['RESYNC_RESUME', 1_003_000]
			]);
		} finally {
			sync.dispose();
		}
	});

	it('keeps an early historical resume behind the verified countdown', async () => {
		const room = new LocalRoom(baseInfo, members);
		const east = room.transport({ as: 'u_east_1' });
		const west = room.transport({ as: 'u_west_1' });
		const checksum = computeSimStateChecksum(
			createOnlineSimulation(baseInfo, members, 'u_west_1').sim
		);
		await east.append({ seq: 1, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 0 } });
		await east.append({
			seq: 2,
			by: 'u_east_1',
			type: 'RESYNC_RESUME',
			payload: { tick: 0, recoverySeq: 1 }
		});
		await east.append({
			seq: 3,
			by: 'u_east_1',
			type: 'RESYNC_CHECKSUM',
			payload: { tick: 0, recoverySeq: 1, checksum }
		});
		await west.append({
			seq: 4,
			by: 'u_west_1',
			type: 'RESYNC_CHECKSUM',
			payload: { tick: 0, recoverySeq: 1, checksum }
		});
		await east.append({
			seq: 5,
			by: 'u_east_1',
			type: 'RESYNC_READY',
			payload: { tick: 0, recoverySeq: 1 }
		});
		await west.append({
			seq: 6,
			by: 'u_west_1',
			type: 'RESYNC_READY',
			payload: { tick: 0, recoverySeq: 1 }
		});
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const applied: Move[] = [];
		const sync = new MatchSync({
			sim: init.sim,
			transport: west,
			localUid: 'u_west_1',
			localTeam: init.localTeam,
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim,
			onCommandApplied: (move) => applied.push(move)
		});
		try {
			expect(sync.isPausedForDesync).toBe(true);
			expect(applied.some((move) => move.type === 'RESYNC_RESUME')).toBe(false);
			await vi.waitFor(() => expect(sync.isPausedForDesync).toBe(false), { timeout: 5000 });
			expect(applied.find((move) => move.type === 'RESYNC_RESUME')?.at).toBe(1_003_000);
		} finally {
			sync.dispose();
		}
	}, 7000);

	it('fails closed for gameplay commands found inside an unfinished recovery', async () => {
		const room = new LocalRoom(baseInfo, members);
		const east = room.transport({ as: 'u_east_1' });
		await east.append({ seq: 1, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 0 } });
		await east.append({ seq: 2, by: 'u_east_1', type: 'PAUSE', payload: { tick: 0 } });
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const applied: Move[] = [];
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: init.localTeam,
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim,
			onCommandApplied: (move) => applied.push(move)
		});
		try {
			expect(sync.isPausedForDesync).toBe(true);
			expect(sync.desyncRecoveryFailed).toBe(true);
			expect(applied.some((move) => move.type === 'PAUSE')).toBe(false);
		} finally {
			sync.dispose();
		}
	});

	it.each([false, true])(
		'replays commands incorporated by a completed retry without re-emitting them (next round: %s)',
		async (nextRound) => {
			const room = new LocalRoom(baseInfo, members);
			const east = room.transport({ as: 'u_east_1' });
			const west = room.transport({ as: 'u_west_1' });
			const checksum = computeSimStateChecksum(
				createOnlineSimulation(baseInfo, members, 'u_west_1').sim
			);
			await east.append({ seq: 1, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 120 } });
			await east.append({ seq: 2, by: 'u_east_1', type: 'PAUSE', payload: { tick: 0 } });
			await east.append({ seq: 3, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 0 } });
			await east.append({
				seq: 4,
				by: 'u_east_1',
				type: 'RESYNC_CHECKSUM',
				payload: { tick: 0, recoverySeq: 3, checksum }
			});
			await west.append({
				seq: 5,
				by: 'u_west_1',
				type: 'RESYNC_CHECKSUM',
				payload: { tick: 0, recoverySeq: 3, checksum }
			});
			await east.append({
				seq: 6,
				by: 'u_east_1',
				type: 'RESYNC_READY',
				payload: { tick: 0, recoverySeq: 3 }
			});
			await west.append({
				seq: 7,
				by: 'u_west_1',
				type: 'RESYNC_READY',
				payload: { tick: 0, recoverySeq: 3 }
			});
			room.tick(3000);
			await east.append({
				seq: 8,
				by: 'u_east_1',
				type: 'RESYNC_RESUME',
				payload: { tick: 0, recoverySeq: 3 }
			});
			if (nextRound) {
				await west.append({ seq: 9, by: 'u_west_1', type: 'NEXT_ROUND', payload: { tick: 0 } });
			}
			const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
			const applied: Move[] = [];
			const sync = new MatchSync({
				sim: init.sim,
				transport: west,
				localUid: 'u_west_1',
				localTeam: init.localTeam,
				uidToSlot: { u_west_1: 1, u_east_1: 2 },
				createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim,
				onCommandApplied: (move) => applied.push(move)
			});
			try {
				expect(sync.isPausedForDesync).toBe(false);
				expect(sync.sim.isRunning).toBe(true);
				expect(sync.sim.tick).toBe(0);
				expect(applied.slice(0, 3).map((move) => move.type)).toEqual([
					'RESYNC_BEGIN',
					'RESYNC_BEGIN',
					'RESYNC_RESUME'
				]);
				expect(applied.slice(0, 3).map((move) => move.payload?.tick)).toEqual([120, 0, 0]);
				if (nextRound) expect(applied[3]?.type).toBe('NEXT_ROUND');
			} finally {
				sync.dispose();
			}
		}
	);

	it('fails closed when replayed checksums disagree, without sending ready', async () => {
		const room = new LocalRoom(baseInfo, members);
		const moves: Move[] = [];
		const stopWatching = room.transport().watch((snapshot) => {
			moves.splice(0, moves.length, ...snapshot.moves);
		});
		const slots = { u_west_1: 1, u_east_1: 2 };
		const uids = Object.keys(slots);
		const statuses: import('./matchSync').DesyncRecoveryStatus[] = [];
		const syncs = uids.map((uid) => {
			const init = createOnlineSimulation(baseInfo, members, uid);
			return new MatchSync({
				sim: init.sim,
				transport: room.transport({ as: uid }),
				localUid: uid,
				localTeam: init.localTeam,
				localSlot: init.localSlot,
				uidToSlot: slots,
				createResyncSimulation: () => {
					const fresh = createOnlineSimulation(baseInfo, members, uid).sim;
					if (uid === 'u_east_1') fresh.castles.west.hp -= 100;
					return fresh;
				},
				onDesyncRecoveryChange: (status) => {
					if (uid === 'u_west_1') statuses.push(status);
				}
			});
		});

		await syncs[0].dispatch('RESYNC_BEGIN', { tick: 0 });
		await vi.waitFor(() => {
			expect(syncs.every((sync) => sync.desyncRecoveryFailed)).toBe(true);
		});
		expect(syncs.every((sync) => sync.isPausedForDesync && !sync.sim.isRunning)).toBe(true);
		expect(moves.some((move) => move.type === 'RESYNC_READY')).toBe(false);
		expect(moves.some((move) => move.type === 'RESYNC_RESUME')).toBe(false);
		const failed = statuses.filter((status) => status.phase === 'failed').at(-1);
		expect(failed?.retryAfterMs).toBeGreaterThan(0);
		const sequenceBeforeRetry = syncs[0].getAppliedSeq();
		syncs[0].retryDesyncRecovery();
		await Promise.resolve();
		expect(syncs[0].getAppliedSeq()).toBe(sequenceBeforeRetry);
		syncs.forEach((sync) => sync.dispose());
		stopWatching();
	});

	it('rejects unreasonable recovery targets and stale or unauthorized resume messages', async () => {
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const applied: Move[] = [];
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim,
			onCommandApplied: (move) => applied.push(move)
		});
		const peer = room.transport({ as: 'u_east_1' });
		await peer.append({ seq: 1, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 216000 } });
		expect(sync.isPausedForDesync).toBe(false);
		await peer.append({ seq: 2, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 0 } });
		await vi.waitFor(() => expect(sync.isPausedForDesync).toBe(true));
		let seq = sync.getAppliedSeq() + 1;
		await peer.append({ seq: seq++, by: 'u_east_1', type: 'RESUME', payload: { tick: 0 } });
		await peer.append({
			seq: seq++,
			by: 'u_east_1',
			type: 'RESYNC_READY',
			payload: { tick: 0, recoverySeq: 1 }
		});
		await peer.append({
			seq,
			by: 'u_east_1',
			type: 'RESYNC_RESUME',
			payload: { tick: 0, recoverySeq: 2 }
		});
		expect(sync.isPausedForDesync).toBe(true);
		expect(sync.sim.isRunning).toBe(false);
		expect(applied.some((move) => move.type === 'RESUME' || move.type === 'RESYNC_RESUME')).toBe(
			false
		);
		sync.dispose();
	});

	it('accepts a recovery resume only from the current coordinator after all proofs and readiness', async () => {
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const statuses: import('./matchSync').DesyncRecoveryStatus[] = [];
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim,
			onDesyncRecoveryChange: (status) => statuses.push(status)
		});
		const peer = room.transport({ as: 'u_east_1' });
		await peer.append({ seq: 1, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 0 } });
		await vi.waitFor(() =>
			expect(statuses.some((status) => status.phase === 'verifying')).toBe(true)
		);
		await peer.append({
			seq: sync.getAppliedSeq() + 1,
			by: 'u_east_1',
			type: 'RESYNC_CHECKSUM',
			payload: { tick: 0, recoverySeq: 1, checksum: sync.getSimChecksum() }
		});
		await vi.waitFor(() => expect(statuses.some((status) => status.readyPlayers === 1)).toBe(true));
		await peer.append({
			seq: sync.getAppliedSeq() + 1,
			by: 'u_east_1',
			type: 'RESYNC_READY',
			payload: { tick: 0, recoverySeq: 1 }
		});
		expect(statuses.some((status) => status.phase === 'countdown')).toBe(true);
		await sync.dispatch('RESYNC_RESUME', { tick: 0, recoverySeq: 1 });
		expect(sync.isPausedForDesync).toBe(true);
		await peer.append({
			seq: sync.getAppliedSeq() + 1,
			by: 'u_east_1',
			type: 'RESYNC_RESUME',
			payload: { tick: 0, recoverySeq: 1 }
		});
		expect(sync.isPausedForDesync).toBe(true);
		await new Promise((resolve) => setTimeout(resolve, 3100));
		expect(sync.isPausedForDesync).toBe(false);
		sync.dispose();
	}, 7000);

	it('automatically re-replays commands arriving between replay chunks without failing', async () => {
		const room = new LocalRoom(baseInfo, members);
		const slots = { u_west_1: 1, u_east_1: 2 };
		const syncs = Object.keys(slots).map((uid) => {
			const init = createOnlineSimulation(baseInfo, members, uid);
			for (let tick = 0; tick < 600; tick++) init.sim.step(1 / 60);
			return new MatchSync({
				sim: init.sim,
				transport: room.transport({ as: uid }),
				localUid: uid,
				localTeam: init.localTeam,
				localSlot: init.localSlot,
				uidToSlot: slots,
				createResyncSimulation: () => createOnlineSimulation(baseInfo, members, uid).sim
			});
		});
		await syncs[0].dispatch('RESYNC_BEGIN', { tick: 600 });
		const seq = Math.max(...syncs.map((sync) => sync.getAppliedSeq())) + 1;
		await room.transport({ as: 'u_east_1' }).append({
			seq,
			by: 'u_east_1',
			type: 'BUILD',
			payload: { tick: 10, buildingType: 'cg11_forge', x: -18, y: 20 }
		});
		await vi.waitFor(() => expect(syncs.every((sync) => !sync.isPausedForDesync)).toBe(true), {
			timeout: 5000
		});
		expect(syncs.every((sync) => !sync.desyncRecoveryFailed)).toBe(true);
		expect(syncs.every((sync) => sync.sim.buildings.length === 1)).toBe(true);
		expect(syncs[0].getSimChecksum()).toBe(syncs[1].getSimChecksum());
		syncs.forEach((sync) => sync.dispose());
	}, 7000);

	it('fails closed after repeated mid-replay history mutations and recovers on manual retry', async () => {
		const room = new LocalRoom(baseInfo, members);
		const slots = { u_west_1: 1, u_east_1: 2 };
		let replayCountWest = 0;
		const syncs = Object.keys(slots).map((uid) => {
			const init = createOnlineSimulation(baseInfo, members, uid);
			for (let tick = 0; tick < 600; tick++) init.sim.step(1 / 60);
			return new MatchSync({
				sim: init.sim,
				transport: room.transport({ as: uid }),
				localUid: uid,
				localTeam: init.localTeam,
				localSlot: init.localSlot,
				uidToSlot: slots,
				createResyncSimulation: () => {
					const fresh = createOnlineSimulation(baseInfo, members, uid).sim;
					if (uid === 'u_west_1') {
						replayCountWest++;
						const currentPass = replayCountWest;
						if (currentPass <= 4) {
							const origStep = fresh.step.bind(fresh);
							let injected = false;
							fresh.step = (dt: number) => {
								origStep(dt);
								if (!injected && fresh.tick === 490) {
									injected = true;
									const nextSeq = Math.max(...syncs.map((s) => s.getAppliedSeq())) + 1;
									void room.transport({ as: 'u_east_1' }).append({
										seq: nextSeq,
										by: 'u_east_1',
										type: 'MOVE_WORKER',
										payload: { tick: 10 + currentPass, worldX: 5200 + currentPass, worldY: 1100 }
									});
								}
							};
						}
					}
					return fresh;
				}
			});
		});
		await syncs[0].dispatch('RESYNC_BEGIN', { tick: 600 });
		await vi.waitFor(() => expect(syncs[0].desyncRecoveryFailed).toBe(true), { timeout: 5000 });
		room.tick(5001);
		syncs[0].retryDesyncRecovery();
		await vi.waitFor(() => expect(syncs.every((sync) => !sync.isPausedForDesync)).toBe(true), {
			timeout: 5000
		});
		expect(syncs[0].getSimChecksum()).toBe(syncs[1].getSimChecksum());
		syncs.forEach((sync) => sync.dispose());
	}, 7000);

	it('keeps the game paused when a participant never confirms recovery', async () => {
		vi.useFakeTimers();
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim
		});
		try {
			await sync.dispatch('RESYNC_BEGIN', { tick: 0 });
			await vi.advanceTimersByTimeAsync(30_001);
			expect(sync.desyncRecoveryFailed).toBe(true);
			expect(sync.isPausedForDesync).toBe(true);
			expect(sync.sim.isRunning).toBe(false);
		} finally {
			sync.dispose();
			vi.useRealTimers();
		}
	});

	it('fails promptly for an offline participant and clears the warning on reconnect', async () => {
		vi.useFakeTimers();
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const statuses: import('./matchSync').DesyncRecoveryStatus[] = [];
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim,
			onDesyncRecoveryChange: (status) => statuses.push(status)
		});
		try {
			sync.setOnlinePlayers(['u_west_1']);
			await sync.dispatch('RESYNC_BEGIN', { tick: 0 });
			await vi.advanceTimersByTimeAsync(4999);
			expect(sync.desyncRecoveryFailed).toBe(false);
			await vi.advanceTimersByTimeAsync(1);
			expect(sync.desyncRecoveryFailed).toBe(true);
			expect(sync.isPausedForDesync).toBe(true);
			expect(statuses.at(-1)?.offlineUids).toEqual(['u_east_1']);
			sync.setOnlinePlayers(['u_west_1', 'u_east_1']);
			expect(statuses.at(-1)?.offlineUids).toEqual([]);
		} finally {
			sync.dispose();
			vi.useRealTimers();
		}
	});

	it('cancels the offline grace period when a participant reconnects', async () => {
		vi.useFakeTimers();
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim
		});
		try {
			sync.setOnlinePlayers(['u_west_1']);
			await sync.dispatch('RESYNC_BEGIN', { tick: 0 });
			await vi.advanceTimersByTimeAsync(4000);
			sync.setOnlinePlayers(['u_west_1', 'u_east_1']);
			await vi.advanceTimersByTimeAsync(2000);
			expect(sync.desyncRecoveryFailed).toBe(false);
		} finally {
			sync.dispose();
			vi.useRealTimers();
		}
	});
	it('repairs a spectator locally without interrupting or sending moves for the players', async () => {
		const spectator: Member = { uid: 'observer', name: 'Observer', role: 'spectator', order: 5 };
		const roomMembers = [...members, spectator];
		const room = new LocalRoom(baseInfo, roomMembers);
		const playerInit = createOnlineSimulation(baseInfo, roomMembers, 'u_west_1');
		const spectatorInit = createOnlineSimulation(baseInfo, roomMembers, spectator.uid);
		let spectatorSim = spectatorInit.sim;
		const spectatorPauseChanges: boolean[] = [];
		const player = new MatchSync({
			sim: playerInit.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: playerInit.uidToSlot
		});
		const observer = new MatchSync({
			sim: spectatorSim,
			transport: room.transport({ as: spectator.uid }),
			localUid: spectator.uid,
			localTeam: spectatorInit.localTeam,
			uidToSlot: spectatorInit.uidToSlot,
			createResyncSimulation: () =>
				createOnlineSimulation(baseInfo, roomMembers, spectator.uid).sim,
			onSimResynced: (sim) => {
				spectatorSim = sim;
			},
			onDesyncPauseChange: (paused) => spectatorPauseChanges.push(paused)
		});
		try {
			for (let tick = 0; tick < 120; tick++) {
				playerInit.sim.step(1 / 60);
				spectatorSim.step(1 / 60);
			}
			spectatorSim.castles.west.hp -= 100;
			await player.broadcastChecksum();
			await vi.waitFor(() => expect(spectatorPauseChanges).toEqual([true, false]));
			expect(player.isPausedForDesync).toBe(false);
			expect(playerInit.sim.isRunning).toBe(true);
			expect(computeSimStateChecksum(spectatorSim)).toBe(player.getSimChecksum());
			expect(observer.getForensicLog()).not.toContain('RESYNC_BEGIN');
		} finally {
			player.dispose();
			observer.dispose();
		}
	});

	it('allows long replays more than 20 seconds without removing the timeout', async () => {
		vi.useFakeTimers();
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		init.sim.tick = 12000;
		const transport = room.transport({ as: 'u_west_1' });
		transport.fetchMoves = () => new Promise((resolve) => setTimeout(() => resolve([]), 25000));
		const sync = new MatchSync({
			sim: init.sim,
			transport,
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim
		});
		try {
			await sync.dispatch('RESYNC_BEGIN', { tick: 12000 });
			await vi.advanceTimersByTimeAsync(20001);
			expect(sync.isPausedForDesync).toBe(true);
			expect(sync.desyncRecoveryFailed).toBe(false);
			await vi.advanceTimersByTimeAsync(5100);
			expect(sync.sim.tick).toBe(12000);
			await vi.advanceTimersByTimeAsync(44001);
			expect(sync.desyncRecoveryFailed).toBe(true);
		} finally {
			sync.dispose();
			vi.useRealTimers();
		}
	});

	it('bounds an unresponsive recovery at 30 seconds even at the replay limit', async () => {
		vi.useFakeTimers();
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		init.sim.tick = 216000;
		const transport = room.transport({ as: 'u_west_1' });
		transport.fetchMoves = () => new Promise<Move[]>(() => {});
		const sync = new MatchSync({
			sim: init.sim,
			transport,
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim
		});
		try {
			await sync.dispatch('RESYNC_BEGIN', { tick: 216000 });
			await vi.advanceTimersByTimeAsync(29_999);
			expect(sync.desyncRecoveryFailed).toBe(false);
			await vi.advanceTimersByTimeAsync(1);
			expect(sync.desyncRecoveryFailed).toBe(true);
			expect(sync.isPausedForDesync).toBe(true);
		} finally {
			sync.dispose();
			vi.useRealTimers();
		}
	});

	it('replays the supported 216000-tick limit in chunks', async () => {
		vi.useFakeTimers();
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		init.sim.tick = 216000;
		const progress: number[] = [];
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			createResyncSimulation: () => {
				const fresh = createOnlineSimulation(baseInfo, members, 'u_west_1').sim;
				vi.spyOn(fresh, 'step').mockImplementation(() => {
					fresh.tick++;
				});
				return fresh;
			},
			onDesyncRecoveryChange: (status) => {
				if (status.phase === 'replaying') progress.push(status.progress);
			}
		});
		try {
			await sync.dispatch('RESYNC_BEGIN', { tick: 216000 });
			await vi.advanceTimersByTimeAsync(2000);
			expect(sync.sim.tick).toBe(216000);
			expect(sync.desyncRecoveryFailed).toBe(false);
			expect(progress.some((value) => value > 0 && value < 1)).toBe(true);
			expect(progress.at(-1)).toBe(1);
		} finally {
			sync.dispose();
			vi.useRealTimers();
		}
	});

	it('broadcasts a stored shared checkpoint rather than the later staggered tick', async () => {
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const room = new LocalRoom(baseInfo, members);
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: init.uidToSlot
		});
		let moves: Move[] = [];
		const unwatch = room.transport().watch((snapshot) => (moves = snapshot.moves));
		try {
			for (let tick = 0; tick < 450; tick++) init.sim.step(1 / 60);
			const checksum = sync.recordCheckpointChecksum();
			for (let tick = 0; tick < 390; tick++) init.sim.step(1 / 60);
			expect(await sync.broadcastChecksum(450)).toBe(true);
			expect(moves.find((move) => move.type === 'CHECKSUM')?.payload).toMatchObject({
				tick: 450,
				checksum
			});
			expect(await sync.broadcastChecksum(420)).toBe(false);
		} finally {
			unwatch();
			sync.dispose();
		}
	});

	it('switches to a newer recovery attempt received during chunked replay', async () => {
		const room = new LocalRoom(baseInfo, members);
		const slots = { u_west_1: 1, u_east_1: 2 };
		const replaySims: ReturnType<typeof createOnlineSimulation>['sim'][] = [];
		const syncs = Object.keys(slots).map((uid) => {
			const init = createOnlineSimulation(baseInfo, members, uid);
			for (let tick = 0; tick < 600; tick++) init.sim.step(1 / 60);
			return new MatchSync({
				sim: init.sim,
				transport: room.transport({ as: uid }),
				localUid: uid,
				localTeam: init.localTeam,
				localSlot: init.localSlot,
				uidToSlot: slots,
				createResyncSimulation: () => {
					const fresh = createOnlineSimulation(baseInfo, members, uid).sim;
					if (uid === 'u_west_1') replaySims.push(fresh);
					return fresh;
				}
			});
		});
		const west = room.transport({ as: 'u_west_1' });
		const east = room.transport({ as: 'u_east_1' });
		await west.append({ seq: 1, by: 'u_west_1', type: 'RESYNC_BEGIN', payload: { tick: 600 } });
		await east.append({ seq: 2, by: 'u_east_1', type: 'RESYNC_BEGIN', payload: { tick: 600 } });
		await vi.waitFor(() => expect(syncs.every((sync) => !sync.isPausedForDesync)).toBe(true), {
			timeout: 5000
		});
		expect(syncs.every((sync) => sync.sim.tick === 600)).toBe(true);
		expect(syncs[0].getSimChecksum()).toBe(syncs[1].getSimChecksum());
		expect(replaySims.length).toBe(2);
		expect(replaySims[0].tick).toBeLessThan(600);
		syncs.forEach((sync) => sync.dispose());
	}, 7000);

	it('compares historical tick checksums cleanly without latency false positives', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initB = createOnlineSimulation(baseInfo, members, 'u_east_1');
		const room = new LocalRoom(baseInfo, members);
		const desyncs: number[] = [];

		const syncA = new MatchSync({
			sim: initA.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initA.uidToSlot
		});
		const syncB = new MatchSync({
			sim: initB.sim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: initB.uidToSlot,
			onDesync: (info) => desyncs.push(info.tick)
		});

		// Peer B runs ahead to tick 160 while recording tick 150 checkpoint
		for (let t = 0; t < 160; t++) {
			initB.sim.step(1 / 60);
			if (initB.sim.tick === 150) {
				syncB.recordCheckpointChecksum();
			}
		}
		// Peer A is at tick 150 and broadcasts checksum for tick 150 after changing nothing
		for (let t = 0; t < 150; t++) {
			initA.sim.step(1 / 60);
		}
		// Change B's castle HP AFTER tick 150 (e.g. at tick 160) - tick 150 checksums still match!
		initB.sim.castles.east.hp -= 500;
		await syncA.broadcastChecksum();

		expect(desyncs).toEqual([]);

		syncA.dispose();
		syncB.dispose();
	});

	it('validates SELECT_COMMANDER and playerSlot payloads strictly', () => {
		const okRes = validatePlayerMove({
			seq: 5,
			by: 'u_west_2',
			type: 'SELECT_COMMANDER',
			payload: { tick: 100, team: 'west', playerSlot: 3, commanderId: 'random' }
		});
		expect(okRes.valid).toBe(true);
		expect(okRes.sanitized?.payload?.commanderId).toBe('random');
		expect(okRes.sanitized?.payload?.playerSlot).toBe(3);

		const badCmd = validatePlayerMove({
			seq: 6,
			by: 'u_west_2',
			type: 'SELECT_COMMANDER',
			payload: { tick: 100, team: 'west', playerSlot: 3, commanderId: 99 }
		});
		expect(badCmd.valid).toBe(false);
	});

	it('keeps deterministic random race parity between lobby-init and playing-init peers', () => {
		const lobbyInfo: RoomInfo = {
			...baseInfo,
			status: 'lobby',
			roster: undefined
		};

		// Peer A enters in lobby first, then transitions to playing with a fresh simulation
		const lobbyInit = createOnlineSimulation(lobbyInfo, members, 'u_west_1');
		expect(lobbyInit.sim.players.west.randomGoldGranted).toBeFalsy();

		const playingAfterLobby = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const playingDirect = createOnlineSimulation(baseInfo, members, 'u_east_2');

		expect(playingAfterLobby.sim.allPlayers.map((p) => p.race)).toEqual(
			playingDirect.sim.allPlayers.map((p) => p.race)
		);
		expect(playingAfterLobby.sim.brokenBridge).toBe(playingDirect.sim.brokenBridge);
		expect(computeSimStateChecksum(playingAfterLobby.sim)).toBe(
			computeSimStateChecksum(playingDirect.sim)
		);

		expect(pickNextTeamSlot([{ team: 'west', slot: 1 }], 'west')).toBe(3);
		expect(pickNextTeamSlot([{ team: 'west', slot: 1 }], 'east')).toBe(2);
	});

	it('supports negative East island tileX builds and synced MOVE_WORKER across peers', async () => {
		const initWest = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initEast = createOnlineSimulation(baseInfo, members, 'u_east_1');
		const room = new LocalRoom(baseInfo, members);

		const syncWest = new MatchSync({
			sim: initWest.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initWest.uidToSlot
		});
		const syncEast = new MatchSync({
			sim: initEast.sim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: initEast.uidToSlot
		});

		const syncEastAlly = new MatchSync({
			sim: initEast.sim,
			transport: room.transport({ as: 'u_east_2' }),
			localUid: 'u_east_2',
			localTeam: 'east',
			localSlot: 4,
			uidToSlot: initEast.uidToSlot
		});

		for (const p of [...initWest.sim.allPlayers, ...initEast.sim.allPlayers]) {
			p.gold = 2000;
			p.lumber = 2000;
		}

		// East builds on the front-left half of East island where tileX is negative (slot 2)
		expect(initEast.sim.canBuild('east', -18, 20)).toBe(true);
		await syncEast.dispatch('BUILD', { buildingType: 'cg11_forge', x: -18, y: 20 });
		// East ally (slot 4) moves independently via synced MOVE_WORKER without cancelling slot 2's blueprint
		await syncEastAlly.dispatch('MOVE_WORKER', { worldX: 5200, worldY: 950 });

		for (let t = 0; t < 120; t++) {
			syncWest.flushTick(initWest.sim.tick);
			syncEast.flushTick(initEast.sim.tick);
			initWest.sim.step(1 / 60);
			initEast.sim.step(1 / 60);
		}

		expect(initWest.sim.buildings.length).toBe(1);
		expect(initEast.sim.buildings.length).toBe(1);
		expect(initWest.sim.buildings[0].tileX).toBe(-18);
		expect(initEast.sim.buildings[0].tileX).toBe(-18);
		expect(Math.round(initWest.sim.players.east.worker!.x)).toBe(
			Math.round(initEast.sim.players.east.worker!.x)
		);
		const eastAllyW = initWest.sim.allPlayers.find((p) => p.slot === 4)!.worker!;
		const eastAllyE = initEast.sim.allPlayers.find((p) => p.slot === 4)!.worker!;
		expect(Math.round(eastAllyW.x)).toBe(Math.round(eastAllyE.x));
		expect(computeSimStateChecksum(initWest.sim)).toBe(computeSimStateChecksum(initEast.sim));

		syncWest.dispose();
		syncEast.dispose();
		syncEastAlly.dispose();
	});

	it('respects fogOfWar room configuration (enabled by default, disabled for open-map testing)', () => {
		expect(buildOnlineSimulationConfig(baseInfo).fogOfWar).toBe(true);

		const openMapInfo: RoomInfo = {
			...baseInfo,
			config: { ...baseInfo.config, fogOfWar: false }
		};
		const initWest = createOnlineSimulation(openMapInfo, members, 'u_west_1');
		const initEast = createOnlineSimulation(openMapInfo, members, 'u_east_1');

		expect(initWest.sim.config.fogOfWar).toBe(false);
		expect(initEast.sim.config.fogOfWar).toBe(false);
		expect(
			initWest.sim.isPointRevealed('west', initWest.sim.castles.east.x, initWest.sim.castles.east.y)
		).toBe(true);
		expect(
			initEast.sim.isPointRevealed('east', initEast.sim.castles.west.x, initEast.sim.castles.west.y)
		).toBe(true);
	});

	it('reconciles late remote commands without desyncing building completion or castle HP', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initB = createOnlineSimulation(baseInfo, members, 'u_east_1');
		const room = new LocalRoom(baseInfo, members);
		const desyncs: number[] = [];

		let currentSimA = initA.sim;
		let currentSimB = initB.sim;
		const activeSlots = {
			u_west_1: initA.uidToSlot.u_west_1,
			u_east_1: initA.uidToSlot.u_east_1
		};
		const syncA = new MatchSync({
			sim: initA.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: activeSlots,
			commandLeadTicks: 24,
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim,
			onSimResynced: (nextSim) => {
				currentSimA = nextSim;
			}
		});

		const syncB = new MatchSync({
			sim: initB.sim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: activeSlots,
			commandLeadTicks: 24,
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_east_1').sim,
			onSimResynced: (nextSim) => {
				currentSimB = nextSim;
			},
			onDesync: (info) => desyncs.push(info.tick)
		});

		// Peer B steps ahead to tick 60 before Peer A's tick-10 move arrives
		for (let t = 0; t < 60; t++) {
			currentSimB.step(1 / 60);
		}

		// Peer A is at tick 10 and sends a BUILD with targetTick = 34 (< Peer B's tick 60)
		for (let t = 0; t < 10; t++) {
			initA.sim.step(1 / 60);
		}
		await syncA.dispatch('BUILD', { buildingType: 'cg11_forge', x: 25, y: 20 });

		// Both peers pause, replay to tick 60, and observe the coordinated resume countdown.
		const recoveryDeadline = Date.now() + 4500;
		while ((syncA.isPausedForDesync || syncB.isPausedForDesync) && Date.now() < recoveryDeadline) {
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
		expect(syncA.isPausedForDesync, syncA.getForensicLog() + '\n' + syncB.getForensicLog()).toBe(
			false
		);
		expect(syncB.isPausedForDesync).toBe(false);

		// Both peers advance to tick 300 and verify checksums + buildings match identically
		for (let t = 60; t < 300; t++) {
			syncA.flushTick(currentSimA.tick);
			syncB.flushTick(currentSimB.tick);
			currentSimA.step(1 / 60);
			currentSimB.step(1 / 60);
			if (currentSimA.tick % 120 === 0) {
				await syncA.broadcastChecksum();
				await syncB.broadcastChecksum();
			}
		}

		expect(desyncs).toEqual([]);
		expect(
			computeSimStateChecksum(currentSimA),
			`A=${computeSimStateSignature(currentSimA).raw}\nB=${computeSimStateSignature(currentSimB).raw}`
		).toBe(computeSimStateChecksum(currentSimB));
		expect(currentSimA.buildings.length).toBe(currentSimB.buildings.length);

		syncA.dispose();
		syncB.dispose();
	});

	it('schedules in-game PAUSE on identical targetTick across peers without drift', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initB = createOnlineSimulation(baseInfo, members, 'u_east_1');
		const room = new LocalRoom(baseInfo, members);

		const syncA = new MatchSync({
			sim: initA.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initA.uidToSlot,
			commandLeadTicks: 24
		});
		const syncB = new MatchSync({
			sim: initB.sim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: initB.uidToSlot,
			commandLeadTicks: 24
		});

		for (let t = 0; t < 50; t++) {
			initA.sim.step(1 / 60);
			initB.sim.step(1 / 60);
		}

		await syncA.dispatch('PAUSE');
		// Advance both to tick 80 (past scheduled PAUSE at tick 74); both must halt at exact tick 74
		for (let t = 0; t < 30; t++) {
			syncA.flushTick(initA.sim.tick);
			syncB.flushTick(initB.sim.tick);
			initA.sim.step(1 / 60);
			initB.sim.step(1 / 60);
		}

		expect(initA.sim.isRunning).toBe(false);
		expect(initB.sim.isRunning).toBe(false);
		expect(initA.sim.tick).toBe(74);
		expect(initB.sim.tick).toBe(74);
		expect(computeSimStateChecksum(initA.sim)).toBe(computeSimStateChecksum(initB.sim));

		syncA.dispose();
		syncB.dispose();
	});

	it('resets sim.tick to 0 and keeps workers responsive across NEXT_ROUND in online matches', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initB = createOnlineSimulation(baseInfo, members, 'u_east_1');
		const room = new LocalRoom(baseInfo, members);

		const syncA = new MatchSync({
			sim: initA.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initA.uidToSlot,
			commandLeadTicks: 24
		});
		const syncB = new MatchSync({
			sim: initB.sim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: initB.uidToSlot,
			commandLeadTicks: 24
		});

		// Advance Round 1 to tick 300 with pending rescue strike / build state, then end Round 1
		for (let t = 0; t < 300; t++) {
			initA.sim.step(1 / 60);
			initB.sim.step(1 / 60);
		}
		expect(initA.sim.tick).toBe(300);
		initA.sim.players.west.worker!.pendingRescueStrike = { x: 1600, y: 1200 };
		initB.sim.players.west.worker!.pendingRescueStrike = { x: 1600, y: 1200 };
		initA.sim.winner = 'west';
		initB.sim.winner = 'west';

		await syncA.dispatch('NEXT_ROUND', { round: 1 });

		expect(initA.sim.round).toBe(2);
		expect(initB.sim.round).toBe(2);
		expect(initA.sim.tick).toBe(0);
		expect(initB.sim.tick).toBe(0);
		expect(initA.sim.players.west.worker?.pendingRescueStrike).toBeNull();

		// Dispatch MOVE_WORKER & BUILD in Round 2; both must schedule from tick 0 + lead (24) and move workers immediately
		const startWorkerX = initA.sim.players.west.worker!.x;
		await syncA.dispatch('MOVE_WORKER', { worldX: 1100, worldY: 950 });

		for (let t = 0; t < 90; t++) {
			syncA.flushTick(initA.sim.tick);
			syncB.flushTick(initB.sim.tick);
			initA.sim.step(1 / 60);
			initB.sim.step(1 / 60);
		}

		expect(initA.sim.players.west.worker!.x).not.toBe(startWorkerX);
		expect(Math.round(initA.sim.players.west.worker!.x)).toBe(
			Math.round(initB.sim.players.west.worker!.x)
		);
		expect(computeSimStateChecksum(initA.sim)).toBe(computeSimStateChecksum(initB.sim));

		syncA.dispose();
		syncB.dispose();
	});

	it('never drops out-of-order seq moves arriving behind higher seq numbers', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initB = createOnlineSimulation(baseInfo, members, 'u_east_1');

		const watchers: Array<
			(snap: { info: RoomInfo; members: Member[]; moves: import('./roomTypes').Move[] }) => void
		> = [];
		const sharedRoom = new LocalRoom(baseInfo, members);
		const transportA = sharedRoom.transport({ as: 'u_west_1' });
		const transportB = sharedRoom.transport({ as: 'u_east_1' });

		// Custom transport for Peer B that delivers seq 2 BEFORE seq 1 (simulating Firebase latency compensation)
		const delayedTransportB: import('./roomTypes').RoomTransport = {
			...transportB,
			watch: (onSnap) => {
				const cb = (s: {
					info: RoomInfo;
					members: Member[];
					moves: import('./roomTypes').Move[];
				}) => onSnap(s);
				watchers.push(cb);
				onSnap({ info: baseInfo, members, moves: [] });
				const unwatch = transportB.watch((snapshot) => {
					if (snapshot.moves.some((move) => move.type.startsWith('RESYNC_'))) cb(snapshot);
				});
				return () => {
					unwatch();
					const idx = watchers.indexOf(cb);
					if (idx !== -1) watchers.splice(idx, 1);
				};
			}
		};

		let currentSimA = initA.sim;
		let currentSimB = initB.sim;
		const desyncs: number[] = [];
		let resyncedA = false;
		let resyncedB = false;

		const syncA = new MatchSync({
			sim: initA.sim,
			transport: transportA,
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initA.uidToSlot,
			commandLeadTicks: 24,
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim,
			onSimResynced: (nextSim) => {
				currentSimA = nextSim;
				resyncedA = true;
			}
		});

		const syncB = new MatchSync({
			sim: initB.sim,
			transport: delayedTransportB,
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: initB.uidToSlot,
			commandLeadTicks: 24,
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_east_1').sim,
			onSimResynced: (nextSim) => {
				currentSimB = nextSim;
				resyncedB = true;
			},
			onDesync: (info) => desyncs.push(info.tick)
		});

		for (let t = 0; t < 20; t++) {
			currentSimA.step(1 / 60);
			currentSimB.step(1 / 60);
		}

		// Peer A writes seq 1 (west BUILD) and Peer B writes seq 2 (east BUILD)
		const move1 = {
			seq: 1,
			by: 'u_west_1',
			type: 'BUILD',
			payload: {
				tick: 44,
				team: 'west' as const,
				playerSlot: 1,
				buildingType: 'cg11_forge',
				x: 25,
				y: 20
			}
		};
		const move2 = {
			seq: 2,
			by: 'u_east_1',
			type: 'BUILD',
			payload: {
				tick: 44,
				team: 'east' as const,
				playerSlot: 2,
				buildingType: 'cg11_forge',
				x: 25,
				y: 20
			}
		};

		// Peer A sees both in order 1 -> 2
		await transportA.append(move1);
		await transportB.append(move2);

		// Peer B sees seq 2 FIRST, then steps past tick 44, and THEN receives delayed seq 1
		for (const w of watchers) w({ info: baseInfo, members, moves: [move2] });
		for (let t = 20; t < 60; t++) {
			syncA.flushTick(currentSimA.tick);
			syncB.flushTick(currentSimB.tick);
			currentSimA.step(1 / 60);
			currentSimB.step(1 / 60);
		}
		for (const w of watchers) w({ info: baseInfo, members, moves: [move1, move2] });
		const resyncDeadline = Date.now() + 1000;
		while ((!resyncedA || !resyncedB) && Date.now() < resyncDeadline) {
			await new Promise((resolve) => setTimeout(resolve, 5));
		}
		expect(desyncs).toEqual([]);
		expect(resyncedA).toBe(true);
		expect(resyncedB).toBe(true);
		expect(currentSimA.tick).toBe(60);
		expect(currentSimB.tick).toBe(60);
		expect(currentSimA.buildings.length).toBe(2);
		expect(currentSimB.buildings.length).toBe(2);
		expect(
			computeSimStateChecksum(currentSimA),
			`A=${computeSimStateSignature(currentSimA).raw}\nB=${computeSimStateSignature(currentSimB).raw}`
		).toBe(computeSimStateChecksum(currentSimB));

		syncA.dispose();
		syncB.dispose();
	});

	it('automatically recovers from transient state divergence on CHECKSUM mismatch via resyncSimulationToTick', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initB = createOnlineSimulation(baseInfo, members, 'u_east_1');
		let currentSimB = initB.sim;
		const room = new LocalRoom(baseInfo, members);
		const desyncsB: number[] = [];
		let resyncCount = 0;

		const syncA = new MatchSync({
			sim: initA.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initA.uidToSlot
		});
		const syncB = new MatchSync({
			sim: currentSimB,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: initB.uidToSlot,
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_east_1').sim,
			onSimResynced: (nextSim) => {
				currentSimB = nextSim;
				resyncCount++;
			},
			onDesync: (info) => desyncsB.push(info.tick)
		});

		await syncA.dispatch('BUILD', { buildingType: 'cg11_forge', x: 25, y: 20 });
		for (let t = 0; t < 120; t++) {
			initA.sim.step(1 / 60);
			currentSimB.step(1 / 60);
		}

		// Inject transient state corruption on Peer B
		currentSimB.players.west.gold = 999999;
		currentSimB.castles.east.hp = 1234;
		expect(computeSimStateChecksum(initA.sim)).not.toBe(computeSimStateChecksum(currentSimB));

		// Peer A broadcasts authoritative checksum -> Peer B detects mismatch, resyncs from history, and heals
		await syncA.broadcastChecksum();
		await new Promise((resolve) => setTimeout(resolve, 25));

		expect(resyncCount).toBe(1);
		expect(desyncsB).toEqual([120]);
		expect(computeSimStateChecksum(currentSimB)).toBe(computeSimStateChecksum(initA.sim));

		syncA.dispose();
		syncB.dispose();
	});

	it('fires onDesync and respects cooldown when checksum divergence cannot be healed by replay', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initB = createOnlineSimulation(baseInfo, members, 'u_east_1');
		const room = new LocalRoom(baseInfo, members);
		const desyncsB: number[] = [];
		let resyncCount = 0;

		const syncB = new MatchSync({
			sim: initB.sim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: initB.uidToSlot,
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_east_1').sim,
			onSimResynced: () => {
				resyncCount++;
			},
			onDesync: (info) => desyncsB.push(info.tick)
		});

		for (let t = 0; t < 60; t++) {
			initA.sim.step(1 / 60);
			initB.sim.step(1 / 60);
		}

		const transportA = room.transport({ as: 'u_west_1' });
		await transportA.append({
			seq: 1,
			by: 'u_west_1',
			type: 'CHECKSUM',
			payload: { tick: 60, checksum: 'deadbeef' }
		});
		// Second mismatch within cooldown window should fire onDesync directly without re-running resync
		await transportA.append({
			seq: 4,
			by: 'u_west_1',
			type: 'CHECKSUM',
			payload: { tick: 60, checksum: 'cafebabe' }
		});
		await new Promise((resolve) => setTimeout(resolve, 25));

		expect(resyncCount).toBe(1);
		expect(desyncsB).toEqual([60]);

		syncB.dispose();
	});

	it('preserves remaining seq budget for gameplay commands when approaching MOVE_SEQ_MAX', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const room = new LocalRoom(baseInfo, members);
		const syncA = new MatchSync({
			sim: initA.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initA.uidToSlot
		});

		// Simulate high-water seq near the extended cap
		await room.transport({ as: 'u_west_1' }).append({
			seq: 900_001,
			by: 'u_west_1',
			type: 'CHAT',
			payload: { tick: 0 }
		});

		const beatOk = await syncA.sendHeartbeat();
		const sumOk = await syncA.broadcastChecksum();
		expect(beatOk).toBe(false);
		expect(sumOk).toBe(false);

		// Gameplay command still succeeds
		const buildOk = await syncA.dispatch('BUILD', { buildingType: 'cg11_forge', x: 25, y: 20 });
		expect(buildOk).toBe(true);
		expect(initA.sim.buildings.length).toBe(1);

		syncA.dispose();
	});

	it('anchors recovery to the live server tick for a lagging client', async () => {
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const moves: Move[] = [];
		const stopWatching = room.transport().watch((snapshot) => {
			moves.splice(0, moves.length, ...snapshot.moves);
		});
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: { u_west_1: 1, u_east_1: 2 },
			getTargetTick: () => 1200,
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim
		});
		try {
			await room.transport({ as: 'u_east_1' }).append({
				seq: 1,
				by: 'u_east_1',
				type: 'CHECKSUM',
				payload: { tick: 0, checksum: 'deadbeef' }
			});
			await vi.waitFor(() => expect(moves.some((move) => move.type === 'RESYNC_BEGIN')).toBe(true));
			expect(moves.find((move) => move.type === 'RESYNC_BEGIN')?.payload?.tick).toBe(1200);
		} finally {
			sync.dispose();
			stopWatching();
		}
	});

	it('fails closed when the live recovery target exceeds the replay limit', async () => {
		const room = new LocalRoom(baseInfo, members);
		const init = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const moves: Move[] = [];
		const stopWatching = room.transport().watch((snapshot) => {
			moves.splice(0, moves.length, ...snapshot.moves);
		});
		const sync = new MatchSync({
			sim: init.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			uidToSlot: init.uidToSlot,
			getTargetTick: () => 216_001,
			createResyncSimulation: () => createOnlineSimulation(baseInfo, members, 'u_west_1').sim
		});
		try {
			await room.transport({ as: 'u_east_1' }).append({
				seq: 1,
				by: 'u_east_1',
				type: 'CHECKSUM',
				payload: { tick: 0, checksum: 'deadbeef' }
			});
			await vi.waitFor(() => expect(sync.desyncRecoveryFailed).toBe(true));
			expect(moves.some((move) => move.type === 'RESYNC_BEGIN')).toBe(false);
			expect(sync.getForensicLog()).toContain('recovery target exceeds replay limit');
		} finally {
			sync.dispose();
			stopWatching();
		}
	});

	it('keeps full parity across extended command matrix (UPGRADE_FORGE, REPAIR, SELL, CASTLE_SHOT, RESTART_MATCH) and late joiner hydration', async () => {
		const initA = createOnlineSimulation(baseInfo, members, 'u_west_1');
		const initB = createOnlineSimulation(baseInfo, members, 'u_east_1');
		const room = new LocalRoom(baseInfo, members);
		const desyncs: number[] = [];

		for (const p of [...initA.sim.allPlayers, ...initB.sim.allPlayers]) {
			p.gold = 5000;
			p.lumber = 5000;
		}

		const syncA = new MatchSync({
			sim: initA.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initA.uidToSlot,
			onDesync: (info) => desyncs.push(info.tick)
		});
		const syncB = new MatchSync({
			sim: initB.sim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: initB.uidToSlot,
			onDesync: (info) => desyncs.push(info.tick)
		});

		await syncA.dispatch('BUILD', { buildingType: 'cg11_forge', x: 25, y: 20 });
		for (let t = 0; t < 180; t++) {
			initA.sim.step(1 / 60);
			initB.sim.step(1 / 60);
		}

		const targetBuilding = initA.sim.buildings[0];
		expect(targetBuilding).toBeDefined();

		await syncA.dispatch('UPGRADE_FORGE', { forgeType: 'attack' });
		await syncA.dispatch('REPAIR', { targetId: targetBuilding.instanceId });
		await syncB.dispatch('UPGRADE_CASTLE_CANNON');
		await syncB.dispatch('CASTLE_SHOT', { targetId: 'short' });
		await syncA.dispatch('BRIDGE_REPAIR');

		for (let t = 0; t < 120; t++) {
			initA.sim.step(1 / 60);
			initB.sim.step(1 / 60);
		}

		await syncA.dispatch('SELL', { targetId: targetBuilding.instanceId });
		expect(initA.sim.buildings.length).toBe(0);
		expect(initB.sim.buildings.length).toBe(0);
		await syncA.broadcastChecksum();
		await syncB.broadcastChecksum();

		expect(desyncs).toEqual([]);
		expect(computeSimStateChecksum(initA.sim)).toBe(computeSimStateChecksum(initB.sim));

		// Late-joining spectator / reconnecting player hydrates from tick 0 and reaches identical state
		const initC = createOnlineSimulation(baseInfo, members, 'u_west_1');
		for (const p of initC.sim.allPlayers) {
			p.gold = 5000;
			p.lumber = 5000;
		}
		const syncC = new MatchSync({
			sim: initC.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: initC.uidToSlot
		});
		expect(initC.sim.tick).toBeGreaterThanOrEqual(300);
		expect(computeSimStateChecksum(initC.sim)).toBe(computeSimStateChecksum(initA.sim));

		// RESTART_MATCH resets both peers cleanly
		await syncA.dispatch('RESTART_MATCH');
		expect(initA.sim.tick).toBe(0);
		expect(initB.sim.tick).toBe(0);
		expect(computeSimStateChecksum(initA.sim)).toBe(computeSimStateChecksum(initB.sim));

		syncA.dispose();
		syncB.dispose();
		syncC.dispose();
	});

	it('preserves server move.at and maintains 4-player (2v2) parity over 2400 ticks with commanders, spells, and late resyncs', async () => {
		const validated = validatePlayerMove({
			seq: 1,
			by: 'u_west_1',
			type: 'RESUME',
			at: 1_700_000_123,
			payload: { tick: 0 }
		});
		expect(validated.valid).toBe(true);
		expect(validated.sanitized?.at).toBe(1_700_000_123);

		const info2v2: RoomInfo = {
			...baseInfo,
			seed: 88888,
			roster: [
				{ uid: 'u_west_1', name: 'W1', team: 'west', slot: 1, race: 'Альянс' },
				{ uid: 'u_west_2', name: 'W2', team: 'west', slot: 3, race: 'Ельфи' },
				{ uid: 'u_east_1', name: 'E1', team: 'east', slot: 2, race: 'Орки' },
				{ uid: 'u_east_2', name: 'E2', team: 'east', slot: 4, race: 'Нежить' }
			]
		};
		const room = new LocalRoom(info2v2, members);
		const peers = (['u_west_1', 'u_west_2', 'u_east_1', 'u_east_2'] as const).map((uid, idx) => {
			const init = createOnlineSimulation(info2v2, members, uid);
			for (const p of init.sim.allPlayers) {
				p.gold = 3000;
				p.lumber = 3000;
			}
			const state = { sim: init.sim, desyncs: [] as number[] };
			const sync = new MatchSync({
				sim: state.sim,
				transport: room.transport({ as: uid }),
				localUid: uid,
				localTeam: init.localTeam,
				localSlot: init.localSlot,
				uidToSlot: init.uidToSlot,
				commandLeadTicks: 24,
				createResyncSimulation: () => {
					const fresh = createOnlineSimulation(info2v2, members, uid).sim;
					for (const p of fresh.allPlayers) {
						p.gold = 3000;
						p.lumber = 3000;
					}
					return fresh;
				},
				onSimResynced: (nextSim) => {
					state.sim = nextSim;
				},
				onDesync: (info) => state.desyncs.push(info.tick)
			});
			return { uid, idx, state, sync };
		});

		// All 4 players build barracks and commander hall
		await peers[0].sync.dispatch('BUILD', { buildingType: 'h000', x: 24, y: 18 });
		await peers[1].sync.dispatch('BUILD', { buildingType: 'h00S', x: 20, y: 24 });
		await peers[2].sync.dispatch('BUILD', { buildingType: 'h029', x: 24, y: 18 });
		await peers[3].sync.dispatch('BUILD', { buildingType: 'h01K', x: 20, y: 24 });
		await peers[0].sync.dispatch('BUILD', { buildingType: 'cg12_commander', x: 28, y: 18 });
		await peers[2].sync.dispatch('BUILD', { buildingType: 'cg12_commander', x: 28, y: 18 });

		for (let t = 0; t < 2400; t++) {
			if (t === 600) {
				await peers[0].sync.dispatch('SELECT_COMMANDER', { commanderId: 'random' });
				await peers[2].sync.dispatch('SELECT_COMMANDER', { commanderId: 'random' });
			}
			if (t === 900) {
				await peers[2].sync.dispatch('CASTLE_SHOT', { targetId: 'short' });
			}
			if (t === 1200) {
				await peers[0].sync.dispatch('RESCUE_STRIKE');
			}
			for (const p of peers) {
				p.sync.flushTick(p.state.sim.tick);
				p.state.sim.step(1 / 60);
			}
			if (t > 0 && t % 450 === 0) {
				for (const p of peers) {
					await p.sync.broadcastChecksum();
				}
			}
		}

		const refSum = computeSimStateChecksum(peers[0].state.sim);
		for (const p of peers) {
			expect(p.state.desyncs).toEqual([]);
			expect(computeSimStateChecksum(p.state.sim)).toBe(refSum);
			p.sync.dispose();
		}
	});

	it('queues an ahead-of-coordinator RESYNC_REQUEST and triggers recovery when coordinator reaches that tick', async () => {
		const duoMembers = members.filter(
			(member) => member.uid === 'u_west_1' || member.uid === 'u_east_1'
		);
		const duoInfo: RoomInfo = {
			...baseInfo,
			config: { ...baseInfo.config, teamSize: 1 },
			roster: baseInfo.roster?.filter(
				(player) => player.uid === 'u_west_1' || player.uid === 'u_east_1'
			)
		};
		const room = new LocalRoom(duoInfo, duoMembers);
		const hostInit = createOnlineSimulation(duoInfo, duoMembers, 'u_west_1');
		const peerInit = createOnlineSimulation(duoInfo, duoMembers, 'u_east_1');
		for (let t = 0; t < 20; t++) {
			hostInit.sim.step(1 / 60);
		}
		for (let t = 0; t < 30; t++) {
			peerInit.sim.step(1 / 60);
		}
		const moves: Move[] = [];
		const unwatch = room.transport().watch((snap) => moves.splice(0, moves.length, ...snap.moves));
		const hostSync = new MatchSync({
			sim: hostInit.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: hostInit.uidToSlot,
			getRecoveryCoordinatorUid: () => 'u_west_1',
			createResyncSimulation: () => createOnlineSimulation(duoInfo, duoMembers, 'u_west_1').sim
		});
		const peerTransport = room.transport({ as: 'u_east_1' });
		try {
			await peerTransport.append({
				seq: 1,
				by: 'u_east_1',
				type: 'RESYNC_REQUEST',
				payload: { tick: 30, checksum: 'deadbeef' }
			});
			expect(hostSync.isPausedForDesync).toBe(false);
			for (let t = 20; t < 30; t++) {
				hostInit.sim.step(1 / 60);
			}
			hostSync.recordCheckpointChecksum();
			await vi.waitFor(() => {
				expect(hostSync.isPausedForDesync).toBe(true);
				expect(moves.some((m) => m.type === 'RESYNC_BEGIN')).toBe(true);
			});
		} finally {
			unwatch();
			hostSync.dispose();
		}
	});

	it('accepts coordinator RESYNC_BEGIN when a lagging client sim.tick is more than 600 ticks behind serverTarget', async () => {
		const duoMembers = members.filter(
			(member) => member.uid === 'u_west_1' || member.uid === 'u_east_1'
		);
		const duoInfo: RoomInfo = {
			...baseInfo,
			config: { ...baseInfo.config, teamSize: 1 },
			roster: baseInfo.roster?.filter(
				(player) => player.uid === 'u_west_1' || player.uid === 'u_east_1'
			)
		};
		const room = new LocalRoom(duoInfo, duoMembers);
		const lagInit = createOnlineSimulation(duoInfo, duoMembers, 'u_east_1');
		// Simulate a backgrounded tab whose local sim.tick fell 900 ticks behind live server clock
		for (let t = 0; t < 100; t++) lagInit.sim.step(1 / 60);
		const lagSync = new MatchSync({
			sim: lagInit.sim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: lagInit.uidToSlot,
			getTargetTick: () => 1000,
			getRecoveryCoordinatorUid: () => 'u_west_1',
			createResyncSimulation: () => createOnlineSimulation(duoInfo, duoMembers, 'u_east_1').sim
		});

		try {
			await room
				.transport({ as: 'u_west_1' })
				.append({ seq: 1, by: 'u_west_1', type: 'RESYNC_BEGIN', payload: { tick: 1000 } });
			await vi.waitFor(() => expect(lagSync.isPausedForDesync).toBe(true));
			await vi.waitFor(() => expect(lagSync.sim.tick).toBe(1000), { timeout: 5000 });
			expect(lagSync.getForensicLog()).not.toContain('RESYNC_BEGIN_REJECTED');
		} finally {
			lagSync.dispose();
		}
	});

	it('completes RESYNC_RESUME when host/coordinator migrates mid-recovery', async () => {
		const duoMembers = members.filter(
			(member) => member.uid === 'u_west_1' || member.uid === 'u_east_1'
		);
		const duoInfo: RoomInfo = {
			...baseInfo,
			config: { ...baseInfo.config, teamSize: 1 },
			roster: baseInfo.roster?.filter(
				(player) => player.uid === 'u_west_1' || player.uid === 'u_east_1'
			)
		};
		const room = new LocalRoom(duoInfo, duoMembers);
		const westInit = createOnlineSimulation(duoInfo, duoMembers, 'u_west_1');
		const eastInit = createOnlineSimulation(duoInfo, duoMembers, 'u_east_1');
		let coordinatorUid = 'u_west_1';
		const westSync = new MatchSync({
			sim: westInit.sim,
			transport: room.transport({ as: 'u_west_1' }),
			localUid: 'u_west_1',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: westInit.uidToSlot,
			getTargetTick: () => 120,
			getRecoveryCoordinatorUid: () => coordinatorUid,
			createResyncSimulation: () => createOnlineSimulation(duoInfo, duoMembers, 'u_west_1').sim
		});
		const eastSync = new MatchSync({
			sim: eastInit.sim,
			transport: room.transport({ as: 'u_east_1' }),
			localUid: 'u_east_1',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: eastInit.uidToSlot,
			getTargetTick: () => 120,
			getRecoveryCoordinatorUid: () => coordinatorUid,
			createResyncSimulation: () => createOnlineSimulation(duoInfo, duoMembers, 'u_east_1').sim
		});

		try {
			await room
				.transport({ as: 'u_west_1' })
				.append({ seq: 1, by: 'u_west_1', type: 'RESYNC_BEGIN', payload: { tick: 120 } });
			await vi.waitFor(() => {
				expect(westSync.sim.tick).toBe(120);
				expect(eastSync.sim.tick).toBe(120);
			});

			// Migrate coordinator to east before countdown completes
			coordinatorUid = 'u_east_1';
			await vi.waitFor(
				() => {
					expect(westSync.isPausedForDesync).toBe(false);
					expect(eastSync.isPausedForDesync).toBe(false);
				},
				{ timeout: 6000 }
			);
		} finally {
			westSync.dispose();
			eastSync.dispose();
		}
	}, 8000);
});
