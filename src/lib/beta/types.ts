export type Coverage = 'manual' | 'testable' | 'covered';

export const COVERAGE_ORDER: readonly Coverage[] = ['manual', 'testable', 'covered'];

export type Vote = 'ok' | 'fail' | 'unclear' | 'skip';

export interface Localized {
	uk: string;
	en: string;
}

export interface LocalizedSteps {
	uk: readonly string[];
	en: readonly string[];
}

export interface BetaCheck {
	id: string;
	category: Localized;
	text: Localized;
	steps?: LocalizedSteps;
	coverage: Coverage;
	testid?: string;
	key?: string;
	negative?: true;
	test?: string;
}

export interface BetaTab {
	id: string;
	title: Localized;
	routes: readonly string[];
	checks: readonly BetaCheck[];
}

export interface Mark {
	vote: Vote;
	version: string;
}

export type Marks = Record<string, Mark>;

export const tidOf = (id: string): string => id.replace(/_/g, '-');
