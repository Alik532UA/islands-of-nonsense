import { connect } from './firebase';
import { readProfileOrNull } from './account';
import { getDailyChallengeSpec, type DailyChallengeSpec } from '$lib/config/dailyChallenge';
import { t } from '$lib/i18n';
import { storage } from '$lib/services/storage';
import { logService } from '$lib/services/logService.svelte';

export interface DailyEntry {
	uid: string;
	name: string;
	avatar?: string;
	race?: string;
	score: number;
	durationSec?: number;
	at?: number;
}

export interface LocalDailyBest {
	dateKey: string;
	bestScore: number;
	durationSec: number;
	race: string;
}

const LOCAL_DAILY_KEY = 'daily_challenge_best';

export function getLocalDailyBest(
	dateKey: string = getDailyChallengeSpec().dateKey
): LocalDailyBest | null {
	const saved = storage.getJSON<LocalDailyBest | null>(LOCAL_DAILY_KEY, null);
	if (saved?.dateKey !== dateKey || !Number.isFinite(saved.bestScore)) return null;
	return saved;
}

const HOUR_MS = 3_600_000;

/**
 * The rules keep `at` equal to the time of writing but cannot compare it with the date in
 * the path, so rows sent for another day are dropped here. A match begun before midnight
 * may end after it.
 */
export function isFromDay(at: unknown, dateKey: string): boolean {
	const start = Date.parse(`${dateKey}T00:00:00Z`);
	return typeof at === 'number' && at >= start - HOUR_MS && at < start + 27 * HOUR_MS;
}

export async function fetchDailyBoard(
	dateKey: string = getDailyChallengeSpec().dateKey
): Promise<DailyEntry[]> {
	try {
		const { db } = await connect();
		const { get, limitToLast, orderByChild, query, ref } = await import('firebase/database');
		const found = await get(
			query(ref(db, `daily/${dateKey}`), orderByChild('score'), limitToLast(30))
		);
		if (!found.exists()) return [];
		const rows: DailyEntry[] = [];
		found.forEach((child) => {
			const row = child.val() as Omit<DailyEntry, 'uid'>;
			if (isFromDay(row.at, dateKey)) rows.push({ uid: child.key as string, ...row });
		});
		return rows.reverse();
	} catch (err) {
		logService.warn('network', 'daily board fetch failed', { err: String(err) });
		return [];
	}
}

export async function submitDailyResult(
	spec: DailyChallengeSpec,
	metrics: { score: number; durationSec: number; race: string }
): Promise<{ savedLocal: boolean; savedCloud: boolean }> {
	const cleanScore = Math.max(1, Math.min(100000, Math.floor(metrics.score)));
	const cleanDuration = Math.max(0, Math.min(86400, Math.round(metrics.durationSec)));

	const prev = getLocalDailyBest(spec.dateKey);
	let savedLocal = false;
	if (!prev || cleanScore > prev.bestScore) {
		savedLocal = storage.setJSON<LocalDailyBest>(LOCAL_DAILY_KEY, {
			dateKey: spec.dateKey,
			bestScore: cleanScore,
			durationSec: cleanDuration,
			race: metrics.race.slice(0, 32)
		});
	}

	let savedCloud = false;
	try {
		const { auth, uid, db } = await connect();
		if (!(auth.currentUser?.isAnonymous ?? true)) {
			const { get, ref, serverTimestamp, set } = await import('firebase/database');
			const existingSnap = await get(ref(db, `daily/${spec.dateKey}/${uid}/score`));
			const existingScore = existingSnap.exists() ? Number(existingSnap.val()) : 0;
			if (cleanScore > existingScore) {
				const prof = await readProfileOrNull();
				const displayName = (
					prof?.name ||
					auth.currentUser?.displayName ||
					t('online.defaultPlayerName')
				).slice(0, 48);
				await set(ref(db, `daily/${spec.dateKey}/${uid}`), {
					uid,
					name: displayName,
					...(prof?.avatar ? { avatar: prof.avatar.slice(0, 4096) } : {}),
					race: metrics.race.slice(0, 32),
					score: cleanScore,
					durationSec: cleanDuration,
					at: serverTimestamp()
				});
				savedCloud = true;
			}
		}
	} catch (err) {
		logService.warn('network', 'daily result submit failed', { err: String(err) });
	}

	return { savedLocal, savedCloud };
}
