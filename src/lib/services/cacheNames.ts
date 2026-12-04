export const cacheName = (prefix: string, version: string): string => `${prefix}cache-${version}`;

export function staleOwnCaches(
	names: readonly string[],
	prefix: string,
	current: string
): string[] {
	return names.filter((name) => name.startsWith(cacheName(prefix, '')) && name !== current);
}
