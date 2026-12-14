import { APP_VERSION } from '$lib/config/version';
import { storage } from '$lib/services/storage';
import { ALL_CHECKS, BETA_TABS } from './checklist';
import type { BetaTab, Mark, Marks, Vote } from './types';

export const VERSION: string =
	typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : APP_VERSION;

const STORAGE_KEY = 'beta_checklist_marks';
const VOTES: readonly string[] = ['ok', 'fail', 'unclear', 'skip'];

const KNOWN = new Set(ALL_CHECKS.map((check) => check.id));

const isMark = (value: unknown): value is { vote: string; version: string } => {
	if (typeof value !== 'object' || value === null) return false;
	const mark = value as Record<string, unknown>;
	return (
		(VOTES.includes(mark.vote as string) || mark.vote === 'weird') &&
		typeof mark.version === 'string'
	);
};

/** Фільтр недовіреного вводу зі сховища (§ 8.6): невідомі ID й биті записи відкидаються. */
export function trustedMarks(raw: unknown, known: ReadonlySet<string> = KNOWN): Marks {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
	const out: Marks = {};
	for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
		if (!known.has(id) || !isMark(value)) continue;
		const vote = (value.vote === 'weird' ? 'unclear' : value.vote) as Vote;
		out[id] = { vote, version: value.version };
	}
	return out;
}

class BetaProgress {
	marks = $state<Marks>({});
	clearArmed = $state(false);
	private armTimer: ReturnType<typeof setTimeout> | undefined;

	/** Завантаження зі сховища лише після монтування (§ 7.4). */
	load(): void {
		this.marks = trustedMarks(storage.getJSON<unknown>(STORAGE_KEY, {}));
	}

	/** Повторне натискання на свіжій позначці знімає її; на старій — оновлює версію (§ 3.3). */
	vote(id: string, next: Vote): void {
		const current = this.marks[id];
		const updated = { ...this.marks };
		if (current?.vote === next && current.version === VERSION) {
			delete updated[id];
		} else {
			updated[id] = { vote: next, version: VERSION };
		}
		this.marks = updated;
		storage.setJSON(STORAGE_KEY, updated);
	}

	/** Стирання у два кроки з авто-роззброєнням через 5 секунд (§ 6.3). */
	requestClear(): boolean {
		if (!this.clearArmed) {
			this.clearArmed = true;
			clearTimeout(this.armTimer);
			this.armTimer = setTimeout(() => {
				this.clearArmed = false;
			}, 5000);
			return false;
		}
		this.clear();
		return true;
	}

	disarmClear(): void {
		clearTimeout(this.armTimer);
		this.clearArmed = false;
	}

	clear(): void {
		clearTimeout(this.armTimer);
		this.clearArmed = false;
		this.marks = {};
		storage.setJSON(STORAGE_KEY, {});
	}

	fresh(id: string): Mark | null {
		const mark = this.marks[id];
		return mark && mark.version === VERSION ? mark : null;
	}

	stale(id: string): boolean {
		const mark = this.marks[id];
		return mark !== undefined && mark.version !== VERSION;
	}

	doneIn(tab: BetaTab): number {
		return tab.checks.filter((check) => this.fresh(check.id) !== null).length;
	}

	get done(): number {
		return BETA_TABS.reduce((sum, tab) => sum + this.doneIn(tab), 0);
	}

	get total(): number {
		return ALL_CHECKS.length;
	}

	get staleCount(): number {
		return ALL_CHECKS.filter((check) => this.stale(check.id)).length;
	}
}

export const betaProgress = new BetaProgress();
