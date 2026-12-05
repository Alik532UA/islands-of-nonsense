import { randomInt } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

function argValue(name, fallback) {
	const arg = process.argv.find((value) => value.startsWith(`--${name}=`));
	return arg ? arg.slice(name.length + 3) : fallback;
}

const baseUrl = argValue('base-url', 'http://localhost:5174').replace(/\/$/, '');
const iterations = Math.max(1, Math.trunc(Number(argValue('iterations', '1')) || 1));
const iterationStart = Math.max(1, Math.trunc(Number(argValue('start', '1')) || 1));
const count = Math.max(1, Math.min(30, Math.trunc(Number(argValue('count', '15')) || 15)));
const seed = Math.abs(Math.trunc(Number(argValue('seed', String(randomInt(1, 2_000_000_000))))));
const requestedId = argValue('id', '');
const sequential = process.argv.includes('--sequential');
const reviewFile = argValue('review-file', '');
const outputRoot = path.resolve('test-results', 'silhouette-review');

await mkdir(outputRoot, { recursive: true });
const browser = await chromium.launch({ headless: true });

try {
	const page = await browser.newPage({
		viewport: { width: 1680, height: 1050 },
		deviceScaleFactor: 1
	});

	for (let offset = 0; offset < iterations; offset += 1) {
		const iteration = iterationStart + offset;
		const iterationSeed = seed + iteration * 1009;
		const directory = path.join(outputRoot, `iteration-${String(iteration).padStart(2, '0')}`);
		await mkdir(directory, { recursive: true });

		const reviewUrl = new URL('/unit-silhouette-review', baseUrl);
		reviewUrl.searchParams.set('seed', String(iterationSeed));
		reviewUrl.searchParams.set('count', String(count));
		if (requestedId) reviewUrl.searchParams.set('id', requestedId);
		if (sequential) reviewUrl.searchParams.set('offset', String(offset * count));
		await page.goto(reviewUrl.toString(), { waitUntil: 'networkidle' });
		await page.getByTestId('silhouette-review-ready').waitFor();

		const cards = page.getByTestId('silhouette-review-unit-card');
		const cardCount = await cards.count();
		const units = [];

		await page.getByTestId('silhouette-review-sheet').screenshot({
			path: path.join(directory, 'contact-sheet.png'),
			animations: 'disabled'
		});

		for (let index = 0; index < cardCount; index += 1) {
			const card = cards.nth(index);
			const unitId = await card.getAttribute('data-unit-id');
			const name = await card.getAttribute('data-unit-name');
			const kind = await card.getAttribute('data-silhouette-kind');
			const filename = `${String(index + 1).padStart(2, '0')}-${unitId}.png`;
			await card.screenshot({
				path: path.join(directory, filename),
				animations: 'disabled'
			});
			units.push({ index: index + 1, id: unitId, name, kind, screenshot: filename });
		}

		let review = null;
		if (reviewFile) {
			review = JSON.parse(await readFile(path.resolve(reviewFile), 'utf8'));
		}
		const manifest = {
			iteration,
			seed: iterationSeed,
			count: cardCount,
			contactSheet: 'contact-sheet.png',
			units,
			review
		};
		await writeFile(
			path.join(directory, 'manifest.json'),
			`${JSON.stringify(manifest, null, 2)}\n`,
			'utf8'
		);
		console.log(
			`iteration ${iteration}: ${cardCount} screenshots -> ${path.relative(process.cwd(), directory)}`
		);
	}
} finally {
	await browser.close();
}
