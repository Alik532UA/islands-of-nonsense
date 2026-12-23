import { describe, it, expect, beforeEach, vi } from 'vitest';
import { migrateLegacyKeys, safeStorage, STORAGE_PREFIX } from './storage';

vi.mock('$app/env', () => ({ browser: true }));

describe('Storage Facade (STORAGE-NAMESPACE-v10)', () => {
	const mockStore: Record<string, string> = {};

	beforeEach(() => {
		for (const k of Object.keys(mockStore)) {
			delete mockStore[k];
		}
		(globalThis as unknown as { window: unknown }).window = {
			localStorage: {
				getItem: (key: string) => mockStore[key] ?? null,
				setItem: (key: string, value: string) => {
					mockStore[key] = value;
				},
				removeItem: (key: string) => {
					delete mockStore[key];
				},
				get length() {
					return Object.keys(mockStore).length;
				},
				key: (i: number) => Object.keys(mockStore)[i] ?? null
			},
			sessionStorage: {
				getItem: () => null,
				setItem: () => {},
				removeItem: () => {},
				length: 0,
				key: () => null
			}
		};
	});

	it('забезпечує наявність обовʼязкового префікса проєкту', () => {
		expect(STORAGE_PREFIX).toBe(
			import.meta.env.DEV ? 'islandsofnonsense-dev_' : 'islandsofnonsense_'
		);
	});

	it('зберігає та отримує строкові значення через префікс', () => {
		safeStorage.set('test_key', 'test_value');
		expect(mockStore[STORAGE_PREFIX + 'test_key']).toBe('test_value');
		expect(safeStorage.get('test_key')).toBe('test_value');
	});

	it('зберігає та отримує типізовані JSON-структури з фолбеком', () => {
		interface UserSettings {
			volume: number;
			sound: boolean;
		}

		const fallback: UserSettings = { volume: 0.5, sound: true };
		expect(safeStorage.getJSON('settings', fallback)).toEqual(fallback);

		const updated: UserSettings = { volume: 0.8, sound: false };
		safeStorage.setJSON('settings', updated);
		expect(safeStorage.getJSON('settings', fallback)).toEqual(updated);
		safeStorage.set('invalid_settings', '{"volume":"loud","sound":true}');
		expect(safeStorage.getJSON('invalid_settings', fallback)).toEqual({
			volume: 'loud',
			sound: true
		});
	});

	it('не віддає значення іншого виду, ніж фолбек', () => {
		for (const damaged of ['null', '[]', '"text"', '7']) {
			safeStorage.set('damaged', damaged);
			expect(safeStorage.getJSON('damaged', { volume: 1 })).toEqual({ volume: 1 });
		}
		safeStorage.set('damaged', '{}');
		expect(safeStorage.getJSON('damaged', ['a'])).toEqual(['a']);
		expect(safeStorage.getJSON('damaged', true)).toBe(true);
		expect(safeStorage.getJSON('damaged', null)).toEqual({});
	});

	it('видаляє ключ за вимогою', () => {
		safeStorage.set('temp', '123');
		expect(safeStorage.get('temp')).toBe('123');
		safeStorage.remove('temp');
		expect(safeStorage.get('temp')).toBeNull();
	});

	it('clear очищує тільки власні ключі префікса', () => {
		mockStore['foreign_key'] = 'preserve_me';
		safeStorage.set('my_key', 'delete_me');
		safeStorage.clear();
		expect(mockStore['foreign_key']).toBe('preserve_me');
		expect(mockStore[STORAGE_PREFIX + 'my_key']).toBeUndefined();
	});

	it('copies legacy castlefight keys without deleting or overwriting data', () => {
		mockStore['castlefight_settings_lang'] = 'uk';
		mockStore[`${STORAGE_PREFIX}settings_lang`] = 'en';
		mockStore['neighbor_settings_lang'] = 'de';

		migrateLegacyKeys();

		expect(mockStore[`${STORAGE_PREFIX}settings_lang`]).toBe('en');
		expect(mockStore['castlefight_settings_lang']).toBe('uk');
		expect(mockStore['neighbor_settings_lang']).toBe('de');

		mockStore['castlefight_settings_lang'] = 'fr';
		migrateLegacyKeys();
		expect(mockStore[`${STORAGE_PREFIX}settings_lang`]).toBe('en');
		expect(mockStore['castlefight_settings_lang']).toBe('fr');
	});

	it('does not access browser storage during SSR', () => {
		(globalThis as unknown as { window: undefined }).window = undefined;

		expect(safeStorage.get('key')).toBeNull();
		expect(safeStorage.set('key', 'value')).toBe(false);
	});

	it('returns false when the browser blocks storage access', () => {
		Object.defineProperty(window, 'localStorage', {
			configurable: true,
			get() {
				throw new DOMException('denied', 'SecurityError');
			}
		});

		expect(safeStorage.get('key')).toBeNull();
		expect(safeStorage.set('key', 'value')).toBe(false);
	});
});
