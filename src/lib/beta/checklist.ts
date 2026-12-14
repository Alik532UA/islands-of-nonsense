import hidden from '$lib/i18n/hidden-routes.json';
import { ACCOUNT_CHECKS, ONLINE_CHECKS } from './checks/onlineAccountChecks';
import { BATTLE_CHECKS } from './checks/battleChecks';
import { MENU_CHECKS } from './checks/menuAndPlayChecks';
import { SETTINGS_CHECKS } from './checks/settingsAndUiChecks';
import { COVERAGE_ORDER, type BetaCheck, type BetaTab, type Coverage } from './types';

export { tidOf } from './types';
export type {
	BetaCheck,
	BetaTab,
	Coverage,
	Localized,
	LocalizedSteps,
	Mark,
	Marks,
	Vote
} from './types';

/** Адреса сторінки — єдине джерело з переліку прихованих маршрутів (BETA-CHECKLIST-PAGE.md § 1). */
export const BETA_ROUTE: string = hidden.betaChecklist;

/**
 * Службові та вітринні маршрути, які не потребують вкладки користувацького чеклиста (§ 5.1).
 */
export const BETA_UNCOVERED_ROUTES: readonly string[] = [
	`/${hidden.betaChecklist}`,
	'/assets-showcase',
	'/audio-showcase',
	'/unit-silhouette-review'
];

export const BETA_TABS: readonly BetaTab[] = [
	{
		id: 'battle',
		title: { uk: 'Поле бою та Арена', en: 'Battle Arena & Combat' },
		routes: ['/play/battle'],
		checks: BATTLE_CHECKS
	},
	{
		id: 'menu',
		title: { uk: 'Режими й налаштування бою', en: 'Modes & Match Setup' },
		routes: ['/play', '/play/setup', '/play/legion'],
		checks: MENU_CHECKS
	},
	{
		id: 'online',
		title: { uk: 'Онлайн лобі та Мережа', en: 'Online Lobby & Net' },
		routes: ['/online'],
		checks: ONLINE_CHECKS
	},
	{
		id: 'account',
		title: { uk: 'Акаунт і Профіль', en: 'Account & Profile' },
		routes: ['/account'],
		checks: ACCOUNT_CHECKS
	},
	{
		id: 'settings',
		title: { uk: 'Налаштування й Оболонка', en: 'Settings & Shell' },
		routes: ['/'],
		checks: SETTINGS_CHECKS
	}
];

export const ALL_CHECKS: readonly BetaCheck[] = BETA_TABS.flatMap((tab) => tab.checks);

export const LEVELS: readonly Coverage[] = COVERAGE_ORDER;

export const byLevel = (tab: BetaTab, level: Coverage): BetaCheck[] =>
	tab.checks.filter((check) => check.coverage === level);
