import { describe, expect, it, vi } from 'vitest';
import {
	selectAutoHandoverUid,
	selectCountdownCoordinatorUid,
	shouldStartOnlineCountdown,
	startOnlineBattleSession
} from './onlineBattleSession';
import { LocalRoom } from './localRoom';
import type { MatchSyncOptions } from './matchSync';
import { pickFirstAvailableSeat, pickNextTeamSlot } from './onlineMatchSetup';
import { canJoinAsSpectator, MAX_ROOM_SPECTATORS, normalizeSpectatorMode } from './roomTypes';
import { isCompatibleLobbyRoom } from './lobby';
import { RULES_VERSION } from './rulesVersion';
import type { Member, RoomInfo } from './roomTypes';

describe('onlineBattleSession handover selection', () => {
	const members: Member[] = [
		{ uid: 'host_u1', name: 'Host', role: 'player', order: 1, slot: 1, team: 'west' },
		{ uid: 'spec_u2', name: 'Viewer', role: 'spectator', order: 2, team: 'west' },
		{ uid: 'peer_u3', name: 'PeerA', role: 'player', order: 3, slot: 2, team: 'east' },
		{ uid: 'peer_u4', name: 'PeerB', role: 'player', order: 4, slot: 3, team: 'west' }
	];

	it('returns null when current host is still present online', () => {
		expect(selectAutoHandoverUid(members, ['host_u1', 'peer_u3', 'peer_u4'], 'host_u1')).toBeNull();
	});

	describe('onlineBattleSession recovery clock', () => {
		it('reconstructs the clock after a completed recovery on reconnect', async () => {
			const members: Member[] = [
				{ uid: 'host', name: 'Host', role: 'player', order: 1, team: 'west', slot: 1 },
				{ uid: 'peer', name: 'Peer', role: 'player', order: 2, team: 'east', slot: 2 }
			];
			const info: RoomInfo = {
				gameId: 'castlefight',
				rulesVersion: RULES_VERSION,
				seed: 42,
				status: 'playing',
				hostUid: 'host',
				createdAt: 1,
				startedAt: 1_000_000,
				config: { modeId: 'standard', teamSize: 1, targetWins: 2 },
				roster: [
					{ uid: 'host', name: 'Host', team: 'west', slot: 1, race: 'Альянс' },
					{ uid: 'peer', name: 'Peer', team: 'east', slot: 2, race: 'Орки' }
				]
			};
			const { createOnlineSimulation } = await import('./onlineMatchSetup');
			const { computeSimStateChecksum } = await import('./matchSync');
			const checksum = computeSimStateChecksum(createOnlineSimulation(info, members, 'host').sim);
			const room = new LocalRoom(info, members);
			const host = room.transport({ as: 'host' });
			const peer = room.transport({ as: 'peer' });
			await peer.append({
				seq: 1,
				by: 'peer',
				type: 'CHECKSUM',
				payload: { tick: 0, checksum: 'deadbeef' }
			});
			room.tick(1000);
			await host.append({ seq: 2, by: 'host', type: 'RESYNC_BEGIN', payload: { tick: 0 } });
			await host.append({
				seq: 3,
				by: 'host',
				type: 'RESYNC_CHECKSUM',
				payload: { tick: 0, recoverySeq: 2, checksum }
			});
			await peer.append({
				seq: 4,
				by: 'peer',
				type: 'RESYNC_CHECKSUM',
				payload: { tick: 0, recoverySeq: 2, checksum }
			});
			room.tick(1000);
			await host.append({
				seq: 5,
				by: 'host',
				type: 'RESYNC_READY',
				payload: { tick: 0, recoverySeq: 2 }
			});
			await peer.append({
				seq: 6,
				by: 'peer',
				type: 'RESYNC_READY',
				payload: { tick: 0, recoverySeq: 2 }
			});
			room.tick(3000);
			await host.append({
				seq: 7,
				by: 'host',
				type: 'RESYNC_RESUME',
				payload: { tick: 0, recoverySeq: 2 }
			});
			room.tick(1000);
			vi.doMock('$lib/net/roomNet', () => ({
				liveNet: {
					me: async () => 'host',
					peekRoom: async () => info,
					peekMembers: async () => members,
					roomTransport: async () => host,
					trackPresence: async () => () => {},
					watchPresence: async () => () => {}
				}
			}));
			try {
				const session = await startOnlineBattleSession('LOCAL', true, {
					sim: createOnlineSimulation(info, members, 'host').sim,
					onSimInitialized: () => {},
					onHostChange: () => {},
					onPeerStatusChange: () => {},
					onPeerPing: () => {},
					onDesync: () => {},
					onGone: () => {},
					onCommandApplied: () => {},
					onMatchStarted: () => {},
					onErrorNotice: () => {}
				});
				expect(session?.matchSync.isPausedForDesync).toBe(false);
				expect(session?.getTargetTick()).toBe(120);
				session?.dispose();
			} finally {
				vi.doUnmock('$lib/net/roomNet');
			}
		});

		it('preserves the original pause anchor across recovery retries', async () => {
			vi.useFakeTimers();
			const members: Member[] = [
				{ uid: 'host', name: 'Host', role: 'player', order: 1, team: 'west', slot: 1 },
				{ uid: 'peer', name: 'Peer', role: 'player', order: 2, team: 'east', slot: 2 }
			];
			const info: RoomInfo = {
				gameId: 'castlefight',
				rulesVersion: RULES_VERSION,
				seed: 42,
				status: 'playing',
				hostUid: 'host',
				createdAt: 1,
				startedAt: 1_000_000,
				config: { modeId: 'standard', teamSize: 1, targetWins: 2 },
				roster: [
					{ uid: 'host', name: 'Host', team: 'west', slot: 1, race: 'Альянс' },
					{ uid: 'peer', name: 'Peer', team: 'east', slot: 2, race: 'Орки' }
				]
			};
			const room = new LocalRoom(info, members);
			let options: MatchSyncOptions | undefined;
			vi.doMock('$lib/net/roomNet', () => ({
				liveNet: {
					me: async () => 'host',
					peekRoom: async () => info,
					peekMembers: async () => members,
					roomTransport: async () => room.transport({ as: 'host' }),
					trackPresence: async () => () => {},
					watchPresence: async () => () => {}
				}
			}));
			vi.doMock('$lib/net/matchSync', () => ({
				MatchSync: class {
					isLocalSpectatorRecovery = false;
					constructor(nextOptions: MatchSyncOptions) {
						options = nextOptions;
					}
					dispose() {}
				}
			}));
			try {
				const { createOnlineSimulation } = await import('./onlineMatchSetup');
				const session = await startOnlineBattleSession('LOCAL', true, {
					sim: createOnlineSimulation(info, members, 'host').sim,
					onSimInitialized: () => {},
					onHostChange: () => {},
					onPeerStatusChange: () => {},
					onPeerPing: () => {},
					onDesync: () => {},
					onGone: () => {},
					onCommandApplied: () => {},
					onMatchStarted: () => {},
					onErrorNotice: () => {}
				});
				expect(session).not.toBeNull();
				expect(options).toBeDefined();
				room.tick(1000);
				options?.onDesyncPauseChange?.(true, false);
				options?.onCommandApplied?.({
					seq: 1,
					by: 'host',
					type: 'RESYNC_BEGIN',
					at: room.transport().now()
				});
				room.tick(4000);
				options?.onCommandApplied?.({
					seq: 2,
					by: 'host',
					type: 'RESYNC_BEGIN',
					at: room.transport().now()
				});
				room.tick(4000);
				options?.onCommandApplied?.({
					seq: 3,
					by: 'host',
					type: 'RESYNC_RESUME',
					at: room.transport().now()
				});
				expect(session?.getTargetTick()).toBe(60);
				session?.dispose();
			} finally {
				vi.doUnmock('$lib/net/roomNet');
				vi.doUnmock('$lib/net/matchSync');
				vi.useRealTimers();
			}
		});
	});

	it('picks the lowest-order online player while ignoring spectators', () => {
		expect(selectAutoHandoverUid(members, ['spec_u2', 'peer_u3', 'peer_u4'], 'host_u1')).toBe(
			'peer_u3'
		);
		expect(selectAutoHandoverUid(members, ['spec_u2', 'peer_u4'], 'host_u1')).toBe('peer_u4');
		expect(selectAutoHandoverUid(members, ['spec_u2'], 'host_u1')).toBeNull();
	});
});

describe('spectator policy & lobby compatibility', () => {
	it('defaults spectator mode to anytime and validates allowed states', () => {
		expect(normalizeSpectatorMode(undefined)).toBe('anytime');
		expect(normalizeSpectatorMode('invalid')).toBe('anytime');
		expect(normalizeSpectatorMode('none')).toBe('none');
		expect(normalizeSpectatorMode('lobby')).toBe('lobby');

		expect(
			canJoinAsSpectator({ status: 'lobby', spectatorMode: 'none', spectatorCount: 0 })
		).toEqual({ allowed: false, reason: 'disabled' });
		expect(
			canJoinAsSpectator({ status: 'lobby', spectatorMode: 'lobby', spectatorCount: 0 })
		).toEqual({ allowed: true });
		expect(
			canJoinAsSpectator({ status: 'playing', spectatorMode: 'lobby', spectatorCount: 0 })
		).toEqual({ allowed: false, reason: 'lobbyOnly' });
		expect(
			canJoinAsSpectator({ status: 'playing', spectatorMode: 'anytime', spectatorCount: 2 })
		).toEqual({ allowed: true });
		expect(
			canJoinAsSpectator({
				status: 'playing',
				spectatorMode: 'anytime',
				spectatorCount: MAX_ROOM_SPECTATORS
			})
		).toEqual({ allowed: false, reason: 'full' });
	});

	it('keeps live anytime matches visible in lobby feed while hiding none/lobby live games', () => {
		const now = Date.now();
		expect(
			isCompatibleLobbyRoom(
				{
					code: 'LIVE1',
					hostUid: 'u1',
					hostName: 'Host',
					gameId: 'castlefight',
					rulesVersion: RULES_VERSION,
					players: 2,
					maxPlayers: 2,
					spectators: 1,
					status: 'playing',
					spectatorMode: 'anytime',
					modeId: 'standard',
					createdAt: now - 1000
				},
				now
			)
		).toBe(true);

		expect(
			isCompatibleLobbyRoom(
				{
					code: 'LIVE2',
					hostUid: 'u1',
					hostName: 'Host',
					gameId: 'castlefight',
					rulesVersion: RULES_VERSION,
					players: 2,
					maxPlayers: 2,
					spectators: 0,
					status: 'playing',
					spectatorMode: 'lobby',
					modeId: 'standard',
					createdAt: now - 1000
				},
				now
			)
		).toBe(false);
	});

	it('never starts race-pick countdown while room is still in lobby', () => {
		const simWithPendingPick = {
			allPlayers: [
				{ isBot: false, pendingRacePick: true },
				{ isBot: true, pendingRacePick: false }
			]
		} as never;

		expect(shouldStartOnlineCountdown('lobby', simWithPendingPick)).toBe(false);
		expect(shouldStartOnlineCountdown('over', simWithPendingPick)).toBe(false);
		expect(shouldStartOnlineCountdown('playing', simWithPendingPick)).toBe(true);
		expect(
			shouldStartOnlineCountdown('playing', {
				allPlayers: [{ isBot: false, pendingRacePick: false }]
			} as never)
		).toBe(false);
	});

	it('falls back to lowest-order active player for countdown coordination and ignores spectator slots', () => {
		const specHostMembers: Member[] = [
			{ uid: 'host_u1', name: 'Host', role: 'spectator', order: 1, slot: 1, team: 'west' },
			{ uid: 'peer_u2', name: 'Peer2', role: 'player', order: 3, slot: 2, team: 'east' },
			{ uid: 'peer_u3', name: 'Peer3', role: 'player', order: 2, slot: 3, team: 'west' }
		];

		expect(selectCountdownCoordinatorUid(specHostMembers, 'host_u1')).toBe('peer_u3');
		expect(
			selectCountdownCoordinatorUid(
				[{ uid: 'host_u1', name: 'Host', role: 'spectator', order: 1 }],
				'host_u1'
			)
		).toBeNull();
		expect(pickNextTeamSlot(specHostMembers, 'west')).toBe(1);
		expect(pickFirstAvailableSeat(specHostMembers, 'west')).toEqual({ team: 'west', slot: 1 });
	});
});
