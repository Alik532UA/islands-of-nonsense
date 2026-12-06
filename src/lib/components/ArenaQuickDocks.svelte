<script lang="ts">
	import type { Simulation } from '$lib/engine/simulation';
	import type { PlayerState } from '$lib/engine/types';
	import type { SelectedEntity } from '$lib/renderer/ArenaRenderer';
	import { WORKER_BLINK_COOLDOWN } from '$lib/engine/constants';
	import { getBaseBuildingsForRace, getUnit } from '$lib/engine/gameData';
	import { getRaceAbility } from '$lib/engine/raceAbilities';
	import { getSpecialBuildingDescription } from '$lib/engine/specialBuildings';
	import {
		findCommander,
		getCommanderDescription,
		getCommanderName,
		getCommanderNickname
	} from '$lib/engine/commanders';
	import { t, type Locale } from '$lib/i18n';
	import { localizeEntityName } from '$lib/i18n/entityNames';
	import UiIcon from '$lib/components/ui/UiIcon.svelte';
	import CooldownOverlay from '$lib/components/ui/CooldownOverlay.svelte';

	interface Props {
		sim: Simulation;
		uiTick: number;
		controlledPlayer: PlayerState;
		selectedEntity: SelectedEntity;
		selectedBuildingId: string | null;
		isBlinkTargeting: boolean;
		isRescueTargeting: boolean;
		locale: Locale;
		onCastRaceAbility: () => void;
		onActivateRescue: () => void;
		onActivateBlink: () => void;
		onSelectWorker: () => void;
		onToggleRadial: (category: 'army' | 'special') => void;
		onSelectQuickBuilding: (buildingId: string) => void;
		onSelectCastle: () => void;
		onFireCannon: (mode: 'short' | 'long') => void;
		onHoverCannon: (mode: 'short' | 'long' | null) => void;
		onOpenModal: (target: 'commander' | 'forge' | 'shop') => void;
	}

	let {
		sim,
		uiTick,
		controlledPlayer,
		selectedEntity,
		selectedBuildingId,
		isBlinkTargeting,
		isRescueTargeting,
		locale,
		onCastRaceAbility,
		onActivateRescue,
		onActivateBlink,
		onSelectWorker,
		onToggleRadial,
		onSelectQuickBuilding,
		onSelectCastle,
		onFireCannon,
		onHoverCannon,
		onOpenModal
	}: Props = $props();

	let isEastSide = $derived(controlledPlayer.team === 'east');
	let isWorkerSelected = $derived(selectedEntity?.type === 'worker');
	let isCastleSelected = $derived(
		selectedEntity?.type === 'castle' && selectedEntity.team === controlledPlayer.team
	);
	let raceAbility = $derived(
		uiTick >= 0 ? getRaceAbility(controlledPlayer.race) : getRaceAbility('Альянс')
	);
	let canCastRaceSkill = $derived(uiTick >= 0 ? sim.canUseRaceSkill(controlledPlayer.team) : false);
	let raceSkillCd = $derived(uiTick >= 0 ? sim.raceSkillCooldown[controlledPlayer.team] : 0);
	let raceSkillUnlockLeft = $derived(
		uiTick >= 0 ? Math.max(0, 300 - Math.floor(sim.gameTime)) : 300
	);
	let canUseRescue = $derived(
		uiTick >= 0 ? sim.canUseRescueStrike(controlledPlayer.team, controlledPlayer) : false
	);
	let rescueCd = $derived(
		uiTick >= 0 ? sim.getRescueStrikeCooldown(controlledPlayer.team, controlledPlayer) : 0
	);
	let cannonCd = $derived(uiTick >= 0 ? sim.getCastleCannonCooldown(controlledPlayer.team) : 0);
	let cannonMaxCd = $derived(
		uiTick >= 0 ? sim.getCastleCannonEffectiveMaxCooldown(controlledPlayer.team) : 2.0
	);
	let quickBlinkCd = $derived(uiTick >= 0 ? (controlledPlayer.worker?.blinkCooldown ?? 0) : 0);
	let canQuickBlink = $derived(quickBlinkCd <= 0);
	const quickCannonModes = [
		{
			mode: 'short' as const,
			range: 500,
			hotkey: 'T',
			activeCls:
				'bg-amber-950/90 hover:bg-amber-900 border-amber-500 text-amber-100 ring-1 ring-amber-500/40',
			iconCls: 'text-amber-400',
			badgeCls: 'text-amber-300 border-amber-500/50',
			tipCls: 'text-amber-200',
			keyCls: 'text-amber-300 border-amber-500/60'
		},
		{
			mode: 'long' as const,
			range: 1500,
			hotkey: 'G',
			activeCls:
				'bg-sky-950/90 hover:bg-sky-900 border-sky-500 text-sky-100 ring-1 ring-sky-500/40',
			iconCls: 'text-sky-400',
			badgeCls: 'text-sky-300 border-sky-500/50',
			tipCls: 'text-sky-200',
			keyCls: 'text-sky-300 border-sky-500/60'
		}
	];
	let sideTipClass = $derived(
		`lg-hud-tooltip pointer-events-none absolute top-1/2 -translate-y-1/2 ${
			isEastSide ? 'right-full mr-2.5' : 'left-full ml-2.5'
		} z-50 w-max max-w-[270px] whitespace-normal text-left leading-snug rounded-md border border-[#544738]/80 px-2.5 py-1.5 text-[11px] opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150`
	);
	let raceBuildings = $derived(
		getBaseBuildingsForRace(uiTick >= 0 ? controlledPlayer.race : controlledPlayer.race)
	);
	let quickBuildGroups = $derived([
		{
			key: 'army' as const,
			label: t('arena.catArmy'),
			hotkey: 'E',
			icon: 'swords' as const,
			btnCls:
				'border-amber-500/50 hover:border-amber-400 bg-[#1a2030] hover:bg-[#262f45] text-amber-300',
			badgeCls: 'text-amber-300 border-amber-500/50',
			items: raceBuildings.filter((b) => !b.specialType)
		},
		{
			key: 'special' as const,
			label: t('arena.catSpecial'),
			hotkey: 'R',
			icon: 'zap' as const,
			btnCls:
				'border-cyan-500/50 hover:border-cyan-400 bg-[#1a2030] hover:bg-[#1e2c42] text-cyan-300',
			badgeCls: 'text-cyan-300 border-cyan-500/50',
			items: raceBuildings.filter((b) => Boolean(b.specialType))
		}
	]);
	let commander = $derived(uiTick >= 0 ? findCommander(controlledPlayer.commander) : null);
	let commanderStatus = $derived(
		uiTick >= 0
			? sim.canSelectOrChangeCommander(controlledPlayer.team, controlledPlayer)
			: sim.canSelectOrChangeCommander(controlledPlayer.team, controlledPlayer)
	);
	let oppositeSideTipClass = $derived(
		`lg-hud-tooltip pointer-events-none absolute top-1/2 -translate-y-1/2 ${
			isEastSide ? 'left-full ml-2.5' : 'right-full mr-2.5'
		} z-50 w-max max-w-[270px] whitespace-normal text-left leading-snug rounded-md border border-[#544738]/80 px-2.5 py-1.5 text-[11px] opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150`
	);
</script>

<div
	data-testid="hud-quick-focus-dock"
	class="lg-hud-panel absolute top-1/2 -translate-y-1/2 {isEastSide
		? 'right-0 rounded-l-2xl rounded-r-none border-y-2 border-l-2 border-r-0'
		: 'left-0 rounded-r-2xl rounded-l-none border-y-2 border-r-2 border-l-0'} z-20 flex flex-col items-center gap-1.5 border-[#544738]/80 p-1.5 pointer-events-auto"
>
	<!-- Above Worker: Race Ability (Z), Rescue Strike (X), Blink (F) -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={() => {
				if (canCastRaceSkill) onCastRaceAbility();
			}}
			disabled={!canCastRaceSkill}
			data-testid="hud-race-ability-btn"
			aria-label={t('arena.raceAbilityAria', {
				name: locale === 'en' ? raceAbility.nameEn : raceAbility.nameUk,
				desc: locale === 'en' ? raceAbility.descriptionEn : raceAbility.descriptionUk
			})}
			aria-keyshortcuts="z"
			class="relative w-11 h-11 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md {canCastRaceSkill
				? 'bg-purple-900/90 hover:bg-purple-800 border-purple-400 text-purple-100 ring-2 ring-purple-400/50 animate-pulse'
				: 'bg-[#121620] border-slate-800 text-slate-600 opacity-50 cursor-not-allowed'}"
		>
			<UiIcon
				name="sparkles"
				class="w-5 h-5 {canCastRaceSkill ? 'text-purple-300' : 'text-slate-500'}"
			/>
			<span
				class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-purple-500/50 text-purple-300"
			>
				Z
			</span>
			{#if raceSkillUnlockLeft > 0}
				<CooldownOverlay remaining={raceSkillUnlockLeft} max={300} />
			{:else if raceSkillCd > 0}
				<CooldownOverlay remaining={raceSkillCd} max={150} />
			{/if}
		</button>
		<div class="{sideTipClass} text-purple-200 flex flex-col gap-0.5">
			<div class="flex items-center gap-1.5 font-bold">
				<span>{locale === 'en' ? raceAbility.nameEn : raceAbility.nameUk}</span>
				<span
					class="text-[9px] font-mono font-bold text-purple-300 bg-black/60 px-1 rounded border border-purple-500/60"
				>
					Z
				</span>
			</div>
			<span class="text-[10px] text-slate-300 font-normal">
				{locale === 'en' ? raceAbility.descriptionEn : raceAbility.descriptionUk}
			</span>
			<span
				class="text-[9.5px] {canCastRaceSkill
					? 'text-emerald-300'
					: 'text-purple-300/90'} font-normal"
			>
				{#if raceSkillUnlockLeft > 0}
					{t('arena.raceSkillUnlockIn', { sec: raceSkillUnlockLeft })}
				{:else if raceSkillCd > 0}
					{t('arena.raceSkillCooldown', { sec: Math.ceil(raceSkillCd) })}
				{:else}
					{t('arena.raceSkillReady')}
				{/if}
			</span>
		</div>
	</div>

	<div class="relative group/tip">
		<button
			type="button"
			onclick={() => {
				if (canUseRescue) onActivateRescue();
			}}
			disabled={!canUseRescue}
			data-testid="hud-rescue-strike-btn"
			aria-label={t('arena.rescueAria')}
			aria-keyshortcuts="x"
			aria-pressed={isRescueTargeting}
			class="relative w-11 h-11 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md {isRescueTargeting
				? 'bg-amber-600/90 border-amber-300 text-slate-950 ring-2 ring-amber-400'
				: canUseRescue
					? 'bg-rose-950/90 hover:bg-rose-900 border-rose-500 text-rose-100 ring-2 ring-rose-500/50'
					: 'bg-[#121620] border-slate-800 text-slate-600 opacity-50 cursor-not-allowed'}"
		>
			<UiIcon
				name="flame"
				class="w-5 h-5 {canUseRescue ? 'text-rose-400 animate-pulse' : 'text-slate-500'}"
			/>
			<span
				class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-rose-500/50 text-rose-300"
			>
				X
			</span>
			{#if rescueCd > 0}
				<span
					class="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1 py-0.2 rounded bg-black/85 border border-rose-500/40 text-[7.5px] font-mono font-bold text-rose-300 leading-none whitespace-nowrap"
				>
					0/1
				</span>
			{/if}
		</button>
		<div class="{sideTipClass} py-1.5 text-rose-200 flex flex-col gap-0.5">
			<div class="flex items-center gap-1.5 font-bold">
				<span>{t('arena.rescueBtn')}</span>
				<span
					class="text-[9px] font-mono font-bold text-rose-300 bg-black/60 px-1 rounded border border-rose-500/60"
				>
					X
				</span>
			</div>
			<span class="text-[10px] text-slate-300 font-normal">
				{t('arena.rescueTip')}
			</span>
			{#if rescueCd > 0}
				<span class="text-[9.5px] text-rose-300/90 font-normal">
					{t('arena.rescueUsed')}
				</span>
			{/if}
		</div>
	</div>

	<!-- Worker Blink / Teleport (F) -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={() => {
				if (canQuickBlink) onActivateBlink();
			}}
			disabled={!canQuickBlink}
			data-testid="hud-quick-blink-btn"
			aria-label={t('cmd.blinkAria')}
			aria-keyshortcuts="f"
			aria-pressed={isBlinkTargeting}
			class="relative w-11 h-11 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md {isBlinkTargeting
				? 'bg-cyan-600/90 border-cyan-300 text-white ring-2 ring-cyan-400'
				: canQuickBlink
					? 'bg-cyan-950/90 hover:bg-cyan-900 border-cyan-500/80 text-cyan-200'
					: 'bg-[#121620] border-slate-800 text-slate-600 opacity-50 cursor-not-allowed'}"
		>
			<UiIcon name="zap" class="w-5 h-5 {canQuickBlink ? 'text-cyan-300' : 'text-slate-500'}" />
			<span
				class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-cyan-500/50 text-cyan-300"
			>
				F
			</span>
			<CooldownOverlay remaining={quickBlinkCd} max={WORKER_BLINK_COOLDOWN} />
		</button>
		<div class="{sideTipClass} text-cyan-200 flex flex-col gap-0.5">
			<div class="flex items-center gap-1.5 font-bold">
				<span>{t('arena.blinkTip')}</span>
				<span
					class="text-[9px] font-mono font-bold text-cyan-300 bg-black/60 px-1 rounded border border-cyan-500/60"
				>
					F
				</span>
			</div>
			<span class="text-[10px] text-slate-300 font-normal">
				{t('arena.blinkDesc')}
			</span>
			<span
				class="text-[9.5px] {canQuickBlink ? 'text-emerald-300' : 'text-cyan-300/90'} font-normal"
			>
				{canQuickBlink
					? t('arena.blinkReady')
					: `${quickBlinkCd.toFixed(1)}${t('inspect.secSuffix')}`}
			</span>
		</div>
	</div>

	<div class="w-8 h-px bg-[#544738]/70 my-0.5"></div>

	<!-- Worker Focus (Space) -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={onSelectWorker}
			data-testid="hud-quick-worker-btn"
			aria-label={t('arena.findWorkerAria')}
			class="relative w-14 h-14 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md {isWorkerSelected
				? 'bg-amber-500/25 border-amber-400 text-amber-200 ring-2 ring-amber-400/50'
				: 'bg-[#1a2030] hover:bg-[#232b40] border-slate-700 hover:border-amber-500/60 text-amber-300'}"
		>
			<UiIcon name="hammer" class="w-7 h-7" />
			<span
				class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-amber-500/50 text-amber-300"
			>
				Spc
			</span>
		</button>
		<div class="{sideTipClass} text-amber-100 flex flex-col gap-0.5">
			<div class="flex items-center gap-1.5 font-bold">
				<span>{t('arena.workerLabel')}</span>
				<span
					class="text-[9px] font-mono font-bold text-amber-400 bg-black/60 px-1 rounded border border-[#544738]"
				>
					Space
				</span>
			</div>
			<span class="text-[10px] text-slate-300 font-normal">
				{t('arena.workerTip')}
			</span>
		</div>
	</div>

	<!-- Worker Quick Build Flyouts: Army (E) & Special (R) -->
	{#each quickBuildGroups as grp (grp.key)}
		<div class="relative group/build">
			<button
				type="button"
				onclick={() => onToggleRadial(grp.key)}
				data-testid="hud-quick-build-{grp.key}-btn"
				aria-label="{grp.label} ({grp.hotkey})"
				aria-keyshortcuts={grp.hotkey.toLowerCase()}
				class="relative w-11 h-11 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md {grp.btnCls}"
			>
				<UiIcon name={grp.icon} class="w-5 h-5" />
				<span
					class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b {grp.badgeCls}"
				>
					{grp.hotkey}
				</span>
			</button>
			<div
				class="hidden group-hover/build:flex absolute top-1/2 -translate-y-1/2 {isEastSide
					? 'right-full pr-2'
					: 'left-full pl-2'} z-50"
			>
				<div
					class="lg-hud-modal border-2 border-[#544738] rounded-xl p-2 shadow-2xl flex flex-col gap-1.5 min-w-[210px]"
				>
					<div
						class="text-[10px] font-bold uppercase tracking-wider text-amber-200/90 flex items-center justify-between border-b border-[#3b3226] pb-1"
					>
						<span>{grp.label}</span>
						<span class="text-[9px] font-mono px-1 rounded bg-black/60 border {grp.badgeCls}">
							{grp.hotkey}
						</span>
					</div>
					<div class="grid grid-cols-4 gap-1">
						{#each grp.items as bld (bld.id)}
							{@const goldCost = bld.gold_cost || 200}
							{@const lumberCost = bld.lumber_cost || 0}
							{@const canAfford =
								controlledPlayer.gold >= goldCost && (controlledPlayer.lumber ?? 0) >= lumberCost}
							{@const isSel = selectedBuildingId === bld.id}
							{@const bldUnit = bld.unit ? getUnit(bld.unit) : null}
							{@const bldName = localizeEntityName(bld.name, locale)}
							{@const bldDetail = bldUnit
								? `${localizeEntityName(bldUnit.name, locale)}: ${bldUnit.damage_base ?? 15} dmg, ${Math.round(bldUnit.hp)} HP`
								: (getSpecialBuildingDescription(bld.id, locale) ??
									(bld.specialType === 'tower'
										? `${bld.damage_base ?? 50} dmg, ${bld.range ?? 500}px`
										: ''))}
							<button
								type="button"
								onclick={() => onSelectQuickBuilding(bld.id)}
								data-testid="hud-quick-build-item-{bld.id}"
								title="{bldName} ({goldCost}g{lumberCost > 0 ? `, ${lumberCost}w` : ''}){bldDetail
									? ` — ${bldDetail}`
									: ''}"
								class="w-11 h-11 rounded-lg border flex flex-col items-center justify-center p-0.5 transition cursor-pointer {isSel
									? 'bg-blue-600/80 border-amber-300 ring-2 ring-amber-400 text-white'
									: canAfford
										? 'bg-[#1b2230] hover:bg-[#28354d] border-[#544738] hover:border-[#8c7456] text-amber-200'
										: 'bg-[#12161f] border-slate-800 text-slate-500 opacity-55'}"
							>
								<UiIcon
									name={bld.specialType === 'shop'
										? 'shoppingBag'
										: bld.specialType === 'forge'
											? 'hammer'
											: bld.specialType === 'commander'
												? 'crown'
												: bld.specialType === 'tower'
													? 'shieldAlert'
													: bld.specialType
														? 'zap'
														: 'swords'}
									class="w-4 h-4 shrink-0"
								/>
								<span class="text-[8px] font-mono font-bold leading-none mt-1">
									{goldCost}g
								</span>
							</button>
						{/each}
					</div>
				</div>
			</div>
		</div>
	{/each}

	<!-- Castle Focus (Enter) -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={onSelectCastle}
			data-testid="hud-quick-castle-btn"
			aria-label={t('arena.findCastleAria')}
			class="relative w-14 h-14 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md {isCastleSelected
				? 'bg-sky-500/25 border-sky-400 text-sky-200 ring-2 ring-sky-400/50'
				: 'bg-[#1a2030] hover:bg-[#232b40] border-slate-700 hover:border-sky-500/60 text-sky-300'}"
		>
			<UiIcon name="castle" class="w-7 h-7" />
			<span
				class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-sky-500/50 text-sky-300"
			>
				Ent
			</span>
		</button>
		<div class="{sideTipClass} text-sky-100 flex flex-col gap-0.5">
			<div class="flex items-center gap-1.5 font-bold">
				<span>{t('arena.castleLabel')}</span>
				<span
					class="text-[9px] font-mono font-bold text-sky-400 bg-black/60 px-1 rounded border border-sky-500/40"
				>
					Enter
				</span>
			</div>
			<span class="text-[10px] text-slate-300 font-normal">
				{t('arena.castleTip')}
			</span>
		</div>
	</div>

	<div class="w-8 h-px bg-[#544738]/70 my-0.5"></div>

	<!-- Below Castle: Cannon Shots (500px T, 1500px G) -->
	{#each quickCannonModes as cfg (cfg.mode)}
		{@const canFire =
			uiTick >= 0
				? sim.canFireCastleCannon(controlledPlayer.team, cfg.mode, controlledPlayer)
				: false}
		{@const shotCost =
			uiTick >= 0 ? sim.getCastleCannonShotCost(controlledPlayer.team, cfg.mode) : 1}
		{@const enemyCount =
			uiTick >= 0 ? sim.getCastleCannonEnemyCount(controlledPlayer.team, cfg.range, true) : 0}
		<div class="relative group/tip">
			<button
				type="button"
				onclick={() => {
					if (canFire) onFireCannon(cfg.mode);
				}}
				onmouseenter={() => onHoverCannon(cfg.mode)}
				onmouseleave={() => onHoverCannon(null)}
				disabled={!canFire}
				data-testid="hud-topbar-cannon-{cfg.mode}-btn"
				aria-label={t('arena.cannonAria', {
					range: cfg.range,
					cost: shotCost,
					hotkey: cfg.hotkey
				})}
				aria-keyshortcuts={cfg.hotkey.toLowerCase()}
				class="relative w-11 h-11 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md {canFire
					? cfg.activeCls
					: 'bg-[#121620] border-slate-800 text-slate-600 opacity-50 cursor-not-allowed'}"
			>
				<UiIcon name="crosshair" class="w-5 h-5 {canFire ? cfg.iconCls : 'text-slate-500'}" />
				<span
					class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b {cfg.keyCls}"
				>
					{cfg.hotkey}
				</span>
				{#if cannonCd > 0}
					<CooldownOverlay remaining={cannonCd} max={cannonMaxCd} />
				{:else if enemyCount > 0}
					<span
						class="absolute -bottom-1 -right-1 text-[8px] font-mono bg-black/85 px-1 py-0.5 rounded font-bold leading-none border {cfg.badgeCls}"
					>
						{enemyCount}
					</span>
				{/if}
			</button>
			<div class="{sideTipClass} py-1.5 {cfg.tipCls} flex flex-col gap-0.5">
				<div class="flex items-center gap-1.5 font-bold">
					<span>{t('arena.cannonTitle', { range: cfg.range, cost: shotCost })}</span>
					<span class="text-[9px] font-mono font-bold bg-black/60 px-1 rounded border {cfg.keyCls}">
						{cfg.hotkey}
					</span>
				</div>
				<span class="text-[10px] text-slate-300 font-normal">
					{t('arena.cannonTip', { range: cfg.range, count: enemyCount })}
				</span>
			</div>
		</div>
	{/each}
</div>

<!-- Opposite Side Dock: Global Actions (Commanders, Forge, Shop) matching hud-quick-focus-dock style -->
<div
	data-testid="topbar-game-actions-dock"
	class="lg-hud-panel absolute top-1/2 -translate-y-1/2 {isEastSide
		? 'left-0 rounded-r-2xl rounded-l-none border-y-2 border-r-2 border-l-0'
		: 'right-0 rounded-l-2xl rounded-r-none border-y-2 border-l-2 border-r-0'} z-20 flex flex-col items-center gap-1.5 border-[#544738]/80 p-1.5 pointer-events-auto"
>
	<!-- Commanders (C) -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={() => onOpenModal('commander')}
			data-testid="hud-commander-btn"
			aria-label={t('arena.commanderAria', {
				status: commander
					? `${getCommanderName(commander, locale)}${controlledPlayer.isRandomCommander ? ' ×2' : ''} (${getCommanderNickname(commander, locale)})`
					: commanderStatus.hasHall
						? t('arena.commanderAvail')
						: t('arena.commanderNeedHall')
			})}
			aria-keyshortcuts="c"
			class="relative w-14 h-14 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#16192b] hover:bg-[#222745] border-indigo-500/70 hover:border-indigo-400 text-indigo-200"
		>
			<UiIcon name="crown" class="w-7 h-7 {commander ? 'text-indigo-300' : 'text-indigo-400/80'}" />
			<span
				class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-indigo-500/60 text-indigo-300"
			>
				C
			</span>
			{#if commander}
				<span
					class="absolute -bottom-1 -right-1 text-[9px] font-mono bg-indigo-600 px-1 py-0.5 rounded text-white font-bold leading-none border border-indigo-300/60"
				>
					{controlledPlayer.isRandomCommander ? '×2' : '✓'}
				</span>
			{/if}
		</button>
		<div class="{oppositeSideTipClass} text-indigo-200 flex flex-col gap-0.5">
			<div class="flex items-center gap-1.5 font-bold">
				<span>
					{t('arena.commanderLabel', {
						status: commander
							? `${getCommanderName(commander, locale)}${controlledPlayer.isRandomCommander ? ' (×2)' : ''}`
							: commanderStatus.hasHall
								? t('arena.commanderCanPick')
								: t('cmd.notSelected')
					})}
				</span>
				<span
					class="text-[9px] font-mono font-bold text-indigo-300 bg-black/60 px-1 rounded border border-indigo-500/60"
				>
					C
				</span>
			</div>
			<span class="text-[10px] text-slate-300 font-normal">
				{commander
					? getCommanderDescription(commander, Boolean(controlledPlayer.isRandomCommander), locale)
					: commanderStatus.hasHall
						? t('arena.commanderDescPick')
						: t('arena.commanderDescNeedHall')}
			</span>
		</div>
	</div>

	<!-- War Forge (K) -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={() => onOpenModal('forge')}
			data-testid="hud-forge-btn"
			aria-label={t('arena.forgeAria')}
			aria-keyshortcuts="k"
			class="relative w-14 h-14 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#1a2030] hover:bg-[#232b40] border-slate-700 hover:border-amber-500/70 text-amber-300"
		>
			<UiIcon name="hammer" class="w-7 h-7 text-amber-400" />
			<span
				class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-[#544738] text-amber-300"
			>
				K
			</span>
			{#if controlledPlayer.forge.attack + controlledPlayer.forge.armor + controlledPlayer.forge.econ > 0}
				<span
					class="absolute -bottom-1 -left-1 bg-amber-500 text-slate-950 text-[9px] w-4 h-4 rounded-full font-bold flex items-center justify-center leading-none shadow"
				>
					{controlledPlayer.forge.attack +
						controlledPlayer.forge.armor +
						controlledPlayer.forge.econ}
				</span>
			{/if}
		</button>
		<div class="{oppositeSideTipClass} text-amber-100 flex flex-col gap-0.5">
			<div class="flex items-center gap-1.5 font-bold">
				<span>{t('forge.title')}</span>
				<span
					class="text-[9px] font-mono font-bold text-amber-400 bg-black/60 px-1 rounded border border-[#544738]"
				>
					K
				</span>
			</div>
			<span class="text-[10px] text-slate-300 font-normal">
				{t('arena.forgeTipDesc', {
					lvl:
						controlledPlayer.forge.attack +
						controlledPlayer.forge.armor +
						controlledPlayer.forge.econ
				})}
			</span>
		</div>
	</div>

	<!-- Castle Shop (B) -->
	<div class="relative group/tip">
		<button
			type="button"
			onclick={() => onOpenModal('shop')}
			data-testid="hud-shop-btn"
			aria-label={t('arena.shopAria')}
			aria-keyshortcuts="b"
			class="relative w-14 h-14 rounded-xl border-2 flex items-center justify-center transition cursor-pointer shadow-md bg-[#15281e] hover:bg-[#1b3828] border-emerald-600/70 hover:border-emerald-400 text-emerald-300"
		>
			<UiIcon name="shoppingBag" class="w-7 h-7 text-emerald-400" />
			<span
				class="absolute top-0 right-0 px-1 py-0.2 rounded-bl-[6px] rounded-tr-[9px] bg-black/75 text-[8px] font-mono font-bold leading-none border-l border-b border-emerald-600/70 text-emerald-300"
			>
				B
			</span>
		</button>
		<div class="{oppositeSideTipClass} text-emerald-200 flex flex-col gap-0.5">
			<div class="flex items-center gap-1.5 font-bold">
				<span>{t('shop.title')}</span>
				<span
					class="text-[9px] font-mono font-bold text-emerald-300 bg-black/60 px-1 rounded border border-emerald-600/70"
				>
					B
				</span>
			</div>
			<span class="text-[10px] text-slate-300 font-normal">
				{t('arena.shopTipDesc')}
			</span>
		</div>
	</div>
</div>
