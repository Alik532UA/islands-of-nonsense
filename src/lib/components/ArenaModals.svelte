<script lang="ts">
	import type { Simulation, SimulationConfig } from '$lib/engine/simulation';
	import type { PlayerState } from '$lib/engine/types';
	import { getBaseBuildingsForRace } from '$lib/engine/gameData';
	import RadialMenu from '$lib/components/RadialMenu.svelte';
	import ForgeModal from '$lib/components/ForgeModal.svelte';
	import CommanderModal from '$lib/components/CommanderModal.svelte';
	import GuideModal from '$lib/components/GuideModal.svelte';
	import VictoryModal from '$lib/components/VictoryModal.svelte';
	import ShopModal from '$lib/components/ShopModal.svelte';
	import MatchConfigModal from '$lib/components/MatchConfigModal.svelte';
	import PauseMenuModal from '$lib/components/PauseMenuModal.svelte';
	import LeaveGameModal from '$lib/components/LeaveGameModal.svelte';
	import HotkeysHelpModal from '$lib/components/HotkeysHelpModal.svelte';
	import A11yAnnouncer from '$lib/components/ui/A11yAnnouncer.svelte';

	interface Props {
		sim: Simulation;
		uiTick: number;
		controlledPlayer: PlayerState;
		localTeam: 'west' | 'east';
		isOnline: boolean;
		isOnlineHost: boolean;
		matchPhase: 'SETUP' | 'COUNTDOWN' | 'BATTLE';
		earnedScore: number | null;
		earnedXp: number | null;
		serializedReplay: string | null;
		isRadialOpen: boolean;
		radialCategory: 'army' | 'special' | 'abilities';
		isForgeOpen: boolean;
		isCommanderOpen: boolean;
		isShopOpen: boolean;
		isSettingsOpen: boolean;
		isPauseMenuOpen: boolean;
		isLeaveModalOpen: boolean;
		isHelpOpen: boolean;
		isGuideOpen: boolean;
		onSelectBuildingFromModalOrRadial: (
			defId: string,
			closeTargets: { radial?: boolean; forge?: boolean; commander?: boolean; shop?: boolean }
		) => void;
		onStartRescueTargeting: () => void;
		onUpgradeForge: (type: 'attack' | 'armor' | 'econ') => void;
		onSelectCommander: (choice: number | 'random') => boolean;
		onBuyItem: (itemId: string) => void;
		onNextRound: () => void;
		onWatchReplay: () => void;
		onStartNewMatch: (config: SimulationConfig) => void;
		onResumeFromPause: () => void;
		onRestartMatch: () => void;
		onSurrender: () => void;
		onRequestLeave: (targetUrl: string) => boolean;
		onConfirmLeave: () => void;
		onCancelLeave: () => void;
	}

	let {
		sim,
		uiTick,
		controlledPlayer,
		localTeam,
		isOnline,
		isOnlineHost,
		matchPhase,
		earnedScore,
		earnedXp,
		serializedReplay,
		isRadialOpen = $bindable(),
		radialCategory,
		isForgeOpen = $bindable(),
		isCommanderOpen = $bindable(),
		isShopOpen = $bindable(),
		isSettingsOpen = $bindable(),
		isPauseMenuOpen = $bindable(),
		isLeaveModalOpen,
		isHelpOpen = $bindable(),
		isGuideOpen = $bindable(),
		onSelectBuildingFromModalOrRadial,
		onStartRescueTargeting,
		onUpgradeForge,
		onSelectCommander,
		onBuyItem,
		onNextRound,
		onWatchReplay,
		onStartNewMatch,
		onResumeFromPause,
		onRestartMatch,
		onSurrender,
		onRequestLeave,
		onConfirmLeave,
		onCancelLeave
	}: Props = $props();
</script>

<!-- Radial Action Menu (E / R / Q) -->
<RadialMenu
	isOpen={isRadialOpen}
	category={radialCategory}
	{sim}
	{uiTick}
	localTeam={controlledPlayer.team}
	activePlayer={controlledPlayer}
	armyBuildings={getBaseBuildingsForRace(controlledPlayer.race).filter((b) => !b.specialType)}
	specialBuildings={getBaseBuildingsForRace(controlledPlayer.race).filter((b) =>
		Boolean(b.specialType)
	)}
	onSelectBuilding={(defId) => onSelectBuildingFromModalOrRadial(defId, { radial: true })}
	onOpenShop={() => {
		isShopOpen = true;
	}}
	onOpenForge={() => {
		isForgeOpen = true;
	}}
	onOpenCommander={() => {
		isCommanderOpen = true;
	}}
	{onStartRescueTargeting}
	onClose={() => {
		isRadialOpen = false;
	}}
/>

<!-- Modals -->
<ForgeModal
	{sim}
	{uiTick}
	localTeam={controlledPlayer.team}
	activePlayer={controlledPlayer}
	bind:isOpen={isForgeOpen}
	onBuildForge={() => onSelectBuildingFromModalOrRadial('cg11_forge', { forge: true })}
	{onUpgradeForge}
/>
<CommanderModal
	{sim}
	{uiTick}
	activePlayer={controlledPlayer}
	bind:isOpen={isCommanderOpen}
	onBuildCommanderHall={() =>
		onSelectBuildingFromModalOrRadial('cg12_commander', { commander: true })}
	{onSelectCommander}
/>
<ShopModal
	{sim}
	{uiTick}
	localTeam={controlledPlayer.team}
	activePlayer={controlledPlayer}
	bind:isOpen={isShopOpen}
	onBuildShop={() => onSelectBuildingFromModalOrRadial('cg10_shop', { shop: true })}
	{onBuyItem}
/>
<VictoryModal
	{sim}
	{uiTick}
	{localTeam}
	{isOnline}
	{isOnlineHost}
	{earnedScore}
	{earnedXp}
	{serializedReplay}
	{onNextRound}
	{onWatchReplay}
/>
<MatchConfigModal
	isOpen={isSettingsOpen}
	currentConfig={sim.config}
	onClose={() => {
		isSettingsOpen = false;
		if (matchPhase === 'SETUP') {
			onStartNewMatch(sim.config);
		}
	}}
	onStartMatch={onStartNewMatch}
/>
<PauseMenuModal
	isOpen={isPauseMenuOpen}
	onResume={onResumeFromPause}
	onRestart={onRestartMatch}
	onOpenSettings={() => {
		isPauseMenuOpen = false;
		isSettingsOpen = true;
	}}
	{onSurrender}
	onRequestExit={onRequestLeave}
/>
<LeaveGameModal isOpen={isLeaveModalOpen} onConfirm={onConfirmLeave} onCancel={onCancelLeave} />
<HotkeysHelpModal isOpen={isHelpOpen} onClose={() => (isHelpOpen = false)} />
<GuideModal bind:isOpen={isGuideOpen} />
<A11yAnnouncer />
