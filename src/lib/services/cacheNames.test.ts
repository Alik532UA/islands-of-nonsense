import { describe, expect, it } from 'vitest';
import { cacheName, staleOwnCaches } from './cacheNames';

describe('service worker cache namespace', () => {
	it('cleans only stale versions of this app cache', () => {
		const prefix = 'islandsofnonsense_';
		const current = cacheName(prefix, '1.2.0');

		expect(
			staleOwnCaches(
				[
					current,
					cacheName(prefix, '1.1.0'),
					'islandsofnonsense_images',
					'islandsofnonsense-dev_cache-1.0.0',
					'neighbor_cache-1.0.0'
				],
				prefix,
				current
			)
		).toEqual([cacheName(prefix, '1.1.0')]);
	});
});
