<script lang="ts" module>
	import type { AttackType, ArmorType } from '../engine/types';
	import { DAMAGE_MULTIPLIERS } from '../engine/damageMatrix';
	import { t, getLocale, type Locale } from '$lib/i18n';

	export const ATTACK_NAMES_UK: Record<string, string> = {
		normal: 'Звичайна',
		pierce: 'Колюча',
		siege: 'Облога',
		magic: 'Магічна',
		chaos: 'Хаос',
		hero: 'Герой'
	};

	export const ARMOR_NAMES_UK: Record<string, string> = {
		none: 'Без броні',
		small: 'Легка',
		medium: 'Середня',
		large: 'Важка',
		fort: 'Укріплена',
		hero: 'Герой'
	};

	export const ATTACK_NAMES_EN: Record<string, string> = {
		normal: 'Normal',
		pierce: 'Pierce',
		siege: 'Siege',
		magic: 'Magic',
		chaos: 'Chaos',
		hero: 'Hero'
	};

	export const ARMOR_NAMES_EN: Record<string, string> = {
		none: 'Unarmored',
		small: 'Light',
		medium: 'Medium',
		large: 'Heavy',
		fort: 'Fortified',
		hero: 'Hero'
	};

	const ARMOR_HINTS_UK: Record<string, string> = {
		none: 'маги',
		small: 'лучники/літуни',
		medium: 'піхота',
		large: 'танки/бійці',
		fort: 'споруди',
		hero: 'боси'
	};

	const ARMOR_HINTS_EN: Record<string, string> = {
		none: 'casters',
		small: 'ranged/air',
		medium: 'infantry',
		large: 'tanks',
		fort: 'buildings',
		hero: 'bosses'
	};

	const ATTACK_HINTS_UK: Record<AttackType, string> = {
		normal: 'ближній бій',
		pierce: 'дальній бій',
		siege: 'облогові',
		magic: 'магія',
		chaos: 'чиста',
		hero: 'боси'
	};

	const ATTACK_HINTS_EN: Record<AttackType, string> = {
		normal: 'melee',
		pierce: 'ranged',
		siege: 'siege',
		magic: 'magic',
		chaos: 'pure',
		hero: 'bosses'
	};

	export function normalizeArmorKey(raw: string): ArmorType {
		const s = raw.toLowerCase();
		if (s === 'heavy' || s === 'large') return 'large';
		if (s === 'light' || s === 'small') return 'small';
		if (s === 'unarmored' || s === 'none') return 'none';
		if (s === 'fortified' || s === 'fort') return 'fort';
		if (s === 'hero') return 'hero';
		return 'medium';
	}

	export function normalizeAttackKey(raw: string): AttackType {
		const s = raw.toLowerCase();
		if (s === 'pierce' || s.includes('колюч')) return 'pierce';
		if (s === 'siege' || s.includes('облог')) return 'siege';
		if (s === 'magic' || s.includes('магіч')) return 'magic';
		if (s === 'chaos' || s.includes('хаос')) return 'chaos';
		if (s === 'hero' || s.includes('герой')) return 'hero';
		return 'normal';
	}

	export function getArmorTypeLabel(raw: string, locale: Locale = getLocale()): string {
		const norm = normalizeArmorKey(raw || 'none');
		const map = locale === 'en' ? ARMOR_NAMES_EN : ARMOR_NAMES_UK;
		return map[norm] || t(`combat.armor.${norm}`, locale);
	}

	export function getAttackTypeLabel(raw: string, locale: Locale = getLocale()): string {
		const norm = normalizeAttackKey(raw || 'normal');
		const map = locale === 'en' ? ATTACK_NAMES_EN : ATTACK_NAMES_UK;
		return map[norm] || t(`combat.attack.${norm}`, locale);
	}

	export function getArmorHint(raw: string, locale: Locale = getLocale()): string {
		const norm = normalizeArmorKey(raw || 'none');
		return (locale === 'en' ? ARMOR_HINTS_EN : ARMOR_HINTS_UK)[norm] ?? '';
	}

	export function getAttackHint(raw: string, locale: Locale = getLocale()): string {
		const norm = normalizeAttackKey(raw || 'normal');
		return (locale === 'en' ? ATTACK_HINTS_EN : ATTACK_HINTS_UK)[norm] ?? '';
	}

	export interface MatchupEntry {
		key: string;
		label: string;
		hint: string;
		pct: number;
	}

	export function getCombatMatchupSummary(
		kind: 'attack' | 'armor',
		rawKey: string,
		locale: Locale = getLocale()
	): { good: MatchupEntry[]; bad: MatchupEntry[] } {
		const good: MatchupEntry[] = [];
		const bad: MatchupEntry[] = [];
		if (kind === 'attack') {
			const atk = normalizeAttackKey(rawKey);
			for (const armKey of ['none', 'small', 'medium', 'large', 'fort', 'hero'] as ArmorType[]) {
				const pct = Math.round((DAMAGE_MULTIPLIERS[atk]?.[armKey] ?? 1) * 100);
				const entry = {
					key: armKey,
					label: getArmorTypeLabel(armKey, locale),
					hint: getArmorHint(armKey, locale),
					pct
				};
				if (pct > 100) good.push(entry);
				else if (pct < 100) bad.push(entry);
			}
			good.sort((a, b) => b.pct - a.pct);
			bad.sort((a, b) => a.pct - b.pct);
		} else {
			const arm = normalizeArmorKey(rawKey);
			for (const atkKey of [
				'normal',
				'pierce',
				'siege',
				'magic',
				'chaos',
				'hero'
			] as AttackType[]) {
				const pct = Math.round((DAMAGE_MULTIPLIERS[atkKey]?.[arm] ?? 1) * 100);
				const entry = {
					key: atkKey,
					label: getAttackTypeLabel(atkKey, locale),
					hint: getAttackHint(atkKey, locale),
					pct
				};
				if (pct < 100) good.push(entry);
				else if (pct > 100) bad.push(entry);
			}
			good.sort((a, b) => a.pct - b.pct);
			bad.sort((a, b) => b.pct - a.pct);
		}
		return { good, bad };
	}
</script>

<script lang="ts">
	let {
		matrix
	}: {
		matrix: {
			kind: 'attack' | 'armor';
			key: string;
			label: string;
		};
	} = $props();

	const locale = $derived(getLocale());
	const summary = $derived(getCombatMatchupSummary(matrix.kind, matrix.key, locale));
</script>

<div
	class="lg-hud-tooltip absolute bottom-full left-1/4 mb-2 w-80 border-2 border-[#8c7456]/80 rounded-xl p-3 text-xs z-50 pointer-events-none"
>
	{#if matrix.kind === 'attack'}
		<div class="border-b border-[#3b3226] pb-1.5 mb-2 flex items-center justify-between">
			<span class="font-bold text-[#fef08a] text-xs">
				{t('combat.attackTitle', { label: getAttackTypeLabel(matrix.key) })}
			</span>
			<span class="text-[10px] text-slate-400 font-mono">{t('combat.efficiency')}</span>
		</div>
		<div class="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
			{#each ['none', 'small', 'medium', 'large', 'fort', 'hero'] as armKey}
				{@const mult = DAMAGE_MULTIPLIERS[matrix.key as AttackType]?.[armKey as ArmorType] ?? 1.0}
				{@const pct = Math.round(mult * 100)}
				<div
					class="flex justify-between items-center gap-1 bg-[#0d1017] px-1.5 py-0.5 rounded border border-[#2d3748]"
				>
					<span class="text-slate-300 truncate">
						{getArmorTypeLabel(armKey)}
						<span class="text-slate-500 text-[9px]">({getArmorHint(armKey, locale)})</span>
					</span>
					<span
						class="font-mono font-bold shrink-0 {pct > 100
							? 'text-emerald-400'
							: pct === 100
								? 'text-slate-200'
								: 'text-rose-400'}"
					>
						{pct}%
					</span>
				</div>
			{/each}
		</div>
		<div class="mt-2 pt-1.5 border-t border-[#3b3226] space-y-0.5 text-[10px]">
			{#if summary.good.length > 0}
				<div class="text-emerald-300">
					<span class="font-bold">{locale === 'en' ? 'Strong vs:' : 'Сильна проти:'}</span>
					{summary.good.map((e) => `${e.label} (${e.pct}%)`).join(', ')}
				</div>
			{:else if normalizeAttackKey(matrix.key) === 'chaos'}
				<div class="text-amber-300">
					{locale === 'en'
						? 'Full 100% damage against every armor type.'
						: 'Повна шкода 100% проти будь-якої броні.'}
				</div>
			{/if}
			{#if summary.bad.length > 0}
				<div class="text-rose-300">
					<span class="font-bold">{locale === 'en' ? 'Weak vs:' : 'Слабка проти:'}</span>
					{summary.bad.map((e) => `${e.label} (${e.pct}%)`).join(', ')}
				</div>
			{/if}
		</div>
	{:else}
		<div class="border-b border-[#3b3226] pb-1.5 mb-2 flex items-center justify-between">
			<span class="font-bold text-[#fef08a] text-xs">
				{t('combat.armorTitle', { label: getArmorTypeLabel(matrix.key) })}
			</span>
			<span class="text-[10px] text-slate-400 font-mono">{t('combat.damageTaken')}</span>
		</div>
		<div class="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
			{#each ['normal', 'pierce', 'siege', 'magic', 'chaos', 'hero'] as atkKey}
				{@const mult = DAMAGE_MULTIPLIERS[atkKey as AttackType]?.[matrix.key as ArmorType] ?? 1.0}
				{@const pct = Math.round(mult * 100)}
				<div
					class="flex justify-between items-center gap-1 bg-[#0d1017] px-1.5 py-0.5 rounded border border-[#2d3748]"
				>
					<span class="text-slate-300 truncate">
						{getAttackTypeLabel(atkKey)}
						<span class="text-slate-500 text-[9px]">({getAttackHint(atkKey, locale)})</span>
					</span>
					<span
						class="font-mono font-bold shrink-0 {pct > 100
							? 'text-rose-400'
							: pct === 100
								? 'text-slate-200'
								: 'text-emerald-400'}"
					>
						{pct}%
					</span>
				</div>
			{/each}
		</div>
		<div class="mt-2 pt-1.5 border-t border-[#3b3226] space-y-0.5 text-[10px]">
			{#if summary.good.length > 0}
				<div class="text-emerald-300">
					<span class="font-bold">{locale === 'en' ? 'Resistant to:' : 'Стійка проти:'}</span>
					{summary.good.map((e) => `${e.label} (${e.pct}%)`).join(', ')}
				</div>
			{/if}
			{#if summary.bad.length > 0}
				<div class="text-rose-300">
					<span class="font-bold">{locale === 'en' ? 'Vulnerable to:' : 'Вразлива до:'}</span>
					{summary.bad.map((e) => `${e.label} (${e.pct}%)`).join(', ')}
				</div>
			{/if}
		</div>
	{/if}
</div>
