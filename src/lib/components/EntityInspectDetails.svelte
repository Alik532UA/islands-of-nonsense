<script lang="ts">
	import { getContext } from 'svelte';
	import type { Simulation } from '../engine/simulation';
	import { BATTLE_COMMAND_ROUTER_KEY, type BattleCommandRouter } from '$lib/net/onlineMatchSetup';
	import type {
		ActiveBuff,
		Building,
		Unit,
		Castle,
		PlayerState,
		WorkerState,
		UnitDefinition
	} from '../engine/types';
	import { formatRaceName, formatFactionName } from '../engine/gameData';
	import { computeSpawnProgressRatio } from '../engine/buildingSystem';
	import { getSpecialBuildingDescription } from '../engine/specialBuildings';
	import {
		findCommander,
		getCommanderEffectivePct,
		getCommanderDescription,
		getCommanderName,
		getCommanderNickname
	} from '../engine/commanders';
	import { WORKER_MOVE_SPEED } from '../engine/constants';
	import UiIcon, { type UiIconName } from '$lib/components/ui/UiIcon.svelte';
	import CombatMatrixTooltip, {
		getArmorTypeLabel,
		getAttackTypeLabel,
		normalizeArmorKey,
		normalizeAttackKey
	} from './CombatMatrixTooltip.svelte';
	import { t } from '$lib/i18n';
	import { localizeEntityName, localizeRaceName } from '$lib/i18n/entityNames';
	import { settings } from '$lib/services/settings.svelte';

	let {
		sim: _sim,
		uiTick = 0,
		activeEntityType,
		selectedCastle = null,
		placedBuilding = null,
		placedUnit = null,
		selectedUnit = null,
		worker: _worker = null,
		player,
		groupUnits = [],
		groupBreakdown = [],
		onClearSelection,
		onCloseBuilding,
		onCloseUnit
	}: {
		sim: Simulation;
		uiTick?: number;
		activeEntityType: 'castle' | 'group' | 'building' | 'unit' | 'worker' | 'none';
		selectedCastle?: Castle | null;
		placedBuilding?: Building | null;
		placedUnit?: UnitDefinition | null;
		selectedUnit?: Unit | null;
		worker?: WorkerState | null;
		player: PlayerState;
		groupUnits?: Unit[];
		groupBreakdown?: { name: string; count: number }[];
		onClearSelection?: () => void;
		onCloseBuilding?: () => void;
		onCloseUnit?: () => void;
	} = $props();

	let hoveredMatrix = $state<{
		kind: 'attack' | 'armor';
		key: string;
		label: string;
	} | null>(null);
	let viewerTeam = $derived(player.team);
	const routeBattleCommand = getContext<BattleCommandRouter | undefined>(BATTLE_COMMAND_ROUTER_KEY);
	const isBridgeBroken = $derived(uiTick >= 0 ? Boolean(_sim.brokenBridge) : false);

	interface BuffDisplayMeta {
		icon: UiIconName;
		isBuff: boolean;
		nameUk: string;
		nameEn: string;
		descUk: string;
		descEn: string;
	}

	const BUFF_META: Record<ActiveBuff['type'], BuffDisplayMeta> = {
		dmg: {
			icon: 'swords',
			isBuff: true,
			nameUk: 'Підсилення атаки',
			nameEn: 'Damage Boost',
			descUk: 'Збільшує завдавану шкоду',
			descEn: 'Increases attack damage'
		},
		as: {
			icon: 'zap',
			isBuff: true,
			nameUk: 'Прискорення атаки',
			nameEn: 'Attack Haste',
			descUk: 'Пришвидшує перезарядку атаки (+25%)',
			descEn: 'Increases attack speed (+25%)'
		},
		ms: {
			icon: 'footprints',
			isBuff: true,
			nameUk: 'Прискорення руху',
			nameEn: 'Speed Boost',
			descUk: 'Збільшує швидкість пересування',
			descEn: 'Increases movement speed'
		},
		shield: {
			icon: 'shield',
			isBuff: true,
			nameUk: 'Магічний щит',
			nameEn: 'Magic Shield',
			descUk: 'Додає +5 до броні',
			descEn: 'Grants +5 bonus armor'
		},
		evade: {
			icon: 'sparkles',
			isBuff: true,
			nameUk: 'Ухилення',
			nameEn: 'Evasion',
			descUk: 'Шанс ухилитися від ворожої атаки',
			descEn: 'Chance to evade incoming attacks'
		},
		bloodlust: {
			icon: 'flame',
			isBuff: true,
			nameUk: 'Жага крові',
			nameEn: 'Bloodlust',
			descUk: '+30% швидкість атаки та +25% швидкість руху',
			descEn: '+30% attack speed and +25% movement speed'
		},
		inner_fire: {
			icon: 'flame',
			isBuff: true,
			nameUk: 'Внутрішній вогонь',
			nameEn: 'Inner Fire',
			descUk: '+25% до шкоди та +5 до броні',
			descEn: '+25% attack damage and +5 armor'
		},
		armor_buff: {
			icon: 'shield',
			isBuff: true,
			nameUk: 'Благословення броні',
			nameEn: 'Armor Aura',
			descUk: 'Додає +3 до броні',
			descEn: 'Grants +3 bonus armor'
		},
		mana_shield: {
			icon: 'shield',
			isBuff: true,
			nameUk: 'Щит мани',
			nameEn: 'Mana Shield',
			descUk: 'Поглинає частину вхідної шкоди',
			descEn: 'Absorbs a portion of incoming damage'
		},
		slow: {
			icon: 'footprints',
			isBuff: false,
			nameUk: 'Уповільнення',
			nameEn: 'Slow',
			descUk: '-40% швидкість руху, -23% швидкість атаки',
			descEn: '-40% move speed, -23% attack speed'
		},
		frost: {
			icon: 'sparkles',
			isBuff: false,
			nameUk: 'Обмороження',
			nameEn: 'Frost',
			descUk: '-35% швидкість руху та сповільнена атака',
			descEn: '-35% move speed and slower attacks'
		},
		weakness: {
			icon: 'alertTriangle',
			isBuff: false,
			nameUk: 'Слабкість',
			nameEn: 'Weakness',
			descUk: '-25% швидкість руху та -29% швидкість атаки',
			descEn: '-25% move speed and -29% attack speed'
		},
		poison: {
			icon: 'skull',
			isBuff: false,
			nameUk: 'Отрута',
			nameEn: 'Poison',
			descUk: 'Завдає періодичної шкоди від отрути',
			descEn: 'Deals periodic poison damage over time'
		},
		infect: {
			icon: 'skull',
			isBuff: false,
			nameUk: 'Зараження',
			nameEn: 'Infected',
			descUk: 'Періодична шкода та ризик поширення',
			descEn: 'Deals periodic damage over time'
		},
		curse: {
			icon: 'skull',
			isBuff: false,
			nameUk: 'Прокляття',
			nameEn: 'Curse',
			descUk: 'Зменшує ефективність бою',
			descEn: 'Reduces combat effectiveness'
		},
		ensnare: {
			icon: 'ban',
			isBuff: false,
			nameUk: 'Сітка',
			nameEn: 'Ensnare',
			descUk: 'Знерухомлює ціль на місці',
			descEn: 'Immobilizes the target in place'
		},
		stun: {
			icon: 'zap',
			isBuff: false,
			nameUk: 'Оглушення',
			nameEn: 'Stunned',
			descUk: 'Не може рухатися та атакувати',
			descEn: 'Cannot move or attack'
		},
		polymorph: {
			icon: 'sparkles',
			isBuff: false,
			nameUk: 'Поліморф',
			nameEn: 'Polymorph',
			descUk: 'Перетворено на вівцю (-45% швидкості, без атаки)',
			descEn: 'Transformed into a critter (-45% speed, disarmed)'
		},
		cyclone: {
			icon: 'sparkles',
			isBuff: false,
			nameUk: 'Циклон',
			nameEn: 'Cyclone',
			descUk: 'Піднято у повітря, не може діяти',
			descEn: 'Lifted into the air, unable to act'
		},
		banish: {
			icon: 'sparkles',
			isBuff: false,
			nameUk: 'Вигнання',
			nameEn: 'Banish',
			descUk: '-30% швидкості руху, вразливість до магії',
			descEn: '-30% move speed, vulnerable to magic'
		},
		heal_block: {
			icon: 'heart',
			isBuff: false,
			nameUk: 'Анти-лікування',
			nameEn: 'Heal Block',
			descUk: 'Блокує відновлення здоров’я',
			descEn: 'Prevents health regeneration and healing'
		}
	};

	const unitEffects = $derived.by(() => {
		void uiTick;
		if (!selectedUnit) return [];
		const list: { key: string; meta: BuffDisplayMeta; timer: number }[] = [];
		const seen = new Set<string>();
		for (const b of selectedUnit.buffs ?? []) {
			if (b.timer <= 0 && b.type !== 'mana_shield') continue;
			const meta = BUFF_META[b.type];
			if (!meta) continue;
			const existing = list.find((item) => item.key === b.type);
			if (existing) {
				existing.timer = Math.max(existing.timer, b.timer);
			} else {
				seen.add(b.type);
				list.push({ key: b.type, meta, timer: b.timer });
			}
		}
		if (selectedUnit.isStunned && !seen.has('stun')) {
			list.push({ key: 'stun', meta: BUFF_META.stun, timer: 0 });
		}
		if (selectedUnit.isEnsnared && !seen.has('ensnare')) {
			list.push({ key: 'ensnare', meta: BUFF_META.ensnare, timer: 0 });
		}
		if (selectedUnit.isPolymorphed && !seen.has('polymorph')) {
			list.push({ key: 'polymorph', meta: BUFF_META.polymorph, timer: 0 });
		}
		if (selectedUnit.isCycloned && !seen.has('cyclone')) {
			list.push({ key: 'cyclone', meta: BUFF_META.cyclone, timer: 0 });
		}
		if (selectedUnit.isBanished && !seen.has('banish')) {
			list.push({ key: 'banish', meta: BUFF_META.banish, timer: 0 });
		}
		if (selectedUnit.hasManaShield && !seen.has('mana_shield')) {
			list.push({ key: 'mana_shield', meta: BUFF_META.mana_shield, timer: 0 });
		}
		return list;
	});

	const unitModifiers = $derived.by(() => {
		void uiTick;
		if (!selectedUnit) {
			return { armorDelta: 0, dmgDelta: 0, cdDelta: 0, speedDelta: 0 };
		}
		const buffs = selectedUnit.buffs ?? [];
		const has = (type: ActiveBuff['type']) => buffs.some((b) => b.type === type && b.timer > 0);

		const armorDelta =
			(has('shield') ? 5 : 0) + (has('inner_fire') ? 5 : 0) + (has('armor_buff') ? 3 : 0);

		const dmgBuff = buffs.find((b) => b.type === 'dmg' && b.timer > 0);
		let dmgMult = 1;
		if (dmgBuff) {
			dmgMult *=
				dmgBuff.value !== undefined && dmgBuff.value !== 0
					? Math.max(0.1, 1 + dmgBuff.value)
					: 1.25;
		}
		if (has('inner_fire')) dmgMult *= 1.25;
		const avgBaseDmg = (selectedUnit.damageMin + selectedUnit.damageMax) / 2;
		const dmgDelta = Math.round(avgBaseDmg * (dmgMult - 1));

		let cdMult = 1;
		if (has('as')) cdMult *= 0.75;
		if (has('bloodlust')) cdMult *= 0.7;
		if (has('frost')) cdMult *= 1.35;
		if (has('slow')) cdMult *= 1.3;
		if (has('weakness')) cdMult *= 1.4;
		const cdDelta = Number((selectedUnit.attackCooldown * (cdMult - 1)).toFixed(1));

		let speedMult = 1;
		if (has('slow')) speedMult *= 0.6;
		if (has('frost')) speedMult *= 0.65;
		if (has('bloodlust')) speedMult *= 1.25;
		const msBuff = buffs.find((b) => b.type === 'ms' && b.timer > 0);
		if (msBuff) speedMult *= Math.max(0.2, 1 + (msBuff.value || 0.15));
		if (has('weakness')) speedMult *= 0.75;
		if (selectedUnit.isPolymorphed || has('polymorph')) speedMult *= 0.55;
		if (selectedUnit.isBanished || has('banish')) speedMult *= 0.7;
		if (
			selectedUnit.isStunned ||
			selectedUnit.isEnsnared ||
			selectedUnit.isCycloned ||
			has('stun') ||
			has('ensnare') ||
			has('cyclone')
		) {
			speedMult = 0;
		}
		const speedDelta = Math.round(selectedUnit.speed * (speedMult - 1));

		return { armorDelta, dmgDelta, cdDelta, speedDelta };
	});

	function dispatchWorkerBridgeRepair() {
		if (!routeBattleCommand?.('BRIDGE_REPAIR', { team: player.team, playerSlot: player.slot })) {
			_sim.orderBridgeRepair(player.team, player);
		}
	}

	function dispatchCastleRepair(team: 'west' | 'east', targetId: string) {
		if (!routeBattleCommand?.('REPAIR', { team, playerSlot: player.slot, targetId })) {
			_sim.repairBuilding(team, targetId, player);
		}
	}
</script>

{#if activeEntityType === 'worker'}
	{@const activeCommander = findCommander(player.commander)}
	<!-- Minimalist Clean Worker Stats: Faction -> Name -> Speed -> Active Commander -->
	<div class="flex flex-col justify-center h-full gap-1 py-0.5">
		<span class="text-xs font-bold text-amber-300 tracking-wider uppercase leading-tight">
			{localizeRaceName(formatFactionName(player.race), settings.locale)}
		</span>
		<span class="text-base font-bold text-[#fef08a] leading-tight">
			{player.isBot ? t('inspect.botBuilder', { slot: player.slot ?? '' }) : t('inspect.builder')}
		</span>
		<div class="flex items-center gap-1.5 pt-0.5 text-xs">
			<UiIcon name="footprints" class="w-4 h-4 text-amber-400 shrink-0" />
			<span class="text-[#9ca3af]">{t('inspect.speed')}</span>
			<span class="font-mono text-slate-100 font-bold text-sm">
				{Math.round(player.worker?.speed ?? WORKER_MOVE_SPEED)}
			</span>
		</div>
		{#if activeCommander}
			{@const effectivePct = getCommanderEffectivePct(
				activeCommander.id,
				Boolean(player.isRandomCommander)
			)}
			<div
				class="relative group/tip flex items-center gap-1 text-[11px] leading-tight min-w-0 cursor-default"
				data-testid="worker-commander-info"
			>
				<UiIcon name="crown" class="w-3.5 h-3.5 text-indigo-400 shrink-0" />
				<span class="text-[#9ca3af] shrink-0">{t('inspect.commanderShort')}</span>
				<span class="font-bold text-indigo-200 truncate">
					{getCommanderName(activeCommander, settings.locale)}{player.isRandomCommander
						? ' ×2'
						: ''}
				</span>
				<span class="text-[10px] font-mono text-purple-300 shrink-0">
					({activeCommander.id === 2 ? `-${effectivePct}%` : `+${effectivePct}%`})
				</span>
				<div
					class="lg-hud-tooltip pointer-events-none absolute bottom-full mb-2 left-0 z-50 w-56 rounded-md border border-indigo-500/50 px-2.5 py-1.5 text-[11px] text-indigo-100 opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150"
				>
					<div class="font-bold text-amber-300">
						{getCommanderName(activeCommander, settings.locale)} ({getCommanderNickname(
							activeCommander,
							settings.locale
						)})
					</div>
					<div class="text-slate-300 text-[10px] mt-0.5 leading-snug">
						{getCommanderDescription(
							activeCommander,
							Boolean(player.isRandomCommander),
							settings.locale
						)}
					</div>
				</div>
			</div>
		{/if}
		{#if isBridgeBroken}
			{@const canBridgeRepair = (player.lumber ?? 0) >= 50}
			<div class="relative group/tip pt-1">
				<button
					type="button"
					onclick={dispatchWorkerBridgeRepair}
					disabled={!canBridgeRepair}
					data-testid="hud-worker-repair-bridge-btn"
					aria-label={t('inspect.bridgeAria')}
					class="w-full py-1 px-2 rounded-md border text-[10px] font-bold flex items-center justify-between gap-1.5 transition cursor-pointer {canBridgeRepair
						? 'bg-amber-950/80 hover:bg-amber-900 border-amber-500/70 text-amber-200 shadow'
						: 'bg-slate-900/60 border-slate-700 text-slate-500 opacity-60 cursor-not-allowed'}"
				>
					<span class="flex items-center gap-1">
						<UiIcon name="wrench" class="w-3 h-3 text-amber-400 shrink-0" />
						<span>{t('inspect.bridgeBtn')}</span>
					</span>
					<span class="flex items-center gap-0.5 font-mono text-amber-300">
						<span>50</span>
						<UiIcon name="treePine" class="w-3 h-3 text-emerald-400 shrink-0" />
					</span>
				</button>
				<div
					class="lg-hud-tooltip pointer-events-none absolute bottom-full mb-2 left-0 z-50 whitespace-nowrap rounded-md border border-[#544738]/80 px-2.5 py-1 text-[11px] text-amber-100 opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150"
				>
					{t('inspect.bridgeTooltip')}
				</div>
			</div>
		{/if}
	</div>
{:else}
	<!-- Header: Entity Name -->
	<div class="flex items-center justify-between gap-2 border-b border-[#3b3226] pb-1">
		<div class="flex items-center gap-1.5 min-w-0">
			<span class="text-sm font-bold text-[#fef08a] truncate">
				{#if activeEntityType === 'none'}
					{t('inspect.noSelection')}
				{:else if activeEntityType === 'castle' && selectedCastle}
					{selectedCastle.team === 'west' ? t('inspect.westCitadel') : t('inspect.eastFortress')}
				{:else if activeEntityType === 'group'}
					{t('inspect.troopSquad', { count: groupUnits.length })}
				{:else if activeEntityType === 'building' && placedBuilding}
					{localizeEntityName(placedBuilding.name, settings.locale)}
				{:else if activeEntityType === 'unit' && selectedUnit}
					{localizeEntityName(selectedUnit.name, settings.locale)}
				{:else}
					{t('inspect.selection')}
				{/if}
			</span>
		</div>

		{#if activeEntityType === 'none'}
			<div
				class="flex items-center gap-1.5 bg-[#0c1017] px-2.5 py-0.5 rounded border border-[#78654c]/60 shrink-0 whitespace-nowrap"
			>
				<span class="text-[11px] text-[#9ca3af]">{t('inspect.raceLabel')}</span>
				<span class="text-xs font-bold text-amber-300">
					{localizeRaceName(formatRaceName(player.race), settings.locale)}
				</span>
			</div>
		{:else if activeEntityType === 'building' && placedBuilding}
			<div
				class="flex items-center gap-1 bg-[#0c1017] px-2 py-0.5 rounded border shrink-0 whitespace-nowrap {placedBuilding.team ===
				viewerTeam
					? 'border-blue-500/60 text-blue-300'
					: 'border-rose-500/60 text-rose-300'}"
			>
				<span class="text-[11px] font-bold">
					{placedBuilding.team === viewerTeam ? t('inspect.alliedBld') : t('inspect.enemyBld')}
				</span>
			</div>
		{:else if activeEntityType === 'castle' && selectedCastle}
			<div
				class="flex items-center gap-1 bg-[#0c1017] px-2 py-0.5 rounded border shrink-0 whitespace-nowrap {selectedCastle.team ===
				viewerTeam
					? 'border-amber-500/50 text-amber-300'
					: 'border-rose-500/60 text-rose-300'}"
			>
				<span class="text-[11px] font-bold">
					{selectedCastle.team === viewerTeam ? t('inspect.yourCastle') : t('inspect.enemyCastle')}
				</span>
			</div>
		{:else if activeEntityType === 'unit' && selectedUnit}
			<div
				class="flex items-center gap-1 bg-[#0c1017] px-2 py-0.5 rounded border shrink-0 whitespace-nowrap {selectedUnit.team ===
				viewerTeam
					? 'border-blue-500/60 text-blue-300'
					: selectedUnit.team === 'neutral'
						? 'border-purple-500/60 text-purple-300'
						: 'border-rose-500/60 text-rose-300'}"
			>
				<span class="text-[11px] font-bold">
					{selectedUnit.team === viewerTeam
						? t('inspect.ally')
						: selectedUnit.team === 'neutral'
							? t('inspect.neutral')
							: t('inspect.enemy')}
				</span>
			</div>
		{/if}
	</div>

	{#if activeEntityType === 'none'}
		<div class="flex items-center justify-center text-xs text-slate-400 py-4 gap-2">
			<UiIcon name="shield" class="w-4 h-4 text-amber-500/60" />
			<span>{t('inspect.emptyHint')}</span>
		</div>
	{:else if activeEntityType === 'group'}
		<!-- Group composition chips -->
		<div class="flex flex-wrap gap-1.5 py-1 text-xs max-h-[75px] overflow-y-auto overflow-x-hidden">
			{#each groupBreakdown as item}
				<div
					class="flex items-center gap-1 bg-[#0c1017] border border-[#544738] px-2 py-0.5 rounded text-[10px]"
				>
					<span class="font-bold text-amber-300 font-mono">{item.count}×</span>
					<span class="text-slate-200">{localizeEntityName(item.name, settings.locale)}</span>
				</div>
			{/each}
		</div>
	{:else if activeEntityType === 'unit' && selectedUnit}
		<!-- Unified 6-Attribute Grid for Autonomous Combat Unit (Single-line rows + active modifiers) -->
		<div class="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] py-0.5">
			<!-- 1. Defense Row (Захист) with Damage Matrix Hover -->
			<div
				role="button"
				tabindex="0"
				class="flex items-center gap-1 text-slate-300 cursor-default whitespace-nowrap"
				onmouseenter={() => {
					const norm = normalizeArmorKey(selectedUnit.armorType || 'none');
					hoveredMatrix = {
						kind: 'armor',
						key: norm,
						label: getArmorTypeLabel(norm)
					};
				}}
				onmouseleave={() => (hoveredMatrix = null)}
			>
				<UiIcon name="shield" class="w-3.5 h-3.5 text-blue-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.defense')}</span>
				<span class="font-bold text-emerald-300">
					{getArmorTypeLabel(selectedUnit.armorType || 'none', settings.locale)} ({selectedUnit.armor})
				</span>
				{#if unitModifiers.armorDelta !== 0}
					<span
						data-testid="hud-stat-mod-armor"
						class="font-mono font-bold {unitModifiers.armorDelta > 0
							? 'text-emerald-400'
							: 'text-rose-400'}"
					>
						{unitModifiers.armorDelta > 0
							? `+${unitModifiers.armorDelta}`
							: unitModifiers.armorDelta}
					</span>
				{/if}
			</div>

			<!-- 2. Attack Row (Атака) with Damage Matrix Hover -->
			<div
				role="button"
				tabindex="0"
				class="flex items-center gap-1 text-slate-300 cursor-default whitespace-nowrap"
				onmouseenter={() => {
					if (selectedUnit.attackType) {
						const norm = normalizeAttackKey(selectedUnit.attackType);
						hoveredMatrix = {
							kind: 'attack',
							key: norm,
							label: getAttackTypeLabel(norm)
						};
					}
				}}
				onmouseleave={() => (hoveredMatrix = null)}
			>
				<UiIcon name="swords" class="w-3.5 h-3.5 text-rose-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.attack')}</span>
				<span class="font-bold text-amber-200">
					{selectedUnit.damageMin}-{selectedUnit.damageMax} ({getAttackTypeLabel(
						selectedUnit.attackType || 'normal',
						settings.locale
					)})
				</span>
				{#if unitModifiers.dmgDelta !== 0}
					<span
						data-testid="hud-stat-mod-attack"
						class="font-mono font-bold {unitModifiers.dmgDelta > 0
							? 'text-emerald-400'
							: 'text-rose-400'}"
					>
						{unitModifiers.dmgDelta > 0 ? `+${unitModifiers.dmgDelta}` : unitModifiers.dmgDelta}
					</span>
				{/if}
			</div>

			<!-- 3. Attack Range Row (Дистанція атаки) -->
			<div class="flex items-center gap-1 text-slate-300 whitespace-nowrap">
				<UiIcon name="crosshair" class="w-3.5 h-3.5 text-cyan-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.range')}</span>
				<span class="font-mono text-amber-300 font-bold">
					{selectedUnit.range} px
				</span>
			</div>

			<!-- 4. Attack Speed / Cooldown Row (Швидкість атаки) -->
			<div class="flex items-center gap-1 text-slate-300 whitespace-nowrap">
				<UiIcon name="zap" class="w-3.5 h-3.5 text-amber-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.attackSpeed')}</span>
				<span class="font-mono text-slate-200">
					{selectedUnit.attackCooldown.toFixed(1)}{t('inspect.secSuffix')}
				</span>
				{#if unitModifiers.cdDelta !== 0}
					<span
						data-testid="hud-stat-mod-cd"
						class="font-mono font-bold {unitModifiers.cdDelta < 0
							? 'text-emerald-400'
							: 'text-rose-400'}"
					>
						{unitModifiers.cdDelta > 0
							? `+${unitModifiers.cdDelta.toFixed(1)}`
							: unitModifiers.cdDelta.toFixed(1)}{t('inspect.secSuffix')}
					</span>
				{/if}
			</div>

			<!-- 5. Movement Speed Row (Швидкість пересування) -->
			<div class="flex items-center gap-1 text-slate-300 whitespace-nowrap">
				<UiIcon name="footprints" class="w-3.5 h-3.5 text-amber-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.speed')}</span>
				<span class="font-mono text-slate-200">
					{selectedUnit.speed}
				</span>
				{#if unitModifiers.speedDelta !== 0}
					<span
						data-testid="hud-stat-mod-speed"
						class="font-mono font-bold {unitModifiers.speedDelta > 0
							? 'text-emerald-400'
							: 'text-rose-400'}"
					>
						{unitModifiers.speedDelta > 0
							? `+${unitModifiers.speedDelta}`
							: unitModifiers.speedDelta}
					</span>
				{/if}
			</div>

			<!-- 6. Movement Type Row (Тип пересування) -->
			<div class="flex items-center gap-1 text-slate-300 whitespace-nowrap">
				<UiIcon name="feather" class="w-3.5 h-3.5 text-purple-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.moveType')}</span>
				<span class="font-bold {selectedUnit.flying ? 'text-cyan-300' : 'text-emerald-300'}">
					{selectedUnit.flying ? t('inspect.airUnit') : t('inspect.groundUnit')}
				</span>
			</div>
		</div>

		{#if unitEffects.length > 0}
			<div
				data-testid="hud-unit-effects"
				class="flex items-center gap-1 pt-0.5 border-t border-[#544738]/40"
			>
				{#each unitEffects as eff (eff.key)}
					<div class="relative group/eff">
						<div
							data-testid="hud-unit-effect-{eff.key}"
							class="w-5 h-5 rounded border flex items-center justify-center cursor-help {eff.meta
								.isBuff
								? 'bg-emerald-950/80 border-emerald-500/70 text-emerald-300'
								: 'bg-rose-950/80 border-rose-500/70 text-rose-300'}"
						>
							<UiIcon name={eff.meta.icon} class="w-3 h-3" />
						</div>
						<div
							class="lg-hud-tooltip pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-50 whitespace-nowrap rounded-md border border-[#544738]/90 px-2.5 py-1.5 text-[10.5px] opacity-0 group-hover/eff:opacity-100 transition-opacity duration-150 shadow-xl"
						>
							<div
								class="flex items-center justify-between gap-2 font-bold {eff.meta.isBuff
									? 'text-emerald-300'
									: 'text-rose-300'}"
							>
								<span>{settings.locale === 'en' ? eff.meta.nameEn : eff.meta.nameUk}</span>
								{#if eff.timer > 0}
									<span class="font-mono text-amber-300">
										{eff.timer.toFixed(1)}{t('inspect.secSuffix')}
									</span>
								{/if}
							</div>
							<div class="text-slate-300 text-[10px] mt-0.5">
								{settings.locale === 'en' ? eff.meta.descEn : eff.meta.descUk}
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	{:else if activeEntityType === 'castle' && selectedCastle}
		<!-- Castle Defense Row (Cannon stats & controls live in the Cannon CommandCard) -->
		<div class="flex items-center justify-between gap-3 py-1 text-xs">
			<div
				role="button"
				tabindex="0"
				class="flex items-center gap-1.5 text-slate-300 cursor-default whitespace-nowrap"
				onmouseenter={() => {
					const norm = normalizeArmorKey('fort');
					hoveredMatrix = { kind: 'armor', key: norm, label: getArmorTypeLabel(norm) };
				}}
				onmouseleave={() => (hoveredMatrix = null)}
			>
				<UiIcon name="shield" class="w-3.5 h-3.5 text-blue-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.defense')}</span>
				<span class="font-bold text-emerald-300">{t('inspect.fort15')}</span>
			</div>
		</div>
	{:else}
		<!-- Generic 2x2 attributes for Building -->
		<div class="grid grid-cols-2 gap-x-4 gap-y-1 text-xs py-1">
			<!-- Defense Row -->
			<div
				role="button"
				tabindex="0"
				class="flex items-center gap-1.5 text-slate-300 cursor-default whitespace-nowrap"
				onmouseenter={() => {
					const rawArmor = activeEntityType === 'building' ? 'fort' : 'none';
					const norm = normalizeArmorKey(rawArmor);
					hoveredMatrix = { kind: 'armor', key: norm, label: getArmorTypeLabel(norm) };
				}}
				onmouseleave={() => (hoveredMatrix = null)}
			>
				<UiIcon name="shield" class="w-3.5 h-3.5 text-blue-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.defense')}</span>
				<span class="font-bold text-emerald-300">
					{#if activeEntityType === 'building'}
						{t('inspect.fort5')}
					{/if}
				</span>
			</div>

			<!-- Attack Row -->
			<div
				role="button"
				tabindex="0"
				class="flex items-center gap-1.5 text-slate-300 cursor-default whitespace-nowrap"
				onmouseenter={() => {
					const rawAttack =
						activeEntityType === 'building' && placedBuilding?.specialType === 'tower'
							? 'pierce'
							: '';
					if (rawAttack) {
						const norm = normalizeAttackKey(rawAttack);
						hoveredMatrix = {
							kind: 'attack',
							key: norm,
							label: getAttackTypeLabel(norm)
						};
					}
				}}
				onmouseleave={() => (hoveredMatrix = null)}
			>
				<UiIcon name="swords" class="w-3.5 h-3.5 text-rose-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.attack')}</span>
				<span class="font-bold text-amber-200 whitespace-nowrap">
					{#if activeEntityType === 'building'}
						{#if placedBuilding?.specialType === 'tower'}
							{t('inspect.pierceDmg', {
								min: placedBuilding.damageMin ?? 0,
								max: placedBuilding.damageMax ?? 0
							})}
						{:else}
							{t('inspect.none')}
						{/if}
					{/if}
				</span>
			</div>

			<!-- Movement / Range Row -->
			<div class="flex items-center gap-1.5 text-slate-300 whitespace-nowrap">
				<UiIcon name="footprints" class="w-3.5 h-3.5 text-amber-400 shrink-0" />
				<span class="text-[#9ca3af]">{t('inspect.moveLabel')}</span>
				<span class="font-mono text-slate-200">{t('inspect.immobile')}</span>
			</div>

			<!-- Secondary Ability / Spawn Status -->
			<div class="flex items-center gap-1.5 text-slate-300 min-w-0">
				<UiIcon name="layers" class="w-3.5 h-3.5 text-purple-400 shrink-0" />
				<span class="text-[#9ca3af] shrink-0">{t('inspect.statusLabel')}</span>
				<span class="text-[11px] text-purple-200 truncate">
					{#if activeEntityType === 'building'}
						{#if placedBuilding?.isUnderConstruction}
							{t('inspect.constructing')}
						{:else}
							{placedUnit
								? t('inspect.spawnsUnit', {
										name: localizeEntityName(placedUnit.name, settings.locale)
									})
								: t('inspect.specialBld')}
						{/if}
					{/if}
				</span>
			</div>
		</div>
	{/if}

	<!-- Floating Damage Matrix Tooltip Card -->
	{#if hoveredMatrix}
		<CombatMatrixTooltip matrix={hoveredMatrix} />
	{/if}

	<!-- Footer Info: Progress bar for Building / Controls for Castle / Unit (Worker footer suppressed) -->
	{#if activeEntityType !== 'none'}
		<div class="border-t border-[#3b3226] pt-1 flex items-center justify-between gap-2 text-[11px]">
			{#if activeEntityType === 'castle' && selectedCastle}
				{@const isAlliedCastle = selectedCastle.team === viewerTeam}
				{@const canRepairCastle = isAlliedCastle && selectedCastle.hp < selectedCastle.maxHp}
				{@const canRepairBridge = isAlliedCastle && isBridgeBroken && (player.lumber ?? 0) >= 50}
				<div class="flex items-center gap-1.5">
					{#if isAlliedCastle}
						<div class="relative group/tip">
							<button
								type="button"
								onclick={() =>
									dispatchCastleRepair(selectedCastle.team, `castle_${selectedCastle.team}`)}
								disabled={!canRepairCastle}
								data-testid="hud-castle-repair-btn"
								aria-label={t('inspect.repairAria')}
								class="px-2 py-1 rounded border text-[10px] font-bold flex items-center gap-1 transition cursor-pointer {canRepairCastle
									? 'border-emerald-500/80 bg-emerald-950/75 hover:bg-emerald-900/90 text-emerald-100'
									: 'border-slate-700/80 bg-[#121722] text-slate-500 opacity-55 cursor-not-allowed'}"
							>
								<UiIcon name="wrench" class="w-3 h-3 text-emerald-400 shrink-0" />
								<span>{t('inspect.repairBtn')}</span>
								<span
									class="px-1 py-0.2 rounded bg-black/60 border border-emerald-500/40 text-emerald-300 font-mono text-[8.5px] leading-none"
								>
									R
								</span>
							</button>
							<div
								class="lg-hud-tooltip pointer-events-none absolute bottom-full mb-2 left-0 z-50 whitespace-nowrap rounded-md border border-[#544738]/80 px-2.5 py-1 text-[11px] text-amber-100 opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150"
							>
								{canRepairCastle ? t('inspect.repairTitle') : t('inspect.citadelIntact')}
							</div>
						</div>

						<div class="relative group/tip">
							<button
								type="button"
								onclick={dispatchWorkerBridgeRepair}
								disabled={!canRepairBridge}
								data-testid="hud-repair-bridge-btn"
								aria-label={t('inspect.bridge2Aria')}
								class="px-2 py-1 rounded border text-[10px] font-bold flex items-center gap-1 transition cursor-pointer {canRepairBridge
									? 'border-amber-500/80 bg-amber-950/75 hover:bg-amber-900/90 text-amber-100'
									: 'border-slate-700/80 bg-[#121722] text-slate-500 opacity-55 cursor-not-allowed'}"
							>
								<UiIcon name="wrench" class="w-3 h-3 text-amber-400 shrink-0" />
								<span>{t('inspect.bridgeBtn')}</span>
								<span class="flex items-center gap-0.5 font-mono text-amber-300">
									<span>50</span>
									<UiIcon name="treePine" class="w-3 h-3 text-emerald-400 shrink-0" />
								</span>
							</button>
							<div
								class="lg-hud-tooltip pointer-events-none absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-50 whitespace-nowrap rounded-md border border-[#544738]/80 px-2.5 py-1 text-[11px] text-amber-100 opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150"
							>
								{!isBridgeBroken
									? t('inspect.bridgeIntact')
									: (player.lumber ?? 0) < 50
										? t('inspect.bridgeNeedLumber')
										: t('inspect.bridgeShortTitle')}
							</div>
						</div>
					{/if}
				</div>
				<button
					onclick={() => onClearSelection?.()}
					data-testid="hud-close-castle-btn"
					class="sr-only"
				>
					{t('inspect.closeEsc')}
				</button>
			{:else if activeEntityType === 'group'}
				<span class="text-[#9ca3af] text-[10px]">{t('inspect.squadHint')}</span>
				<button
					onclick={() => onClearSelection?.()}
					data-testid="hud-close-group-btn"
					class="sr-only"
				>
					{t('inspect.clearEsc')}
				</button>
			{:else if activeEntityType === 'building' && placedBuilding}
				<div class="flex items-center gap-2 w-full justify-between">
					{#if placedBuilding.isUnderConstruction}
						{@const pct = Math.round(
							((placedBuilding.buildProgress || 0) / (placedBuilding.maxBuildProgress || 3.5)) * 100
						)}
						<span class="text-amber-300 text-[10px] font-bold">
							{t('inspect.constructingPct', { pct })}
						</span>
						<div class="w-32 h-2 bg-[#0c1017] rounded-full overflow-hidden border border-[#3b3226]">
							<div
								class="h-full bg-amber-400 transition-all"
								style="width: {Math.max(0, Math.min(100, pct))}%"
							></div>
						</div>
					{:else if placedBuilding.spawnUnitId}
						{@const remPct =
							computeSpawnProgressRatio(placedBuilding.spawnTimer, placedBuilding.spawnCooldown) *
							100}
						<span class="text-[#9ca3af] text-[10px]">
							{t('inspect.cdStatus', {
								cd: placedBuilding.spawnCooldown,
								timer: placedBuilding.spawnTimer.toFixed(1)
							})}
						</span>
						<div class="w-32 h-2 bg-[#0c1017] rounded-full overflow-hidden border border-[#3b3226]">
							<div
								class="h-full {placedBuilding.team === viewerTeam
									? 'bg-cyan-400'
									: 'bg-rose-400'} transition-all"
								style="width: {remPct}%"
							></div>
						</div>
					{:else}
						{@const placedDesc = getSpecialBuildingDescription(
							placedBuilding.defId,
							settings.locale
						)}
						<span class="text-[10px] leading-snug text-slate-300 line-clamp-2">
							{placedDesc ?? t('inspect.specialBld')}
						</span>
					{/if}
					<button
						onclick={() => onCloseBuilding?.()}
						data-testid="hud-close-building-btn"
						class="sr-only"
					>
						{t('inspect.closeEsc')}
					</button>
				</div>
			{:else}
				<button onclick={() => onCloseUnit?.()} data-testid="hud-close-unit-btn" class="sr-only">
					{t('inspect.closeEsc')}
				</button>
			{/if}
		</div>
	{/if}
{/if}
