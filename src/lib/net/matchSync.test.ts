import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MatchSync } from './matchSync';
import { LocalRoom } from './localRoom';
import { Simulation } from '$lib/engine/simulation';
import type { RoomInfo, Member } from './roomTypes';

describe('MatchSync', () => {
	let simA: Simulation;
	let simB: Simulation;
	let room: LocalRoom;

	const defaultInfo: RoomInfo = {
		gameId: 'castlefight',
		rulesVersion: 1,
		seed: 999,
		status: 'playing',
		hostUid: 'player_a',
		createdAt: 1000,
		config: { modeId: 'standard', teamSize: 1, targetWins: 2 }
	};

	const defaultMembers: Member[] = [
		{ uid: 'player_a', name: 'Alice', role: 'player', team: 'west', order: 1 },
		{ uid: 'player_b', name: 'Bob', role: 'player', team: 'east', order: 2 }
	];

	beforeEach(() => {
		simA = new Simulation({ botDifficulty: 0, startGold: 1000, isRunning: false, seed: 999 });
		simB = new Simulation({ botDifficulty: 0, startGold: 1000, isRunning: false, seed: 999 });
		simA.decorations = [];
		simB.decorations = [];
		room = new LocalRoom(defaultInfo, defaultMembers);
	});

	it('takes every seat from the members when no roster was given', () => {
		const seated = new LocalRoom(
			defaultInfo,
			defaultMembers.map((member, i) => ({ ...member, slot: i + 1 }))
		);
		const sync = new MatchSync({
			sim: simA,
			transport: seated.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west'
		});
		expect(sync.getForensicLog()).toContain('uidToSlot={"player_a":1,"player_b":2}');
		sync.dispose();
	});

	it('synchronizes BUILD commands between both clients', async () => {
		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west'
		});

		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east'
		});

		// Player A dispatches a build command with valid tile coordinates
		const success = await syncA.dispatch('BUILD', {
			buildingType: 'h05X',
			x: 25,
			y: 20
		});

		expect(success).toBe(true);

		// Both simulations should now have the building placed
		expect(simA.buildings.length).toBe(1);
		expect(simB.buildings.length).toBe(1);
		expect(simB.buildings[0].defId).toBe('h05X');
		expect(simB.buildings[0].team).toBe('west');

		syncA.dispose();
		syncB.dispose();
	});

	it('synchronizes race skill ability usage across peers', async () => {
		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west'
		});

		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east'
		});

		simA.gameTime = 400; // unlocks race skill (> 300s)
		simB.gameTime = 400;

		await syncA.dispatch('USE_ABILITY');

		// Sim B should observe west race skill triggered
		expect(simB.raceSkillCooldown.west).toBeGreaterThan(0);

		syncA.dispose();
		syncB.dispose();
	});

	it('synchronizes RESCUE_STRIKE and updates castle rescue strike availability', async () => {
		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west'
		});

		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east'
		});

		simA.rescueStrikeCooldown.west = 0;
		simB.rescueStrikeCooldown.west = 0;

		await syncA.dispatch('RESCUE_STRIKE');

		expect(simA.rescueStrikeCooldown.west).toBeGreaterThan(0);
		expect(simB.rescueStrikeCooldown.west).toBeGreaterThan(0);

		syncA.dispose();
		syncB.dispose();
	});

	it('synchronizes SURRENDER command to forfeit match', async () => {
		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west'
		});

		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east'
		});

		await syncA.dispatch('SURRENDER');

		expect(simA.castles.west.hp).toBe(0);
		expect(simB.castles.west.hp).toBe(0);
		expect(simA.winner).toBe('east');
		expect(simB.winner).toBe('east');

		syncA.dispose();
		syncB.dispose();
	});

	it('notifies peer presence through onPeerStatusChange', () => {
		let detectedPeer = '';
		let isOnline = false;

		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west',
			onPeerStatusChange: (status) => {
				detectedPeer = status.peerUid;
				isOnline = status.online;
			}
		});

		expect(detectedPeer).toBe('player_b');
		expect(isOnline).toBe(true);

		syncA.dispose();
	});

	it('handles bidirectional moves in lockstep across both peers', async () => {
		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west'
		});

		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east'
		});

		// Player A builds on west
		await syncA.dispatch('BUILD', { buildingType: 'h05X', x: 25, y: 20, team: 'west' });
		// Player B builds on east
		simA.players.east.lumber = 2000;
		simB.players.east.lumber = 2000;
		await syncB.dispatch('BUILD', { buildingType: 'h008', x: 25, y: 20, team: 'east' });

		// Both simulations should contain both buildings in exact same positions
		expect(simA.buildings.length).toBe(2);
		expect(simB.buildings.length).toBe(2);
		expect(simA.buildings.map((b) => b.defId)).toEqual(simB.buildings.map((b) => b.defId));

		syncA.dispose();
		syncB.dispose();
	});

	it('dispatches heartbeat and computes peer round-trip latency', async () => {
		let reportedLatency: number | undefined;

		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west',
			onPeerPing: (ping) => {
				reportedLatency = ping.rtt;
			}
		});

		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east'
		});

		await syncB.sendHeartbeat();

		expect(reportedLatency).toBeDefined();
		expect(reportedLatency).toBeGreaterThanOrEqual(0);
		expect(syncA.getPeerLatency('player_b')).toBe(reportedLatency);

		syncA.dispose();
		syncB.dispose();
	});

	it('detects simulation desynchronization through checksum verification', async () => {
		let desyncDetected: { tick: number; localChecksum: string; remoteChecksum: string } | null =
			null;

		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west'
		});

		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east',
			onDesync: (info) => {
				desyncDetected = info;
			}
		});

		// Artificially alter Sim A state to simulate divergence
		simA.castles.west.hp -= 300;

		await syncA.broadcastChecksum();

		expect(desyncDetected).not.toBeNull();
		expect(desyncDetected!.remoteChecksum).not.toEqual(syncB.getSimChecksum());

		syncA.dispose();
		syncB.dispose();
	});

	it('synchronizes RESUME and UPGRADE_FORGE across peers without any cast', async () => {
		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west'
		});
		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east'
		});

		expect(simA.isRunning).toBe(false);
		expect(simB.isRunning).toBe(false);

		const resumed = await syncA.dispatch('RESUME');
		expect(resumed).toBe(true);
		expect(simA.isRunning).toBe(true);
		expect(simB.isRunning).toBe(true);

		const forged = await syncA.dispatch('UPGRADE_FORGE', { forgeType: 'attack' });
		expect(forged).toBe(true);
		expect(syncB.getAppliedSeq()).toBeGreaterThanOrEqual(2);

		syncA.dispose();
		syncB.dispose();
	});

	it('schedules gameplay moves for exact targetTick with commandLeadTicks and flushes deterministically', async () => {
		const seededA = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 999,
			isRunning: true
		});
		const seededB = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 999,
			isRunning: true
		});

		const syncA = new MatchSync({
			sim: seededA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west',
			commandLeadTicks: 3
		});
		const syncB = new MatchSync({
			sim: seededB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east',
			commandLeadTicks: 3
		});

		await syncA.dispatch('BUILD', { buildingType: 'h05X', x: 25, y: 20 });

		// Scheduled for tick 3, so neither simulation applies it at tick 0..2
		expect(seededA.buildings.length).toBe(0);
		expect(seededB.buildings.length).toBe(0);
		expect(syncA.getPendingMoveCount()).toBe(1);
		expect(syncB.getPendingMoveCount()).toBe(1);

		for (let t = 0; t < 3; t++) {
			syncA.flushTick(seededA.tick);
			syncB.flushTick(seededB.tick);
			seededA.step(1 / 60);
			seededB.step(1 / 60);
		}
		expect(seededA.buildings.length).toBe(0);
		expect(seededB.buildings.length).toBe(0);

		// At tick 3 both simulations execute the move identically
		syncA.flushTick(seededA.tick);
		syncB.flushTick(seededB.tick);
		expect(seededA.buildings.length).toBe(1);
		expect(seededB.buildings.length).toBe(1);
		expect(syncA.getSimChecksum()).toBe(syncB.getSimChecksum());

		syncA.dispose();
		syncB.dispose();
	});

	it('synchronizes NEXT_ROUND idempotently and RESTART_MATCH across peers', async () => {
		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west'
		});
		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east'
		});

		simA.round = 1;
		simB.round = 1;
		simA.winner = 'west';
		simB.winner = 'west';

		await syncA.dispatch('NEXT_ROUND', { round: 1 });
		// Duplicate NEXT_ROUND for round 1 must not skip round 2
		await syncB.dispatch('NEXT_ROUND', { round: 1 });

		expect(simA.round).toBe(2);
		expect(simB.round).toBe(2);
		expect(simA.winner).toBeNull();
		expect(simB.winner).toBeNull();

		await syncA.dispatch('RESTART_MATCH');
		expect(simA.round).toBe(1);
		expect(simB.round).toBe(1);
		expect(simA.score).toEqual({ west: 0, east: 0 });
		expect(simB.score).toEqual({ west: 0, east: 0 });

		syncA.dispose();
		syncB.dispose();
	});

	it('reconstructs identical simulation state deterministically on mid-match reload catch-up', async () => {
		const liveSimA = new Simulation({ botDifficulty: 0, startGold: 1000, seed: 7777 });
		const liveSimB = new Simulation({ botDifficulty: 0, startGold: 1000, seed: 7777 });
		liveSimA.isRunning = true;
		liveSimB.isRunning = true;

		const syncA = new MatchSync({
			sim: liveSimA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west',
			commandLeadTicks: 3
		});
		const syncB = new MatchSync({
			sim: liveSimB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east',
			commandLeadTicks: 3
		});

		await syncA.dispatch('BUILD', { buildingType: 'h05X', x: 25, y: 20 });
		for (let i = 0; i < 60; i++) {
			syncA.flushTick(liveSimA.tick);
			syncB.flushTick(liveSimB.tick);
			liveSimA.step(1 / 60);
			liveSimB.step(1 / 60);
		}
		await syncB.dispatch('BUILD', { buildingType: 'h008', x: 25, y: 20 });
		for (let i = 0; i < 120; i++) {
			syncA.flushTick(liveSimA.tick);
			syncB.flushTick(liveSimB.tick);
			liveSimA.step(1 / 60);
			liveSimB.step(1 / 60);
		}
		await syncA.broadcastChecksum();
		expect(syncA.getSimChecksum()).toBe(syncB.getSimChecksum());

		// Peer B reloads browser mid-match and joins fresh Simulation(tick 0)
		const reloadedSimB = new Simulation({ botDifficulty: 0, startGold: 1000, seed: 7777 });
		reloadedSimB.isRunning = true;
		let reloadDesyncs = 0;
		const reloadedSyncB = new MatchSync({
			sim: reloadedSimB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east',
			commandLeadTicks: 3,
			onDesync: () => {
				reloadDesyncs++;
			}
		});

		expect(reloadedSimB.tick).toBe(liveSimA.tick);
		expect(reloadedSyncB.getSimChecksum()).toBe(syncA.getSimChecksum());
		expect(reloadDesyncs).toBe(0);

		syncA.dispose();
		syncB.dispose();
		reloadedSyncB.dispose();
	});

	it('applies tick-0 RESUME before stepping during mid-match catch-up from paused state', async () => {
		const liveSimA = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 8888,
			isRunning: false
		});
		const syncA = new MatchSync({
			sim: liveSimA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west',
			commandLeadTicks: 3
		});

		await syncA.dispatch('RESUME');
		await syncA.dispatch('BUILD', { buildingType: 'h05X', x: 25, y: 20 });
		for (let i = 0; i < 60; i++) {
			syncA.flushTick(liveSimA.tick);
			liveSimA.step(1 / 60);
		}

		// Peer B starts paused (isRunning: false) as if room watcher hasn't started yet
		const pausedSimB = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 8888,
			isRunning: false
		});
		const syncB = new MatchSync({
			sim: pausedSimB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east',
			commandLeadTicks: 3
		});

		expect(pausedSimB.isRunning).toBe(true);
		expect(pausedSimB.tick).toBe(3);
		expect(pausedSimB.buildings.length).toBe(1);

		await syncA.dispatch('CHECKSUM', { checksum: syncA.getSimChecksum(), tick: liveSimA.tick });

		syncA.dispose();
		syncB.dispose();
	});

	it('computes fresh targetTick for queued dispatches and skips heartbeat while outbound write is in flight', async () => {
		const liveSimA = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 1234,
			isRunning: true
		});
		const baseTransport = room.transport({ as: 'player_a' });
		const appendedMoves: import('./roomTypes').Move[] = [];
		let releaseFirstWrite: () => void = () => {};
		let writeCount = 0;

		const slowTransport: import('./roomTypes').RoomTransport = {
			...baseTransport,
			async append(move) {
				writeCount++;
				if (writeCount === 1) {
					await new Promise<void>((resolve) => {
						releaseFirstWrite = resolve;
					});
				}
				appendedMoves.push(move);
				return baseTransport.append(move);
			}
		};

		const syncA = new MatchSync({
			sim: liveSimA,
			transport: slowTransport,
			localUid: 'player_a',
			localTeam: 'west',
			commandLeadTicks: 36
		});

		const firstDispatch = syncA.dispatch('MOVE_WORKER', { worldX: 1200, worldY: 1100 });
		const secondDispatch = syncA.dispatch('MOVE_WORKER', { worldX: 1300, worldY: 1150 });

		// Heartbeat must skip cleanly rather than queuing behind active outbound writes
		expect(await syncA.sendHeartbeat()).toBe(false);

		// Simulation advances 20 ticks while the first write is still in flight
		for (let i = 0; i < 20; i++) {
			liveSimA.step(1 / 60);
		}
		releaseFirstWrite();

		expect(await firstDispatch).toBe(true);
		expect(await secondDispatch).toBe(true);

		expect(appendedMoves).toHaveLength(2);
		expect(appendedMoves[0].payload?.tick).toBe(36);
		expect(appendedMoves[1].payload?.tick).toBe(56);
		expect(appendedMoves[1].seq).toBeGreaterThan(appendedMoves[0].seq);

		syncA.dispose();
	});

	it('awaits transport paceOutbound before locking targetTick and skips checksum broadcast while outbound is in flight', async () => {
		const liveSim = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 1234,
			isRunning: true
		});
		const baseTransport = room.transport({ as: 'player_a' });
		const appendedMoves: import('./roomTypes').Move[] = [];
		let releasePace: () => void = () => {};

		const pacedTransport: import('./roomTypes').RoomTransport = {
			...baseTransport,
			async paceOutbound() {
				await new Promise<void>((resolve) => {
					releasePace = resolve;
				});
			},
			async append(move) {
				appendedMoves.push(move);
				return baseTransport.append(move);
			}
		};

		const sync = new MatchSync({
			sim: liveSim,
			transport: pacedTransport,
			localUid: 'player_a',
			localTeam: 'west',
			commandLeadTicks: 24
		});

		const dispatchPromise = sync.dispatch('MOVE_WORKER', { worldX: 1200, worldY: 1100 });
		expect(await sync.broadcastChecksum()).toBe(false);

		for (let i = 0; i < 15; i++) liveSim.step(1 / 60);
		releasePace();
		expect(await dispatchPromise).toBe(true);
		expect(appendedMoves[0].payload?.tick).toBe(39);

		sync.dispose();
	});

	it('adapts commandLeadTicks with peer RTT and roster size', async () => {
		const liveSim = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 1234,
			isRunning: true
		});
		const sync = new MatchSync({
			sim: liveSim,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west',
			uidToSlot: { player_a: 1, player_b: 2 },
			commandLeadTicks: 24,
			adaptiveLead: true,
			minCommandLeadTicks: 20,
			maxCommandLeadTicks: 42
		});

		expect(sync.getEffectiveCommandLeadTicks()).toBe(24);
		liveSim.step(1 / 60);

		const transportB = room.transport({ as: 'player_b' });
		const t0 = transportB.now();

		// Simulate low-RTT heartbeat (60 ms): ceil((60*0.65 + 140) / 16.667) = 11 -> clamped to min 20
		room.tick(60);
		await transportB.append({
			seq: 1,
			by: 'player_b',
			type: 'HEARTBEAT',
			payload: { clientTime: t0, tick: 1 }
		});
		expect(sync.getEffectiveCommandLeadTicks()).toBe(20);

		// Simulate high-RTT heartbeat (380 ms) + larger roster (8 players):
		// ceil((380*0.65 + 140) / 16.667) = 24 + 9 (roster margin) = 33
		sync.setRosterSlots({
			player_a: 1,
			player_b: 2,
			p3: 3,
			p4: 4,
			p5: 5,
			p6: 6,
			p7: 7,
			p8: 8
		});
		room.tick(320);
		await transportB.append({
			seq: 2,
			by: 'player_b',
			type: 'HEARTBEAT',
			payload: { clientTime: t0, tick: 1 }
		});
		expect(sync.getEffectiveCommandLeadTicks()).toBe(33);

		sync.dispose();
	});

	it('recovers from rolling snapshot at tick >= 900 without replaying from tick 0', async () => {
		const makeSim = () =>
			new Simulation({
				botDifficulty: 0,
				startGold: 1200,
				seed: 777,
				teamSize: 1,
				isRunning: true
			});

		const simA = makeSim();
		const simB = makeSim();
		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: { player_a: 1, player_b: 2 },
			commandLeadTicks: 6,
			createResyncSimulation: makeSim
		});
		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: { player_a: 1, player_b: 2 },
			commandLeadTicks: 6,
			createResyncSimulation: makeSim
		});

		await syncA.dispatch('BUILD', { buildingType: 'h000', x: 25, y: 20 });

		for (let t = 0; t < 960; t++) {
			syncA.flushTick();
			syncB.flushTick();
			simA.step(1 / 60);
			simB.step(1 / 60);
			if (simA.tick === 900) {
				syncA.recordCheckpointChecksum();
				syncB.recordCheckpointChecksum();
			}
			if (simA.tick === 920) {
				await syncB.dispatch('BUILD', { buildingType: 'h029', x: 25, y: 20 });
			}
		}

		expect(simA.tick).toBe(960);
		await syncA.dispatch('RESYNC_BEGIN', { tick: 960 });

		await vi.waitFor(
			() => {
				expect(syncA.isPausedForDesync).toBe(false);
				expect(syncB.isPausedForDesync).toBe(false);
			},
			{ timeout: 5000 }
		);

		expect(syncA.getForensicLog()).toContain('RESYNC_FROM_SNAPSHOT');
		expect(syncA.getSimChecksum()).toBe(syncB.getSimChecksum());
		expect(syncA.sim.buildings).toHaveLength(2);

		syncA.dispose();
		syncB.dispose();
	}, 7000);

	it('evicts unverified poisoned snapshots on mismatch and recovers cleanly from tick 0', async () => {
		const makeSim = () =>
			new Simulation({
				botDifficulty: 0,
				startGold: 1200,
				seed: 777,
				teamSize: 1,
				isRunning: true
			});

		const simA = makeSim();
		const simB = makeSim();
		const syncA = new MatchSync({
			sim: simA,
			transport: room.transport({ as: 'player_a' }),
			localUid: 'player_a',
			localTeam: 'west',
			localSlot: 1,
			uidToSlot: { player_a: 1, player_b: 2 },
			commandLeadTicks: 6,
			createResyncSimulation: makeSim
		});
		const syncB = new MatchSync({
			sim: simB,
			transport: room.transport({ as: 'player_b' }),
			localUid: 'player_b',
			localTeam: 'east',
			localSlot: 2,
			uidToSlot: { player_a: 1, player_b: 2 },
			commandLeadTicks: 6,
			createResyncSimulation: makeSim
		});

		await syncA.dispatch('BUILD', { buildingType: 'h000', x: 25, y: 20 });

		for (let t = 0; t < 900; t++) {
			syncA.flushTick();
			syncB.flushTick();
			// Inject silent local divergence on A BEFORE tick 900 so the 900 snapshot is poisoned
			if (t === 500) {
				simA.players.west.gold += 333;
			}
			simA.step(1 / 60);
			simB.step(1 / 60);
		}

		// Capture unverified snapshot on A while diverged; no peer checksum for 900 has arrived yet
		syncA.recordCheckpointChecksum();
		syncB.recordCheckpointChecksum();

		for (let t = 900; t < 930; t++) {
			syncA.flushTick();
			syncB.flushTick();
			simA.step(1 / 60);
			simB.step(1 / 60);
		}

		// B broadcasts its clean tick-900 checksum at tick 930 -> triggers mismatch & must evict A's poisoned 900 snapshot
		await syncB.broadcastChecksum(900);

		await vi.waitFor(
			() => {
				expect(syncA.isPausedForDesync).toBe(false);
				expect(syncB.isPausedForDesync).toBe(false);
			},
			{ timeout: 5000 }
		);

		expect(syncA.getSimChecksum()).toBe(syncB.getSimChecksum());
		expect(syncA.getForensicLog()).not.toContain('RESYNC_FROM_SNAPSHOT');

		syncA.dispose();
		syncB.dispose();
	}, 7000);

	it('calibrates clock skew and echo RTT from own echoed move.at timestamps', async () => {
		const liveSim = new Simulation({
			botDifficulty: 0,
			startGold: 1000,
			seed: 1234,
			isRunning: true
		});
		const skewedNow = 1_000_000;
		const listeners = new Set<(snap: import('./roomTypes').RoomSnapshot) => void>();
		const info: import('./roomTypes').RoomInfo = {
			gameId: 'castlefight',
			rulesVersion: 2,
			seed: 1234,
			status: 'playing',
			hostUid: 'player_a',
			createdAt: 1,
			config: { modeId: 'standard', teamSize: 1, targetWins: 2 }
		};
		const members: import('./roomTypes').Member[] = [
			{ uid: 'player_a', name: 'A', role: 'player', order: 1, team: 'west', slot: 1 },
			{ uid: 'player_b', name: 'B', role: 'player', order: 2, team: 'east', slot: 2 }
		];
		const echoedMoves: import('./roomTypes').Move[] = [];
		const skewedTransport: import('./roomTypes').RoomTransport = {
			code: 'SKEW',
			now: () => skewedNow,
			watch: (onSnap) => {
				listeners.add(onSnap);
				onSnap({ info, members, moves: [...echoedMoves] });
				return () => listeners.delete(onSnap);
			},
			append: async (move) => {
				// Simulate 420ms clock skew between client transport.now() and authoritative serverTimestamp()
				echoedMoves.push({ ...move, at: skewedNow + 420 });
				for (const listener of listeners) {
					listener({ info, members, moves: [...echoedMoves] });
				}
				return true;
			},
			setStatus: async () => {},
			touch: async () => {}
		};

		const sync = new MatchSync({
			sim: liveSim,
			transport: skewedTransport,
			localUid: 'player_a',
			localTeam: 'west',
			uidToSlot: { player_a: 1, player_b: 2 },
			commandLeadTicks: 24,
			adaptiveLead: true
		});

		expect(sync.getServerClockOffsetMs()).toBe(0);
		await sync.sendHeartbeat();
		expect(sync.getServerClockOffsetMs()).toBeGreaterThanOrEqual(380);
		expect(sync.getServerClockOffsetMs()).toBeLessThanOrEqual(425);
		expect(sync.getCalibratedNowMs()).toBeGreaterThanOrEqual(skewedNow + 380);
		expect(sync.getForensicLog()).toContain('clockOffsetMs=');

		sync.dispose();
	});
});
