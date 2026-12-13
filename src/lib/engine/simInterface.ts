import type { MatchTeam, PlayerColorDef } from './types';

export interface DeterministicPlayerRef {
	id: string;
	slot: number;
	team: MatchTeam;
	name: string;
	isBot: boolean;
	color: PlayerColorDef;
}

/**
 * Shared contract implemented by both Castle Fight Simulation and Legion TD LtdSimulation
 * so networking, replay, and loop controllers can drive either engine cleanly.
 */
export interface DeterministicGameSim<TSnapshot = unknown> {
	tick: number;
	gameTime: number;
	isRunning: boolean;
	speed: number;
	stateVersion: number;
	winner: MatchTeam | null;
	allPlayers: DeterministicPlayerRef[];
	step(dt: number): void;
	exportSnapshot(): TSnapshot;
	restoreSnapshot(snapshot: TSnapshot): void;
	getRngState(): number;
}
