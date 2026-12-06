import { isEditableTarget, shortcutLetter } from './hotkeys';

export interface ArenaKeyEvent {
	key: string;
	code: string;
	repeat: boolean;
	ctrlKey: boolean;
	altKey: boolean;
	metaKey: boolean;
	target: EventTarget | null;
	preventDefault: () => void;
}

export type ArenaModalTarget = 'forge' | 'commander' | 'guide' | 'shop' | 'help' | 'settings';

export interface ArenaHotkeyContext {
	isDesyncBlocked: boolean;
	isSpectatorView: boolean;
	isBattlePhase: boolean;
	controlPreset: string;
	heldPanKeys: Set<string>;
	isBlinkTargeting: boolean;
	isRescueTargeting: boolean;
	isRadialOpen: boolean;
	isHelpOpen: boolean;
	isPauseMenuOpen: boolean;
	isForgeOpen: boolean;
	isCommanderOpen: boolean;
	isGuideOpen: boolean;
	isShopOpen: boolean;
	isSettingsOpen: boolean;
	isLeaveModalOpen: boolean;
	hasActiveSelectionOrItemTarget: boolean;
	isWorkerGridActive: boolean;
	canDoubleTapSpace: () => boolean;
	canDoubleTapEnter: () => boolean;
	syncKeyboardPan: () => void;
	cancelBlink: () => void;
	cancelRescue: () => void;
	closeRadial: () => void;
	closeHelp: () => void;
	resumeFromPauseMenu: () => void;
	clearAllSelectionsAndModals: () => void;
	openPauseMenu: () => void;
	openExclusiveModal: (target: ArenaModalTarget, toggle: boolean) => void;
	fireCastleCannon: (mode: 'short' | 'long') => void;
	selectOwnWorker: (centerCamera: boolean) => void;
	selectOwnCastle: (centerCamera: boolean) => void;
	togglePause: () => boolean;
	activateBlinkTargeting: () => void;
	castRaceSkill: () => void;
	activateRescueTargeting: () => void;
	toggleRadial: (category: 'army' | 'special' | 'abilities') => void;
	tryRepairSelected: () => boolean;
}

const ARROW_PAN_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const WASD_PAN_KEYS = new Set(['w', 'a', 's', 'd']);

export function handleArenaKeyUp(
	e: Pick<ArenaKeyEvent, 'key' | 'code'>,
	heldPanKeys: Set<string>,
	syncPan: () => void
): void {
	const letter = shortcutLetter(e);
	let changed = false;
	if (heldPanKeys.delete(e.key)) changed = true;
	if (letter && heldPanKeys.delete(letter)) changed = true;
	if (changed) {
		syncPan();
	}
}

/**
 * Pure keyboard shortcut and camera-pan dispatcher for BattleArena.
 */
export function handleArenaKeyDown(e: ArenaKeyEvent, ctx: ArenaHotkeyContext): void {
	if (isEditableTarget(e.target)) return;
	if (ctx.isDesyncBlocked) return;

	const letter = shortcutLetter(e);
	const isModalBlocking =
		ctx.isForgeOpen ||
		ctx.isCommanderOpen ||
		ctx.isShopOpen ||
		ctx.isSettingsOpen ||
		ctx.isPauseMenuOpen ||
		ctx.isLeaveModalOpen ||
		ctx.isHelpOpen ||
		!ctx.isBattlePhase;

	if (ARROW_PAN_KEYS.has(e.key) && !isModalBlocking && !e.ctrlKey && !e.altKey && !e.metaKey) {
		e.preventDefault();
		if (!ctx.heldPanKeys.has(e.key)) {
			ctx.heldPanKeys.add(e.key);
			ctx.syncKeyboardPan();
		}
		return;
	}

	if (
		ctx.controlPreset === 'islands-of-nonsense' &&
		letter &&
		WASD_PAN_KEYS.has(letter) &&
		!isModalBlocking &&
		!e.ctrlKey &&
		!e.altKey &&
		!e.metaKey
	) {
		e.preventDefault();
		if (!ctx.heldPanKeys.has(letter)) {
			ctx.heldPanKeys.add(letter);
			ctx.syncKeyboardPan();
		}
		return;
	}

	if (e.key === 'Escape') {
		if (ctx.isBlinkTargeting) {
			ctx.cancelBlink();
			return;
		}
		if (ctx.isRescueTargeting) {
			ctx.cancelRescue();
			return;
		}
		if (ctx.isRadialOpen) {
			ctx.closeRadial();
			return;
		}
		if (ctx.isHelpOpen) {
			ctx.closeHelp();
			return;
		}
		if (ctx.isPauseMenuOpen) {
			ctx.resumeFromPauseMenu();
			return;
		}
		const hadActiveModalOrSelection =
			ctx.hasActiveSelectionOrItemTarget ||
			ctx.isForgeOpen ||
			ctx.isCommanderOpen ||
			ctx.isGuideOpen ||
			ctx.isShopOpen ||
			ctx.isSettingsOpen ||
			ctx.isHelpOpen;

		ctx.clearAllSelectionsAndModals();
		if (!hadActiveModalOrSelection) {
			ctx.openPauseMenu();
		}
		return;
	}

	if (e.key === 'F9') {
		e.preventDefault();
		ctx.openExclusiveModal('guide', true);
		return;
	}

	const hasBlockingModal =
		ctx.isForgeOpen ||
		ctx.isCommanderOpen ||
		ctx.isGuideOpen ||
		ctx.isShopOpen ||
		ctx.isSettingsOpen ||
		ctx.isHelpOpen;

	if (
		!hasBlockingModal &&
		!ctx.isSpectatorView &&
		!e.altKey &&
		!e.ctrlKey &&
		!e.repeat &&
		(letter === 't' || letter === 'g')
	) {
		e.preventDefault();
		ctx.fireCastleCannon(letter === 't' ? 'short' : 'long');
		return;
	}

	if (e.code === 'Space' && !e.repeat && !hasBlockingModal) {
		e.preventDefault();
		ctx.selectOwnWorker(ctx.canDoubleTapSpace());
		return;
	}
	if (e.code === 'Enter' && !e.repeat && !hasBlockingModal && !ctx.isSpectatorView) {
		e.preventDefault();
		ctx.selectOwnCastle(ctx.canDoubleTapEnter());
		return;
	}
	if (letter === 'p' && !e.repeat && !hasBlockingModal) {
		if (ctx.togglePause()) {
			e.preventDefault();
		}
		return;
	}
	if (ctx.isSpectatorView) {
		if ((letter === 'h' || e.key === '?') && !e.repeat && (!ctx.isWorkerGridActive || e.altKey)) {
			ctx.openExclusiveModal('help', true);
		}
		return;
	}

	if (letter === 'k' && !e.repeat && !e.ctrlKey && !e.altKey) {
		ctx.openExclusiveModal('forge', true);
	} else if (letter === 'f' && !e.repeat && !e.ctrlKey && !e.altKey) {
		e.preventDefault();
		ctx.activateBlinkTargeting();
	} else if (letter === 'c' && !e.repeat && (!ctx.isWorkerGridActive || e.altKey)) {
		ctx.openExclusiveModal('commander', true);
	} else if (letter === 'b' && !e.repeat && (!ctx.isWorkerGridActive || e.altKey)) {
		ctx.openExclusiveModal('shop', true);
	} else if (
		(letter === 'h' || e.key === '?') &&
		!e.repeat &&
		(!ctx.isWorkerGridActive || e.altKey)
	) {
		ctx.openExclusiveModal('help', true);
	} else if (letter === 'z' && !e.repeat && !e.ctrlKey && !e.altKey) {
		ctx.castRaceSkill();
	} else if (letter === 'x' && !e.repeat && !e.ctrlKey && !e.altKey) {
		e.preventDefault();
		ctx.activateRescueTargeting();
	} else if (ctx.controlPreset === 'islands-of-nonsense') {
		if (letter === 'e' && !e.repeat && !e.ctrlKey && !e.altKey) {
			ctx.toggleRadial('army');
		} else if (letter === 'r' && !e.repeat && !e.ctrlKey && !e.altKey) {
			ctx.toggleRadial('special');
		} else if (letter === 'q' && !e.repeat && !e.ctrlKey && !e.altKey) {
			ctx.toggleRadial('abilities');
		}
	} else if (letter === 'r' && !e.repeat && !hasBlockingModal) {
		ctx.tryRepairSelected();
	}
}
