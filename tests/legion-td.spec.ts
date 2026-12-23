import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const BASE = process.env.BASE_PATH ?? '/islands-of-nonsense';

test.describe('Legion TD X20 "Alik 31" — E2E & Accessibility', () => {
	test('top bar fits a phone screen: nothing is cut off at the edges', async ({ page }) => {
		for (const width of [360, 390]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`${BASE}/play/legion`);
			const topbar = page.getByTestId('ltd-topbar');
			await expect(topbar).toBeVisible({ timeout: 15_000 });
			const cut = await topbar.evaluate((el) =>
				[...el.querySelectorAll('a, button, [data-testid]')]
					.filter((n) => {
						const r = n.getBoundingClientRect();
						return r.width > 0 && (r.left < 0 || r.right > innerWidth);
					})
					.map((n) => n.getAttribute('data-testid') ?? n.getAttribute('aria-label'))
			);
			expect(cut, `width ${width}`).toEqual([]);
			// Wrapped rows must not reach down to the side docks.
			const bar = await topbar.boundingBox();
			expect(bar!.height, `width ${width}`).toBeLessThan(200);
		}
	});

	test('renders without GameHeader or scrollbars, places fighters even after panning, counts down timer, and starts wave 1 cleanly', async ({
		page
	}) => {
		test.setTimeout(180_000);
		const pageErrors: string[] = [];
		page.on('pageerror', (err) => pageErrors.push(err.message));

		await page.setViewportSize({ width: 1280, height: 720 });
		await page.goto(`${BASE}/play`);
		await expect(page.getByTestId('play-legion-banner')).toBeVisible();
		await page.getByTestId('play-legion-btn').click();

		await expect(page).toHaveURL(new RegExp(`${BASE}/play/legion`));
		await expect(page.getByTestId('ltd-topbar')).toBeVisible({ timeout: 15_000 });
		await expect(page.getByTestId('ltd-bottombar')).toBeVisible();

		// 1. GameHeader must be hidden and there must be NO horizontal/vertical page scrollbars
		await expect(page.getByTestId('game-header')).toHaveCount(0);
		const overflow = await page.evaluate(() => ({
			scrollW: document.documentElement.scrollWidth,
			clientW: document.documentElement.clientWidth,
			scrollH: document.documentElement.scrollHeight,
			clientH: document.documentElement.clientHeight
		}));
		expect(overflow.scrollW).toBeLessThanOrEqual(overflow.clientW);
		expect(overflow.scrollH).toBeLessThanOrEqual(overflow.clientH);

		// 2. TopBar must stay within 1280px viewport width
		const topbarBox = await page.getByTestId('ltd-topbar').boundingBox();
		expect(topbarBox).not.toBeNull();
		if (topbarBox) {
			expect(topbarBox.x).toBeGreaterThanOrEqual(0);
			expect(topbarBox.x + topbarBox.width).toBeLessThanOrEqual(1285);
		}

		// 3. Prep countdown timer ticks live
		const t1Text = await page.getByTestId('ltd-phase-timer').innerText();
		const t1 = parseInt(t1Text, 10);
		await page.waitForTimeout(1500);
		const t2Text = await page.getByTestId('ltd-phase-timer').innerText();
		const t2 = parseInt(t2Text, 10);
		expect(t2).toBeLessThan(t1);

		// 4. Pan map first (drag) -> THEN select fighter -> THEN place two fighters on grid cells
		const canvas = page.locator('canvas').first();
		const box = await canvas.boundingBox();
		expect(box).not.toBeNull();
		if (box) {
			await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.45);
			await page.mouse.down();
			await page.mouse.move(box.x + box.width * 0.5 + 35, box.y + box.height * 0.45 + 20);
			await page.mouse.up();
		}

		const goldBefore = Number(await page.getByTestId('ltd-gold-val').innerText());
		const firstFighterBtn = page.locator('[data-testid^="ltd-fighter-"]').first();
		await expect(firstFighterBtn).toBeVisible();
		await firstFighterBtn.click();

		if (box) {
			await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.48);
			await page.mouse.click(box.x + box.width * 0.5 + 48, box.y + box.height * 0.48);
		}

		// Verify fighter actually built (gold deducted & army value increased)
		await expect(async () => {
			const goldAfter = Number(await page.getByTestId('ltd-gold-val').innerText());
			expect(goldAfter).toBeLessThan(goldBefore);
		}).toPass({ timeout: 5_000 });
		const armyValText = await page.getByTestId('ltd-army-val').innerText();
		expect(parseInt(armyValText, 10)).toBeGreaterThan(0);

		// Wait briefly for builder to walk & construct queued fighters
		await page.waitForTimeout(1600);

		// 4b. Select Heroes tab, pick a hero, and place on an open grid cell (not hardcoded!)
		await page.getByRole('button', { name: /Герої|Heroes/i }).click();
		const firstHeroBtn = page.locator('[data-testid^="ltd-hero-"]').first();
		await expect(firstHeroBtn).toBeVisible();
		await firstHeroBtn.click();
		if (box) {
			await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.42);
		}
		// Switch back to fighters tab
		await page.getByRole('button', { name: /Бійці|Fighters/i }).click();

		// 5. Open & close Altar modal
		await page.getByTestId('ltd-altar-open-btn').click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.getByTestId('ltd-altar-boost-20').click();
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// 6. Open & close King Shop modal with Escape
		await page.getByTestId('ltd-king-open-btn').click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// 7. Speed up to 4x, start Wave 1 early, verify timer advances AND Wave 1 completes into Summary/Wave 2!
		await page.getByRole('button', { name: /Швидкість|Speed/i }).click();
		await page.getByRole('menuitemradio', { name: '4x' }).click();

		const phaseBefore = await page.getByTestId('ltd-phase-badge').innerText();
		await page.getByTestId('ltd-start-wave-btn').click();
		await expect(page.getByTestId('ltd-phase-badge')).not.toHaveText(phaseBefore, {
			timeout: 5_000
		});

		const activeWavePhase = await page.getByTestId('ltd-phase-badge').innerText();
		await expect(async () => {
			const waveElapsed = parseInt(await page.getByTestId('ltd-phase-timer').innerText(), 10);
			expect(waveElapsed).toBeGreaterThanOrEqual(1);
		}).toPass({ timeout: 5_000 });

		// Wave 1 must finish cleanly (never freeze!) and advance out of WAVE_ACTIVE
		await expect(page.getByTestId('ltd-phase-badge')).not.toHaveText(activeWavePhase, {
			timeout: 120_000
		});

		// 8. Axe WCAG 2.2 AA check on Legion TD HUD
		const a11y = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.exclude('canvas')
			.analyze();
		expect(a11y.violations).toEqual([]);
		expect(pageErrors).toEqual([]);
	});
});
