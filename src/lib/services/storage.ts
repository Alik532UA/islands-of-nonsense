/**
 * Safe Storage Facade (STORAGE-NAMESPACE-v10 § 2 & § 5).
 * Never throws on SecurityError or QuotaExceededError. Namespaces keys with STORAGE_PREFIX.
 */
import { STORAGE_PREFIX } from './storagePrefix';
import { browser } from '$app/env';

export { STORAGE_PREFIX };

function report(operation: string, key: string, error: unknown): void {
	console.warn(`[storage] ${operation} failed for "${key}"`, error);
}

/** The stored text may be damaged or old: a value of another kind than the fallback is dropped. */
function sameKind(value: unknown, fallback: unknown): boolean {
	if (fallback === null || fallback === undefined) return true;
	return (
		value !== null &&
		typeof value === typeof fallback &&
		Array.isArray(value) === Array.isArray(fallback)
	);
}

function createStore(area: 'localStorage' | 'sessionStorage') {
	let available = true;

	function open(): Storage | null {
		if (typeof window === 'undefined') return null;
		if (!available) return null;
		try {
			return window[area];
		} catch (error) {
			available = false;
			report(`${area} access`, '*', error);
			return null;
		}
	}

	return {
		get(key: string): string | null {
			const s = open();
			if (!s) return null;
			try {
				return s.getItem(STORAGE_PREFIX + key);
			} catch (error) {
				report(`${area} read`, key, error);
				return null;
			}
		},

		set(key: string, value: string): boolean {
			const s = open();
			if (!s) return false;
			try {
				s.setItem(STORAGE_PREFIX + key, value);
				return true;
			} catch (error) {
				report(`${area} write`, key, error);
				return false;
			}
		},

		remove(key: string): boolean {
			const s = open();
			if (!s) return false;
			try {
				s.removeItem(STORAGE_PREFIX + key);
				return true;
			} catch (error) {
				report(`${area} remove`, key, error);
				return false;
			}
		},

		getJSON<T>(key: string, fallback: T): T {
			const raw = this.get(key);
			if (raw === null) return fallback;
			try {
				const value: unknown = JSON.parse(raw);
				return sameKind(value, fallback) ? (value as T) : fallback;
			} catch {
				return fallback;
			}
		},

		setJSON<T>(key: string, value: T): boolean {
			let raw: string | undefined;
			try {
				raw = JSON.stringify(value);
			} catch (error) {
				report(`${area} serialize`, key, error);
				return false;
			}
			return typeof raw === 'string' && this.set(key, raw);
		},

		clear(): number {
			const s = open();
			if (!s) return 0;
			try {
				const keysToRemove: string[] = [];
				for (let i = 0; i < s.length; i++) {
					const k = s.key(i);
					if (k && k.startsWith(STORAGE_PREFIX)) {
						keysToRemove.push(k);
					}
				}
				for (const k of keysToRemove) {
					s.removeItem(k);
				}
				return keysToRemove.length;
			} catch (error) {
				report(`${area} clear`, STORAGE_PREFIX, error);
				return 0;
			}
		}
	};
}

export const safeStorage = createStore('localStorage');
export const safeSession = createStore('sessionStorage');
export const storage = safeStorage;
export const sessionStore = safeSession;

const LEGACY_PREFIX = 'castlefight_';
const MIGRATION_MARK = '__migrated_castlefight_v1';

export function migrateLegacyKeys(): void {
	if (!browser || typeof window === 'undefined' || storage.get(MIGRATION_MARK) !== null) return;
	try {
		const store = window.localStorage;
		const legacy: Array<[string, string]> = [];
		for (let index = 0; index < store.length; index++) {
			const key = store.key(index);
			if (key?.startsWith(LEGACY_PREFIX)) {
				const value = store.getItem(key);
				if (value !== null) legacy.push([key, value]);
			}
		}
		for (const [key, value] of legacy) {
			const nextKey = STORAGE_PREFIX + key.slice(LEGACY_PREFIX.length);
			if (store.getItem(nextKey) === null) store.setItem(nextKey, value);
		}
		storage.set(MIGRATION_MARK, '1');
	} catch (error) {
		console.warn('[storage] Legacy key migration failed', error);
	}
}

migrateLegacyKeys();
