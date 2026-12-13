import { LTD_TITLES_CONFIG } from '../data/ltdData';
import type { LtdPlayerState } from '../types';

export interface LtdTitleAssignment {
	slot: number;
	category: number;
	titleUk: string;
	titleEn: string;
}

/**
 * Assigns unique non-empty titles per player after tournaments without repeats across the match.
 */
export function assignTournamentTitles(
	players: readonly LtdPlayerState[],
	tournamentWinnerSlot: number | null,
	usedTitlesInMatch: Set<string>
): LtdTitleAssignment[] {
	const active = players.filter((p) => !p.eliminated && !p.disconnected);
	if (active.length === 0) return [];

	const pickUnique = (categoryIndex: number): { uk: string; en: string } | null => {
		const cat = LTD_TITLES_CONFIG.categories.find((c) => c.category === categoryIndex);
		if (!cat) return null;
		for (let i = 0; i < cat.namesUk.length; i++) {
			const uk = cat.namesUk[i] ?? '';
			const en = cat.namesEn[i] ?? uk;
			if (uk.length > 0 && !usedTitlesInMatch.has(uk)) {
				usedTitlesInMatch.add(uk);
				return { uk, en };
			}
		}
		return null;
	};

	const assignedBySlot = new Map<number, LtdTitleAssignment>();
	const tryAssign = (slot: number, category: number): boolean => {
		if (assignedBySlot.has(slot)) return false;
		const picked = pickUnique(category);
		if (!picked) return false;
		assignedBySlot.set(slot, { slot, category, titleUk: picked.uk, titleEn: picked.en });
		const player = active.find((p) => p.slot === slot);
		if (player) {
			player.assignedTitles.push(picked.uk);
		}
		return true;
	};

	// Category 0: Tournament winner
	if (tournamentWinnerSlot !== null) {
		tryAssign(tournamentWinnerSlot, 0);
	}

	// Category 1: Fastest wave clear
	const cleared = active
		.filter((p) => p.waveClearTime !== null)
		.sort((a, b) => (a.waveClearTime ?? 9999) - (b.waveClearTime ?? 9999));
	if (cleared.length > 0) tryAssign(cleared[0].slot, 1);

	// Category 2: Most leaked (only if someone actually leaked)
	const leakers = active
		.filter((p) => p.totalLeaked > 0)
		.sort((a, b) => b.totalLeaked - a.totalLeaked);
	if (leakers.length > 0) tryAssign(leakers[0].slot, 2);

	// Category 3: Zero leaks
	const clean = active.filter((p) => p.totalLeaked === 0);
	if (clean.length > 0) tryAssign(clean[0].slot, 3);

	// Category 4: Boosted waves on altar
	const boosters = active.filter((p) => p.altar.usedInMatch);
	if (boosters.length > 0) tryAssign(boosters[0].slot, 4);

	// Category 5: Never boosted waves
	const cautious = active.filter((p) => !p.altar.usedInMatch);
	if (cautious.length > 0) tryAssign(cautious[0].slot, 5);

	// Category 6: Most gold in reserve
	const richestGold = [...active].sort((a, b) => b.gold - a.gold);
	if (richestGold.length > 0) tryAssign(richestGold[0].slot, 6);

	// Category 7: Richest army value
	const richestArmy = [...active].sort((a, b) => b.armyValue - a.armyValue);
	if (richestArmy.length > 0) tryAssign(richestArmy[0].slot, 7);

	// Category 8: Most event damage
	const topDmg = active
		.filter((p) => p.eventDamage > 0)
		.sort((a, b) => b.eventDamage - a.eventDamage);
	if (topDmg.length > 0) tryAssign(topDmg[0].slot, 8);

	// Category 9: Last place (lowest wins / damage)
	const lastPlace = [...active].sort(
		(a, b) => a.eventWins - b.eventWins || a.eventDamage - b.eventDamage
	);
	if (lastPlace.length > 0) tryAssign(lastPlace[0].slot, 9);

	// Category 10: Fallback for remaining players
	for (const p of active) {
		if (!assignedBySlot.has(p.slot)) {
			if (!tryAssign(p.slot, 10)) {
				// Guaranteed unique synthetic fallback if all 12 backups exhausted in ultra-long game
				const fallbackTitleUk = `Ветеран #${p.slot}-${usedTitlesInMatch.size + 1}`;
				const fallbackTitleEn = `Veteran #${p.slot}-${usedTitlesInMatch.size + 1}`;
				usedTitlesInMatch.add(fallbackTitleUk);
				assignedBySlot.set(p.slot, {
					slot: p.slot,
					category: 10,
					titleUk: fallbackTitleUk,
					titleEn: fallbackTitleEn
				});
				p.assignedTitles.push(fallbackTitleUk);
			}
		}
	}

	return active.map((p) => assignedBySlot.get(p.slot)!);
}

export function getLeakJokeForWave(wave: number): { uk: string; en: string } {
	const jokes = LTD_TITLES_CONFIG.leakJokes;
	const idx = Math.abs(wave - 1) % jokes.length;
	return jokes[idx] ?? jokes[0];
}
