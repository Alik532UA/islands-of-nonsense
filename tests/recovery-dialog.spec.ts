import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createServer, type ViteDevServer } from 'vite';
import { resolve } from 'node:path';

test.describe('Recovery dialog', () => {
	let server: ViteDevServer;
	let url: string;

	test.beforeAll(async () => {
		server = await createServer({
			configFile: false,
			plugins: [svelte({ configFile: false })],
			resolve: { alias: { $lib: resolve('src/lib') } },
			server: { host: '127.0.0.1', port: 0 },
			logLevel: 'error'
		});
		await server.listen();
		const address = server.httpServer?.address();
		if (!address || typeof address === 'string') throw new Error('Fixture server did not start');
		url = `http://127.0.0.1:${address.port}/tests/fixtures/recovery-dialog.html`;
	});

	test.afterAll(async () => {
		await server?.close();
	});

	test('traps and restores focus, displays progress, and handles Escape', async ({ page }) => {
		await page.goto(url);
		const open = page.getByRole('button', { name: 'Open' });
		await open.click();
		const dialog = page.getByRole('dialog');
		await expect(dialog).toBeVisible();
		await expect(dialog.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
		await expect(dialog.getByRole('button', { name: 'Повторити синхронізацію' })).toBeDisabled();
		const copy = dialog.getByRole('button', { name: /копіювати/i });
		const leave = dialog.getByRole('button', { name: 'Вийти з матчу' });
		await expect(copy).toBeFocused();
		await page.keyboard.press('Shift+Tab');
		await expect(leave).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(copy).toBeFocused();
		const results = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
		expect(results.violations).toEqual([]);
		await page.keyboard.press('Escape');
		await expect(dialog).not.toBeVisible();
		await expect(open).toBeFocused();
		await expect(page.locator('output')).toHaveText('leave');
	});

	test('blocks retry while a participant is offline, then permits it after reconnect', async ({
		page
	}) => {
		await page.goto(url);
		await page.getByRole('button', { name: 'Fail offline' }).click();
		await page.getByRole('button', { name: 'Open' }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByRole('status')).toContainText('Peer');
		await expect(dialog.locator('#desync-retry-cooldown')).toContainText('3 с');
		const retry = dialog.getByRole('button', { name: 'Повторити синхронізацію' });
		await expect(retry).toBeDisabled();
		await page.getByRole('button', { name: 'Reconnect' }).click();
		await expect(dialog.locator('#desync-retry-cooldown')).not.toBeVisible();
		await expect(retry).toBeEnabled();
		await retry.click();
		await expect(page.locator('output')).toHaveText('retry');
	});
});
