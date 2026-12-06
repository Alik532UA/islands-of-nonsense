import { describe, it, expect, vi } from 'vitest';
import {
	handleArenaKeyDown,
	handleArenaKeyUp,
	type ArenaHotkeyContext,
	type ArenaKeyEvent
} from './arenaHotkeys';

function mkKey(overrides: Partial<ArenaKeyEvent> = {}): ArenaKeyEvent {
	return {
		key: 'a',
		code: 'KeyA',
		repeat: false,
		ctrlKey: false,
		altKey: false,
		metaKey: false,
		target: null,
		preventDefault: vi.fn(),
		...overrides
	};
}

function mkCtx(overrides: Partial<ArenaHotkeyContext> = {}): ArenaHotkeyContext {
	return {
		isDesyncBlocked: false,
		isSpectatorView: false,
		isBattlePhase: true,
		controlPreset: 'islands-of-nonsense',
		heldPanKeys: new Set<string>(),
		isBlinkTargeting: false,
		isRescueTargeting: false,
		isRadialOpen: false,
		isHelpOpen: false,
		isPauseMenuOpen: false,
		isForgeOpen: false,
		isCommanderOpen: false,
		isGuideOpen: false,
		isShopOpen: false,
		isSettingsOpen: false,
		isLeaveModalOpen: false,
		hasActiveSelectionOrItemTarget: false,
		isWorkerGridActive: false,
		canDoubleTapSpace: () => false,
		canDoubleTapEnter: () => false,
		syncKeyboardPan: vi.fn(),
		cancelBlink: vi.fn(),
		cancelRescue: vi.fn(),
		closeRadial: vi.fn(),
		closeHelp: vi.fn(),
		resumeFromPauseMenu: vi.fn(),
		clearAllSelectionsAndModals: vi.fn(),
		openPauseMenu: vi.fn(),
		openExclusiveModal: vi.fn(),
		fireCastleCannon: vi.fn(),
		selectOwnWorker: vi.fn(),
		selectOwnCastle: vi.fn(),
		togglePause: vi.fn(() => true),
		activateBlinkTargeting: vi.fn(),
		castRaceSkill: vi.fn(),
		activateRescueTargeting: vi.fn(),
		toggleRadial: vi.fn(),
		tryRepairSelected: vi.fn(() => false),
		...overrides
	};
}

describe('arenaHotkeys', () => {
	it('ignores all shortcuts while desync recovery blocks input', () => {
		const ctx = mkCtx({ isDesyncBlocked: true });
		const ev = mkKey({ key: 'Escape', code: 'Escape' });
		handleArenaKeyDown(ev, ctx);
		expect(ctx.openPauseMenu).not.toHaveBeenCalled();
		expect(ctx.clearAllSelectionsAndModals).not.toHaveBeenCalled();
	});

	it('handles Escape layering: cancels targeting before radial, help, pause, selection, or opening pause', () => {
		const esc = () => mkKey({ key: 'Escape', code: 'Escape' });

		const c1 = mkCtx({ isBlinkTargeting: true, isRadialOpen: true });
		handleArenaKeyDown(esc(), c1);
		expect(c1.cancelBlink).toHaveBeenCalledTimes(1);
		expect(c1.closeRadial).not.toHaveBeenCalled();

		const c2 = mkCtx({ isRadialOpen: true, isHelpOpen: true });
		handleArenaKeyDown(esc(), c2);
		expect(c2.closeRadial).toHaveBeenCalledTimes(1);
		expect(c2.closeHelp).not.toHaveBeenCalled();

		const c3 = mkCtx({ hasActiveSelectionOrItemTarget: true });
		handleArenaKeyDown(esc(), c3);
		expect(c3.clearAllSelectionsAndModals).toHaveBeenCalledTimes(1);
		expect(c3.openPauseMenu).not.toHaveBeenCalled();

		const c4 = mkCtx();
		handleArenaKeyDown(esc(), c4);
		expect(c4.clearAllSelectionsAndModals).toHaveBeenCalledTimes(1);
		expect(c4.openPauseMenu).toHaveBeenCalledTimes(1);
	});

	it('tracks WASD pan keys in islands-of-nonsense preset and clears on keyup', () => {
		const held = new Set<string>();
		const syncKeyboardPan = vi.fn();
		const ctx = mkCtx({ heldPanKeys: held, syncKeyboardPan });

		const wDown = mkKey({ key: 'w', code: 'KeyW' });
		handleArenaKeyDown(wDown, ctx);
		expect(wDown.preventDefault).toHaveBeenCalled();
		expect(held.has('w')).toBe(true);
		expect(syncKeyboardPan).toHaveBeenCalledTimes(1);

		handleArenaKeyUp({ key: 'w', code: 'KeyW' }, held, syncKeyboardPan);
		expect(held.has('w')).toBe(false);
		expect(syncKeyboardPan).toHaveBeenCalledTimes(2);
	});

	it('routes battle hotkeys and blocks gameplay hotkeys for spectators', () => {
		const ctx = mkCtx();
		handleArenaKeyDown(mkKey({ key: 't', code: 'KeyT' }), ctx);
		handleArenaKeyDown(mkKey({ key: 'g', code: 'KeyG' }), ctx);
		handleArenaKeyDown(mkKey({ key: 'e', code: 'KeyE' }), ctx);
		handleArenaKeyDown(mkKey({ key: 'z', code: 'KeyZ' }), ctx);
		handleArenaKeyDown(mkKey({ key: 'x', code: 'KeyX' }), ctx);
		expect(ctx.fireCastleCannon).toHaveBeenNthCalledWith(1, 'short');
		expect(ctx.fireCastleCannon).toHaveBeenNthCalledWith(2, 'long');
		expect(ctx.toggleRadial).toHaveBeenCalledWith('army');
		expect(ctx.castRaceSkill).toHaveBeenCalledTimes(1);
		expect(ctx.activateRescueTargeting).toHaveBeenCalledTimes(1);

		const specCtx = mkCtx({ isSpectatorView: true });
		handleArenaKeyDown(mkKey({ key: 'z', code: 'KeyZ' }), specCtx);
		handleArenaKeyDown(mkKey({ key: 'h', code: 'KeyH' }), specCtx);
		expect(specCtx.castRaceSkill).not.toHaveBeenCalled();
		expect(specCtx.openExclusiveModal).toHaveBeenCalledWith('help', true);
	});

	it('routes R to repair in classic preset when not using islands-of-nonsense radial', () => {
		const ctx = mkCtx({ controlPreset: 'classic' });
		handleArenaKeyDown(mkKey({ key: 'r', code: 'KeyR' }), ctx);
		expect(ctx.tryRepairSelected).toHaveBeenCalledTimes(1);
		expect(ctx.toggleRadial).not.toHaveBeenCalled();
	});
});
