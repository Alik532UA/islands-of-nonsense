import {
	changePassword as authChangePassword,
	currentUserInfo,
	linkEmail,
	readProfile,
	resetPassword as authResetPassword,
	saveProfile,
	signInEmail,
	signInGoogle,
	signOut as authSignOut,
	type AccountState,
	type Profile
} from '$lib/net/account';
import { accountErrorText } from '$lib/net/accountError';
import { deleteAccount as eraseAndDeleteAccount } from '$lib/net/erase';
import { readPlay, mergePlay, writePlay, EMPTY_PLAY, type PlayData } from '$lib/net/play';
import {
	boardAllowed,
	leadersByUids,
	mergeLeaderRows,
	publishLeader,
	topLeaders,
	type Leader
} from '$lib/net/leaders';
import {
	buildLeaderStats,
	claimLocalProgress,
	clearLocalProgress,
	flushProgress,
	getLocalPlayData,
	saveLocalPlayData
} from '$lib/services/matchProgress.svelte';
import { savePrivacy } from '$lib/net/social';
import { rewardsStore } from '$lib/services/rewardsService.svelte';
import { logService } from '$lib/services/logService.svelte';

export class AccountController {
	public uid = $state<string | null>(null);
	public state = $state<AccountState>('anonymous');
	public email = $state<string | null>(null);
	public profile = $state<Profile | null>(null);
	/** The profile was not read: saving now could replace the real one with an empty form. */
	public profileUnread = $state(false);
	public playData = $state<PlayData>(EMPTY_PLAY);
	public leaders = $state<Leader[]>([]);
	/** The player asked not to appear on the leaderboard. */
	public boardHidden = $state(false);
	public busy = $state(false);
	public error = $state<string | null>(null);

	async load() {
		this.busy = true;
		this.error = null;
		try {
			const info = await currentUserInfo();
			this.uid = info.uid;
			this.state = info.isAnonymous ? 'anonymous' : 'linked';
			this.email = info.email ?? null;

			try {
				const prof = await readProfile();
				if (prof) this.profile = prof;
				this.profileUnread = false;
			} catch (err) {
				this.profileUnread = true;
				logService.warn('account', 'profile not read', { reason: String(err) });
			}

			if (this.state === 'linked') claimLocalProgress(info.uid);
			const local = getLocalPlayData();
			let cloud: PlayData | null = null;
			let cloudKnown = this.state === 'linked';
			if (cloudKnown) {
				try {
					cloud = await readPlay();
				} catch (err) {
					// Unknown is not empty: show local data and write nothing.
					cloudKnown = false;
					logService.warn('account', 'play data not read', { reason: String(err) });
				}
			}
			const merged = mergePlay(local, cloud);
			this.playData = merged;
			saveLocalPlayData(merged);

			if (
				cloudKnown &&
				merged.score > 0 &&
				(!cloud ||
					merged.score > cloud.score ||
					(merged.games.castlefight?.plays ?? 0) > (cloud.games.castlefight?.plays ?? 0))
			) {
				void writePlay(merged);
			}
			await rewardsStore.syncWithCloud();
			await this.readBoardSetting();
		} catch (err) {
			logService.warn('account', 'Account controller load failed', { err: String(err) });
			this.error = accountErrorText(err);
		} finally {
			this.busy = false;
		}
	}

	async loadLeaders(extraUids: readonly string[] = []) {
		try {
			const top = await topLeaders();
			const existing = new Set(top.map((r) => r.uid));
			const missing = extraUids.filter((id) => id && !existing.has(id));
			if (missing.length > 0) {
				const extra = await leadersByUids(missing);
				this.leaders = mergeLeaderRows(top, extra);
			} else {
				this.leaders = top;
			}
		} catch (err) {
			logService.warn('account', 'Load leaders failed', { err: String(err) });
		}
		await this.readBoardSetting();
	}

	private async readBoardSetting() {
		if (this.state !== 'linked') return;
		try {
			this.boardHidden = !(await boardAllowed());
		} catch (err) {
			logService.warn('account', 'leaderboard setting not read', { reason: String(err) });
		}
	}

	async publishToLeaderboard(): Promise<boolean> {
		if (this.state !== 'linked' || !this.profile || this.playData.score <= 0) return false;
		// Pressing the button is the consent that hiding took away.
		if (!(await savePrivacy('board', true))) return false;
		const ok = await publishLeader(
			this.profile,
			this.playData.score,
			buildLeaderStats(this.playData)
		);
		if (ok) {
			await this.loadLeaders();
		}
		return ok;
	}

	/** Turns the setting off too: without that the next match would publish the row again. */
	async hideFromLeaderboard(): Promise<boolean> {
		const ok = await savePrivacy('board', false);
		if (ok) await this.loadLeaders();
		return ok;
	}

	async link(email: string, pass: string): Promise<boolean> {
		this.busy = true;
		this.error = null;
		try {
			await linkEmail(email, pass);
			this.state = 'linked';
			if (this.uid) claimLocalProgress(this.uid);
			this.email = email;
			void flushProgress();
			return true;
		} catch (err) {
			this.error = accountErrorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	async signIn(email: string, pass: string): Promise<boolean> {
		this.busy = true;
		this.error = null;
		try {
			await signInEmail(email, pass);
			await this.load();
			return true;
		} catch (err) {
			this.error = accountErrorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	async signInWithGoogle(): Promise<boolean> {
		this.busy = true;
		this.error = null;
		try {
			await signInGoogle();
			await this.load();
			return true;
		} catch (err) {
			this.error = accountErrorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	/**
	 * Signs out and removes the account's progress from this device.
	 *
	 * `false`: the progress could not be saved, so nothing has been removed and the
	 * account is still signed in. `discardUnsaved` is the player's answer to that.
	 */
	async signOut(discardUnsaved = false): Promise<boolean> {
		this.busy = true;
		try {
			if (this.state === 'linked' && !discardUnsaved && !(await flushProgress())) return false;
			await authSignOut();
			clearLocalProgress();
			this.profile = null;
			this.email = null;
			this.state = 'anonymous';
			await this.load();
			return true;
		} catch (err) {
			this.error = accountErrorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	async changePassword(currentPassword: string, nextPassword: string): Promise<boolean> {
		this.busy = true;
		this.error = null;
		try {
			await authChangePassword(currentPassword, nextPassword);
			return true;
		} catch (err) {
			this.error = accountErrorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	async resetPassword(email: string): Promise<boolean> {
		this.busy = true;
		this.error = null;
		try {
			await authResetPassword(email);
			return true;
		} catch (err) {
			this.error = accountErrorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	async deleteAccount(password?: string): Promise<boolean> {
		this.busy = true;
		this.error = null;
		try {
			await eraseAndDeleteAccount(password);
			this.profile = null;
			this.email = null;
			this.state = 'anonymous';
			await this.load();
			return true;
		} catch (err) {
			this.error = accountErrorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	async save(profile: Profile): Promise<boolean> {
		if (this.profileUnread) return false;
		this.busy = true;
		this.error = null;
		try {
			const ok = await saveProfile(profile);
			if (ok) {
				this.profile = profile;
				if (this.playData.score > 0) {
					const { playData } = this;
					void writePlay(playData).then(() =>
						publishLeader(profile, playData.score, buildLeaderStats(playData))
					);
				}
			}
			return ok;
		} catch (err) {
			this.error = accountErrorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}
}
