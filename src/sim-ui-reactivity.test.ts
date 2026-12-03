import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

function getSvelteFiles(dir: string, out: string[] = []): string[] {
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) {
			getSvelteFiles(full, out);
		} else if (entry.endsWith('.svelte')) {
			out.push(full);
		}
	}
	return out;
}

function extractScriptContent(source: string): string {
	const match = source.match(/<script\b[^>]*>([\s\S]*?)<\/script>/);
	return match ? match[1] : '';
}

function extractPropsBlock(script: string): string {
	const idx = script.indexOf('$props(');
	if (idx === -1) return '';
	// Walk backwards from `$props(` to find the destructured `let { ... }`
	const before = script.slice(0, idx);
	const letIdx = before.lastIndexOf('let ');
	const constIdx = before.lastIndexOf('const ');
	const startIdx = Math.max(letIdx, constIdx);
	if (startIdx === -1) return '';
	return script.slice(startIdx, idx);
}

function hasProp(propsBlock: string, propName: string): boolean {
	return new RegExp(`\\b${propName}\\b`).test(propsBlock);
}

/**
 * Extracts all balanced `$derived(...)` and `$derived.by(...)` call bodies from a script.
 */
function extractDerivedBlocks(script: string): { line: number; body: string }[] {
	const results: { line: number; body: string }[] = [];
	const regex = /\$derived(?:\.by)?(?:<[^>]+>)?\s*\(/g;
	let match: RegExpExecArray | null;

	while ((match = regex.exec(script)) !== null) {
		const openParenIdx = match.index + match[0].length - 1;
		let depth = 1;
		let i = openParenIdx + 1;
		let inSingle = false;
		let inDouble = false;
		let inTemplate = false;
		let inLineComment = false;
		let inBlockComment = false;

		while (i < script.length && depth > 0) {
			const ch = script[i];
			const next = script[i + 1];
			const prev = script[i - 1];

			if (inLineComment) {
				if (ch === '\n') inLineComment = false;
			} else if (inBlockComment) {
				if (prev === '*' && ch === '/') inBlockComment = false;
			} else if (inSingle) {
				if (ch === "'" && prev !== '\\') inSingle = false;
			} else if (inDouble) {
				if (ch === '"' && prev !== '\\') inDouble = false;
			} else if (inTemplate) {
				if (ch === '`' && prev !== '\\') inTemplate = false;
			} else {
				if (ch === '/' && next === '/') {
					inLineComment = true;
					i++;
				} else if (ch === '/' && next === '*') {
					inBlockComment = true;
					i++;
				} else if (ch === "'") {
					inSingle = true;
				} else if (ch === '"') {
					inDouble = true;
				} else if (ch === '`') {
					inTemplate = true;
				} else if (ch === '(') {
					depth++;
				} else if (ch === ')') {
					depth--;
				}
			}
			i++;
		}

		const body = script.slice(openParenIdx + 1, i - 1);
		const line = script.slice(0, match.index).split('\n').length;
		results.push({ line, body });
	}

	return results;
}

/**
 * Extracts all `<ComponentName ...>` opening tag attribute blocks from a Svelte template.
 */
function extractComponentUsages(
	source: string,
	componentName: string
): { line: number; attrs: string }[] {
	const results: { line: number; attrs: string }[] = [];
	const regex = new RegExp(`<${componentName}(?=[\\s/>])`, 'g');
	let match: RegExpExecArray | null;

	while ((match = regex.exec(source)) !== null) {
		let i = match.index + match[0].length;
		let braceDepth = 0;
		let inSingle = false;
		let inDouble = false;

		while (i < source.length) {
			const ch = source[i];
			const prev = source[i - 1];

			if (inSingle) {
				if (ch === "'" && prev !== '\\') inSingle = false;
			} else if (inDouble) {
				if (ch === '"' && prev !== '\\') inDouble = false;
			} else {
				if (ch === "'") inSingle = true;
				else if (ch === '"') inDouble = true;
				else if (ch === '{') braceDepth++;
				else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
				else if (ch === '>' && braceDepth === 0) {
					break;
				}
			}
			i++;
		}

		const attrs = source.slice(match.index, i + 1);
		const line = source.slice(0, match.index).split('\n').length;
		results.push({ line, attrs });
	}

	return results;
}

describe('Simulation -> Svelte 5 UI Reactivity Invariants', () => {
	const svelteFiles = getSvelteFiles('src');
	const fileMeta = svelteFiles.map((file) => {
		const content = readFileSync(file, 'utf8');
		const script = extractScriptContent(content);
		const propsBlock = extractPropsBlock(script);
		const componentName = basename(file, '.svelte');
		return {
			file: relative(process.cwd(), file).replace(/\\/g, '/'),
			componentName,
			content,
			script,
			propsBlock,
			hasSimProp: hasProp(propsBlock, 'sim'),
			hasUiTickProp: hasProp(propsBlock, 'uiTick')
		};
	});

	it('every Svelte component accepting `sim` and using `$derived` also accepts `uiTick`', () => {
		const violations: string[] = [];

		for (const meta of fileMeta) {
			if (!meta.hasSimProp) continue;
			const usesDerived = /\$derived(?:\.by)?\b/.test(meta.script);
			if (usesDerived && !meta.hasUiTickProp) {
				violations.push(`${meta.file} accepts \`sim\` and uses \`$derived\` without \`uiTick\``);
			}
		}

		expect(violations).toEqual([]);
	});

	it('every parent rendering a component with `uiTick` prop passes `uiTick`', () => {
		const uiTickComponents = fileMeta.filter((m) => m.hasUiTickProp);
		const violations: string[] = [];

		for (const parent of fileMeta) {
			for (const child of uiTickComponents) {
				if (parent.file === child.file) continue;
				const usages = extractComponentUsages(parent.content, child.componentName);
				for (const usage of usages) {
					const passesUiTick = /\buiTick\b/.test(usage.attrs);
					if (!passesUiTick) {
						violations.push(
							`${parent.file}:${usage.line} renders <${child.componentName}> without passing \`uiTick\``
						);
					}
				}
			}
		}

		expect(violations).toEqual([]);
	});

	it('every `$derived` reading mutable `sim` or `player` fields depends on `uiTick` (or shallow-copied state)', () => {
		// Mutable references from Simulation class that are NOT deeply reactive in Svelte 5
		const mutableSimRefPattern =
			/\b(?:sim|_sim|player|activePlayer|localPlayer|controlledPlayer|westCastle|eastCastle|placedBuilding|selectedUnit|selectedCastle|worker)\.(?!team\b|slot\b|id\b)/;

		// Variables that are explicitly shallow-copied on uiTick (so their own reference changes on tick)
		const shallowCopiedPattern = /\b(?:player|worker|placedBuilding|selectedUnit|selectedCastle)\b/;

		const violations: string[] = [];

		for (const meta of fileMeta) {
			if (!meta.hasUiTickProp) continue;

			// Detect which local variables are shallow-copied on `uiTick`
			const shallowCopiedVars = new Set<string>();
			for (const match of meta.script.matchAll(
				/(?:let|const)\s+(\w+)\s*=\s*\$derived(?:\.by)?\([^;]*\{[^}]*\.\.\./g
			)) {
				if (match[0].includes('uiTick')) {
					shallowCopiedVars.add(match[1]);
				}
			}

			const derivedBlocks = extractDerivedBlocks(meta.script);
			for (const block of derivedBlocks) {
				if (!mutableSimRefPattern.test(block.body)) continue;
				if (/\b(?:uiTick|_uiTick)\b/.test(block.body)) continue;

				// Check if it ONLY accesses a variable that was shallow-copied on uiTick
				const accessedShallow = [...block.body.matchAll(new RegExp(shallowCopiedPattern, 'g'))].map(
					(m) => m[0]
				);
				const onlyUsesShallowCopied =
					accessedShallow.length > 0 &&
					accessedShallow.every((v) => shallowCopiedVars.has(v)) &&
					!/\b(?:sim|_sim|activePlayer|localPlayer|controlledPlayer|westCastle|eastCastle)\./.test(
						block.body
					);

				if (!onlyUsesShallowCopied) {
					violations.push(
						`${meta.file}:${block.line} has $derived reading mutable simulation/player state without \`uiTick\`: ${block.body.replace(/\s+/g, ' ').slice(0, 120)}`
					);
				}
			}
		}

		expect(violations).toEqual([]);
	});
});
