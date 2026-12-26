import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoiceFixture } from '#lib/domain/invoice-fixture.ts';
import type { Draft } from '#lib/domain/receipt-draft.ts';
import type { Database } from '#lib/server/db/index.ts';
import { getDocument } from '#lib/server/documents.ts';
import { ensureDefaults } from '#lib/server/operating-costs.ts';
import { memoryStorage, outcome, routeEvent, seedUnit, testDatabase } from '#lib/server/testing.ts';
import { actions, load } from './+page.server';

const storage = vi.hoisted(() => ({
	current: undefined as unknown as ReturnType<typeof memoryStorage>
}));
vi.mock('#lib/server/storage/index.ts', async (original) => ({
	...(await original<typeof import('#lib/server/storage/index.ts')>()),
	getStorage: async () => storage.current
}));

let db: Database;

beforeEach(async () => {
	storage.current = memoryStorage();
	db = await testDatabase();
	await seedUnit(db, 'a');
	await ensureDefaults(db, 'a');
});

describe('receipt inbox route actions', () => {
	it('uploads an XML invoice, loads the queue, saves edits and accepts once', async () => {
		const upload = await outcome(() =>
			actions.upload(
				routeEvent(db, {
					form: {
						file: new File([invoiceFixture()], 'rechnung.xml', { type: 'application/xml' })
					}
				})
			)
		);
		expect(upload).toMatchObject({ data: { notice: 'Zur Prüfung gespeichert.' } });
		const id = (upload as { data: { id: string } }).data.id;

		const loaded = (await load(routeEvent(db) as never)) as {
			queue: { id: string }[];
			current: { id: string; revision: string; fields: Draft['fields'] };
		};
		expect(loaded.queue.map((q) => q.id)).toEqual([id]);

		const updated = { ...loaded.current.fields, description: 'Gartenarbeit Frühjahr' };
		const saved = await outcome(() =>
			actions.review(
				routeEvent(db, {
					form: {
						id,
						revision: loaded.current.revision,
						decision: 'save',
						fields: JSON.stringify(updated)
					}
				})
			)
		);
		expect(saved).toMatchObject({ data: { notice: 'Entwurf gespeichert.' } });

		const doc = await getDocument(db, 'a', id);
		const draft = JSON.parse(doc!.receiptDraft!) as Draft;
		const checked = await outcome(() =>
			actions.check(
				routeEvent(db, {
					form: { id, fields: JSON.stringify(draft.fields) }
				})
			)
		);
		expect(checked).toMatchObject({ data: { warnings: [] } });

		const accepted = await outcome(() =>
			actions.review(
				routeEvent(db, {
					form: {
						id,
						revision: draft.revision,
						decision: 'accept',
						fields: JSON.stringify(draft.fields)
					}
				})
			)
		);
		expect(accepted).toMatchObject({ data: { notice: 'Beleg übernommen.' } });
	});
});
