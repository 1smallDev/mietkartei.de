import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';

test('a self-hosted owner imports a tagged Paperless PDF only once', async ({ page }) => {
	const route = '/einstellungen/paperless';
	if (process.env.DEPLOY_TARGET === 'cloudflare') {
		// The Worker test server runs as the hosted service.
		expect((await page.request.get(route)).status()).toBe(404);
		return;
	}

	const port = Number(process.env.PAPERLESS_FAKE_PORT || 4301);
	let downloads = 0;
	const fake = createServer((request, response) => {
		const url = new URL(request.url ?? '/', 'http://127.0.0.1');
		if (request.method !== 'GET' || request.headers.authorization !== 'Token example') {
			response.writeHead(403).end();
			return;
		}
		if (url.pathname === '/api/documents/23/download/') {
			downloads++;
			response.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF-1.7\nexample');
			return;
		}
		const results =
			url.pathname === '/api/tags/'
				? [{ id: 7, name: 'Miete' }]
				: url.pathname === '/api/documents/' && url.searchParams.get('tags__id__all') === '7'
					? [{ id: 23, title: 'Mietbeleg', tags: [7] }]
					: [];
		response
			.writeHead(200, { 'content-type': 'application/json' })
			.end(JSON.stringify({ results, next: null }));
	});
	fake.listen(port, '127.0.0.1');
	await once(fake, 'listening');
	try {
		await page.goto(route);
		await page.getByLabel('API-Token').fill('example');
		await page.getByRole('button', { name: 'Verbindung testen und speichern' }).click();
		await expect(page.getByLabel('Paperless-Tag')).toHaveValue('7');
		await expect(page.getByLabel('API-Token')).toHaveValue('');
		const grab = page.getByRole('button', { name: 'Dokumente holen' });
		await grab.click();
		await expect(page.getByText('1 neu übernommen · 0 bereits vorhanden')).toBeVisible();
		await grab.click();
		await expect(page.getByText('0 neu übernommen · 1 bereits vorhanden')).toBeVisible();
		expect(downloads).toBe(1);
		await page.getByRole('button', { name: 'Verbindung trennen' }).click();
		await expect(page.getByText('Die Verbindung wurde getrennt.', { exact: false })).toBeVisible();
		await page.goto('/dokumente?unassigned=1');
		await expect(page.getByText('Mietbeleg.pdf', { exact: true })).toBeVisible();
	} finally {
		fake.close();
	}
});
