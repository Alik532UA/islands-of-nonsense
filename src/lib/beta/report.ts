import { BETA_TABS } from './checklist';
import type { Marks, Vote } from './types';

export interface ReportContext {
	version: string;
	lang: 'uk' | 'en';
	theme: string;
	userAgent: string;
	nowIso: string;
}

const ORDER: Record<Vote, number> = {
	fail: 0,
	unclear: 1,
	skip: 2,
	ok: 3
};

export function buildBetaReport(marks: Marks, ctx: ReportContext): string {
	const uk = ctx.lang === 'uk';
	const labels: Record<Vote, string> = {
		fail: uk ? 'НЕ ПРАЦЮЄ' : 'BROKEN',
		unclear: uk ? 'НЕ ЗРОЗУМІЛО' : 'UNCLEAR',
		skip: uk ? 'ПРОПУЩЕНО' : 'SKIPPED',
		ok: uk ? 'ПРАЦЮЄ' : 'WORKS'
	};

	const lines: string[] = [
		`Islands of Nonsense v${ctx.version}`,
		ctx.nowIso,
		`lang: ${ctx.lang} · theme: ${ctx.theme}`,
		ctx.userAgent,
		''
	];

	const marked = BETA_TABS.flatMap((tab) =>
		tab.checks.filter((check) => marks[check.id]).map((check) => ({ tab, check }))
	).sort((a, b) => ORDER[marks[a.check.id].vote] - ORDER[marks[b.check.id].vote]);

	if (marked.length === 0) {
		lines.push(uk ? 'Жодного пункта не позначено.' : 'No items checked yet.');
		return lines.join('\n');
	}

	const staleWord = uk ? 'позначено на версії' : 'marked on version';
	const coveredWarn = uk
		? 'ПУНКТ ПОКРИТО АВТОТЕСТОМ — тест не побачив цієї помилки:'
		: 'COVERED BY AUTOMATED TEST — test missed this issue:';

	for (const { tab, check } of marked) {
		const mark = marks[check.id];
		const age = mark.version === ctx.version ? '' : ` (${staleWord} ${mark.version})`;
		lines.push(`[${labels[mark.vote]}] ${check.id} — ${tab.title[ctx.lang]}${age}`);
		lines.push(`    ${check.text[ctx.lang]}`);
		if (mark.vote === 'fail' && check.coverage === 'covered' && check.test) {
			lines.push(`    !!! ${coveredWarn} ${check.test}`);
		}
	}

	return lines.join('\n');
}
