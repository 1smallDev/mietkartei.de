import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect } from '../../app/node_modules/@playwright/test/index.mjs';

const stage = new URL('../app/build/offline/server/', import.meta.url);
const legacyStage = process.env.MIETKARTEI_LEGACY_STAGE;
const data = await mkdtemp(join(tmpdir(), 'mietkartei-offline-'));
const reservation = createServer().listen(0, '127.0.0.1');
await once(reservation, 'listening');
const port = reservation.address().port;
await new Promise((resolve) => reservation.close(resolve));
const origin = `http://localhost:${port}`;
const token = randomBytes(32).toString('hex');
const cookie = `mietkartei_device=${token}`;
let server;
let browser;

async function start(serverStage = stage) {
	server = spawn(process.execPath, ['standalone.mjs'], {
		cwd: serverStage,
		env: { ...process.env, PORT: String(port), MIETKARTEI_DEVICE_TOKEN: token,
			DATABASE_PATH: join(data, 'mietkartei.db'), DATA_DIR: join(data, 'documents') },
		stdio: ['pipe', 'ignore', 'inherit']
	});
	for (let attempt = 0; attempt < 75; attempt++) {
		if (server.exitCode !== null) throw new Error('The local server exited');
		try {
			const ready = await fetch(origin + '/__android_ready', { headers: { cookie } });
			if (ready.status === 204) return;
		} catch { /* The server has not bound the port yet. */ }
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error('The local server did not start');
}

async function stop() {
	if (server?.exitCode === null) {
		const finished = once(server, 'exit');
		server.stdin.end();
		await finished;
	}
}

try {
	await start(legacyStage ?? stage);
	assert.equal((await fetch(origin + '/objekte')).status, 403);
	browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
	const context = await browser.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'block' });
	await context.route('**/*', (route) =>
		route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
	await context.addCookies([{ name: 'mietkartei_device', value: token, url: origin,
		httpOnly: true, sameSite: 'Strict' }]);
	const page = await context.newPage();

	if (legacyStage) {
		await page.goto(origin);
		await expect(page).toHaveURL(/\/registrieren$/);
		await page.getByLabel('E-Mail-Adresse').fill('offline@example.org');
		await page.getByLabel('Passwort').fill('Beispielpasswort-für-lokalen-Test');
		await page.getByRole('button', { name: 'Konto anlegen' }).click();
	} else {
		const initial = await Promise.all([
			context.request.get(origin + '/objekte'),
			context.request.get(origin + '/mieter')
		]);
		for (const result of initial) assert.equal(result.status(), 200);
		await page.goto(origin + '/anmelden');
	}
	await expect(page).toHaveURL(/\/aufgaben$/);
	await page.getByRole('button', { name: 'Menü öffnen' }).click();
	await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible();

	await page.goto(origin + '/objekte/neu');
	await page.getByLabel('Bezeichnung').fill('Offline-Testhaus');
	await page.getByLabel('Straße und Hausnummer').fill('Lindenstraße 4');
	await page.getByLabel('Postleitzahl').fill('10115');
	await page.getByLabel('Ort').fill('Berlin');
	await page.getByRole('button', { name: 'Objekt anlegen' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Offline-Testhaus');
	const property = page.url();

	await page.getByRole('link', { name: 'Einheit anlegen' }).click();
	await page.getByLabel('Bezeichnung').fill('Wohnung EG');
	await page.getByLabel('Art').selectOption({ label: 'Wohnung' });
	await page.getByLabel('Fläche in m² (optional)', { exact: true }).fill('72,5');
	await page.getByRole('button', { name: 'Einheit anlegen' }).click();
	const unit = page.getByRole('list', { name: 'Einheiten' });
	await expect(unit).toContainText('72,5 m²');

	await unit.getByRole('link', { name: 'Mietvertrag anlegen' }).click();
	const tenant = page.getByRole('combobox', { name: 'Mieter', exact: true });
	await tenant.fill('Lena Lokal');
	await page.getByRole('option', { name: '„Lena Lokal“ als neuen Mieter anlegen' }).click();
	await page.getByLabel('Beginn', { exact: true }).fill('2025-01-01');
	await page.locator('input[name="baseRent"]').fill('600,00');
	await page.locator('input[name="operatingCostPrepayment"]').fill('150,00');
	await page.getByRole('button', { name: 'Mietvertrag anlegen' }).click();
	await expect(page).toHaveURL(/\/vertraege\/(?!neu)[^/?]+$/);
	await expect(page.getByLabel('Aktuelle Miete')).toContainText(/750,00\s*€/);
	const lease = page.url();

	await page.goto(origin + '/betriebskosten');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Betriebskosten');
	await page.goto(origin + '/betriebskosten/belege/neu?property=' + property.split('/').pop());
	await page.getByLabel('Kostenart').selectOption({ label: '1 Grundsteuer' });
	await page.getByLabel('Beschreibung').fill('Grundsteuer 2025');
	await page.getByLabel('Rechnungsdatum').fill('2025-01-15');
	await page.getByLabel('Betrag in €', { exact: true }).fill('900,00');
	await page.getByLabel('Zeitraum von').fill('2025-01-01');
	await page.getByLabel('Zeitraum bis').fill('2025-12-31');
	await page.getByRole('button', { name: 'Speichern', exact: true }).click();
	await expect(page).toHaveURL(/\/betriebskosten\/belege\/[0-9a-f-]{36}$/);

	await page.goto(origin + '/betriebskosten');
	await page.getByRole('link', { name: 'Abrechnung erstellen' }).click();
	await page.getByLabel('Objekt').selectOption({ label: 'Offline-Testhaus' });
	await page.getByLabel('Zeitraum von').fill('2025-01-01');
	await page.getByLabel('Zeitraum bis').fill('2025-12-31');
	await page.getByRole('button', { name: 'Entwurf erstellen' }).click();
	await expect(page).toHaveURL(/\/betriebskosten\/abrechnungen\/[0-9a-f-]{36}$/);

	await expect(page.getByRole('main')).toContainText(/900,00\s*€/);

	const backup = await context.request.get(origin + '/einstellungen/export/herunterladen');
	assert.equal(backup.status(), 200);
	assert.equal(backup.headers()['content-type'], 'application/zip');
	assert.equal((await backup.body()).subarray(0, 4).toString('hex'), '504b0304');

	await stop();
	await context.clearCookies({ name: 'session' });
	await start();
	await page.goto(property);
	await expect(page.getByRole('list', { name: 'Einheiten' })).toContainText('Wohnung EG');
	await page.goto(lease);
	await expect(page.getByLabel('Aktuelle Miete')).toContainText(/750,00\s*€/);
	if (process.env.MIETKARTEI_SMOKE_SCREENSHOT) {
		await page.screenshot({ path: process.env.MIETKARTEI_SMOKE_SCREENSHOT });
	}
	console.log('Local access guard, passwordless startup, property, unit, tenant, lease, rent, draft statement, backup and restart verified.');
} finally {
	await browser?.close();
	await stop();
	await rm(data, { force: true, recursive: true });
}
