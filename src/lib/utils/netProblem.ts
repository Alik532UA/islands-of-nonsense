import { t } from '$lib/i18n';
import { isDenied } from '$lib/net/denied';
import { checkLiveRules, type RulesState } from '$lib/net/rulesLive';

export type NetProblemKind = 'offline' | 'reload' | 'mismatch' | 'rules' | 'emulator' | 'code';

export interface NetProblem {
	kind: NetProblemKind;
	title: string;
	message: string;
	recoverable: boolean;
}

export interface ClassifyNetProblemOptions {
	online?: boolean;
	rulesState?: RulesState;
}

function errorText(error: unknown): string {
	if (error instanceof Error) {
		const code = (error as { code?: unknown }).code;
		return `${typeof code === 'string' ? `${code} ` : ''}${error.message}`;
	}
	return String(error ?? '');
}

function problem(kind: NetProblemKind): NetProblem {
	return {
		kind,
		title: t(`netProblem.${kind}.title`),
		message: t(`netProblem.${kind}.message`),
		recoverable: kind !== 'code'
	};
}

/**
 * Classifies network, Firebase, or dynamic-module errors into actionable UX categories.
 */
export function classifyNetProblem(
	error: unknown,
	options: ClassifyNetProblemOptions = {}
): NetProblem {
	const msg = errorText(error);
	const browserOnline =
		options.online ??
		(typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
			? navigator.onLine
			: true);

	if (/emulator is not running/i.test(msg)) {
		return problem('emulator');
	}

	if (
		/Loading chunk|ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
			msg
		)
	) {
		return problem('reload');
	}

	if (
		!browserOnline ||
		/network[-_ ]request[-_ ]failed|ERR_INTERNET_DISCONNECTED|unavailable|timeout|Failed to fetch/i.test(
			msg
		)
	) {
		return problem('offline');
	}

	if (options.rulesState === 'stale' || isDenied(error)) {
		return problem('rules');
	}

	if (/desync|checksum mismatch|rules_version|stamp/i.test(msg)) {
		return problem('mismatch');
	}

	return problem('code');
}

/**
 * Probes live RTDB `__rulesVersion` when permission is denied so stale clients get an upgrade prompt.
 */
export async function probeNetProblem(error: unknown): Promise<NetProblem> {
	if (isDenied(error)) {
		const rulesState = await checkLiveRules(2000).catch(() => 'unknown' as const);
		return classifyNetProblem(error, { rulesState });
	}
	return classifyNetProblem(error);
}
