import { resolve } from '$app/paths';
import { dev } from '$app/env';
import { logService } from './logService.svelte';

const versionUrl = resolve('/_app/version.json');

export async function fetchServedVersion(signal?: AbortSignal): Promise<string | null> {
	// У режимі розробки Vite не генерує статичний _app/version.json
	if (dev) return null;

	try {
		const url = `${versionUrl}?t=${Date.now()}`;
		const res = await fetch(url, {
			cache: 'no-store',
			signal
		});
		if (!res.ok) {
			logService.warn('version', `Served version returned ${res.status}`);
			return null;
		}
		const data = (await res.json()) as { version?: string };
		if (typeof data?.version !== 'string') {
			logService.error('version', 'Invalid version payload from server', data);
			return null;
		}
		return data.version;
	} catch (error) {
		if (signal?.aborted) return null;
		logService.warn('version', 'Failed to fetch served version', error);
		return null;
	}
}
