export * from './types';
export * from './constants';
export * from './data/ltdData';
export * from './engine/prng';
export * from './engine/abilities';
export * from './engine/combatEngine';
export * from './engine/titles';
export * from './engine/eventScheduler';
export * from './engine/kingAndShop';
export * from './engine/ltdSimulation';
export * from './bot/ltdBotAI';
export * from './net/ltdMoveApplier';
export * from './net/ltdMatchSync';
export * from './renderer/ltdVisualRegistry';
export * from './renderer/LtdArenaRenderer';
export type { DeterministicGameSim, DeterministicPlayerRef } from '$lib/engine/simInterface';

export function getLtdModuleInfo(): { id: string; version: string } {
	return {
		id: 'legion-td-x20',
		version: '1.0.0'
	};
}
