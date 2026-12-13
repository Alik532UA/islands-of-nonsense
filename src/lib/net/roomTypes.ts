export type Role = 'player' | 'spectator';
export type RoomStatus = 'lobby' | 'playing' | 'over';
export type SpectatorMode = 'none' | 'lobby' | 'anytime';
export const MAX_ROOM_SPECTATORS = 8;

export function normalizeSpectatorMode(mode: unknown): SpectatorMode {
	if (mode === 'none' || mode === 'lobby' || mode === 'anytime') {
		return mode;
	}
	return 'anytime';
}

export function canJoinAsSpectator(opts: {
	status: RoomStatus | string;
	spectatorMode?: unknown;
	spectatorCount: number;
}): { allowed: boolean; reason?: 'disabled' | 'lobbyOnly' | 'full' } {
	const mode = normalizeSpectatorMode(opts.spectatorMode);
	if (mode === 'none') {
		return { allowed: false, reason: 'disabled' };
	}
	if (opts.status === 'playing' && mode === 'lobby') {
		return { allowed: false, reason: 'lobbyOnly' };
	}
	if (opts.spectatorCount >= MAX_ROOM_SPECTATORS) {
		return { allowed: false, reason: 'full' };
	}
	return { allowed: true };
}
export type MatchTeamId = 'west' | 'east';
export type RoomSlotKind = 'open' | 'closed' | 'bot';
export type RoomSlotKey =
	| 'west_1'
	| 'west_2'
	| 'west_3'
	| 'west_4'
	| 'west_5'
	| 'west_6'
	| 'west_7'
	| 'east_1'
	| 'east_2'
	| 'east_3'
	| 'east_4'
	| 'east_5'
	| 'east_6'
	| 'east_7';

export interface RoomSlotSetting {
	kind: RoomSlotKind;
	botDifficulty?: number;
	race?: string;
	colorId?: number;
}

export interface RosterEntry {
	uid: string;
	name: string;
	team?: MatchTeamId;
	race?: string;
	slot?: number;
	colorId?: number;
}

export interface Member {
	uid: string;
	name: string;
	role: Role;
	country?: string;
	avatar?: string;
	team?: MatchTeamId;
	race?: string;
	colorId?: number;
	colorPickedAt?: number;
	ready?: boolean;
	order: number;
	slot?: number;
	compact?: boolean;
	account?: boolean;
}

export interface MemberPatch {
	name?: string;
	role?: Role;
	country?: string;
	avatar?: string;
	team?: MatchTeamId | null;
	slot?: number | null;
	race?: string;
	colorId?: number | null;
	colorPickedAt?: number | object | null;
	ready?: boolean;
	compact?: boolean;
}

export interface RoomEntry {
	name: string;
	role: Role;
	country?: string;
	avatar?: string;
	team?: MatchTeamId;
	slot?: number;
	race?: string;
	colorId?: number;
	compact?: boolean;
}

export interface RoomConfig {
	modeId: string;
	teamSize: number;
	teamSizeWest?: number;
	teamSizeEast?: number;
	slots?: Partial<Record<RoomSlotKey, RoomSlotSetting>>;
	allRandom?: boolean;
	uniqueRaces?: boolean;
	bannedRaces?: string[];
	targetWins: number;
	startGold?: number;
	coinMode?: 'none' | 'normal' | 'crazy';
	coinSpawnInterval?: number;
	coinCount?: number;
	fogOfWar?: boolean;
	isPrivate?: boolean;
	spectatorMode?: SpectatorMode;
	ltdPickMode?: 'ap' | 'pr' | 'sd' | 'ar' | 'hp' | 'ph';
	ltdModifiers?: string;
	[key: string]: unknown;
}

export interface RoomInfo {
	gameId: string;
	rulesVersion: number;
	seed: number;
	status: RoomStatus;
	hostUid: string;
	leadSeq?: string;
	createdAt: number;
	config: RoomConfig;
	aliveAt?: number;
	startedAt?: number;
	countdownAt?: number | null;
	autoStart?: boolean;
	listed?: boolean;
	roster?: RosterEntry[];
}

export interface MovePayload {
	tick?: number;
	round?: number;
	team?: MatchTeamId;
	playerSlot?: number;
	actionType?: string;
	buildingType?: string;
	x?: number;
	y?: number;
	worldX?: number;
	worldY?: number;
	shiftKey?: boolean;
	targetId?: string;
	abilityId?: string;
	itemId?: string;
	forgeType?: string;
	commanderId?: number | 'random';
	race?: string;
	checksum?: string;
	recoverySeq?: number;
	clientTime?: number;
	from?: string;
	[key: string]: unknown;
}

export interface Move {
	seq: number;
	by: string;
	type: string;
	at?: number;
	payload?: MovePayload;
}

export interface RoomSnapshot {
	info: RoomInfo;
	members: Member[];
	moves: Move[];
}

export type GoneReason = 'closed' | 'lost';

export interface RoomTransport {
	code: string;
	now(): number;
	watch(
		onSnapshot: (snapshot: RoomSnapshot) => void,
		onGone?: (why: GoneReason) => void
	): () => void;
	append(move: Move): Promise<boolean>;
	paceOutbound?: () => Promise<void>;
	fetchMoves?: () => Promise<Move[]>;
	setStatus(status: RoomStatus, roster?: RosterEntry[], config?: RoomConfig): Promise<void>;
	touch(): Promise<void>;
	setAutoStart?(on: boolean): Promise<void>;
	setConfig?(config: RoomConfig): Promise<void>;
	takeLead?(move: Move): Promise<boolean>;
}

export interface LobbyRoom {
	code: string;
	hostUid: string;
	hostName: string;
	hostCountry?: string;
	hostAvatar?: string;
	gameId: string;
	rulesVersion: number;
	players: number;
	maxPlayers: number;
	spectators?: number;
	status?: RoomStatus;
	spectatorMode?: SpectatorMode;
	modeId: string;
	createdAt: number;
	aliveAt?: number;
}
