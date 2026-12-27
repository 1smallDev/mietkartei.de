import { expect, test } from '@playwright/test';
import { invoiceFixture } from '../src/lib/domain/invoice-fixture';

test('uploads an XML invoice into the receipt inbox and accepts it as a cost item', async ({
	page
}) => {
	await page.goto('/betriebskosten/belege/eingang');
	await expect(page.getByRole('heading', { name: 'Belegeingang' })).toBeVisible();

	const fileInput = page.locator('input[type="file"][multiple]');
	await expect(fileInput).toBeEnabled();
	await fileInput.setInputFiles({
		name: 'garten.xml',
		mimeType: 'application/xml',
		buffer: Buffer.from(invoiceFixture('03', 'Gartenbau Test GmbH'))
	});

	await expect(page.getByRole('status')).toContainText('1 Datei zur Prüfung gespeichert');
	await expect(page.getByLabel('Lieferant')).toHaveValue('Gartenbau Test GmbH');
	await page.getByLabel('Objekt').selectOption({ index: 1 });
	await page.getByRole('button', { name: 'Als Beleg übernehmen' }).click();

	await expect(page.getByText('Keine offenen Rechnungen')).toBeVisible();
});
