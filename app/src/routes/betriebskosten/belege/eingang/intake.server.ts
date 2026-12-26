import { and, eq, isNull, ne } from 'drizzle-orm';
import { storedMimeType } from '#lib/domain/documents.ts';
import { readInvoiceXml } from '#lib/domain/invoice.ts';
import { readSuggestion } from '#lib/domain/receipt-draft.ts';
import { toHex } from '#lib/encoding.ts';
import { documentErrorMessage, documentName } from '#lib/forms/documents.ts';
import type { Database } from '#lib/server/db/index.ts';
import { documents } from '#lib/server/db/schema.ts';
import {
	MAX_DOCUMENT_BYTES,
	openDocument,
	storeDocument,
	unassigned
} from '#lib/server/documents.ts';
import type { AuditContext } from '#lib/server/audit.ts';
import type { Storage } from '#lib/server/storage/index.ts';
import { stale, type Result } from './accept.server';
import { suggest } from './suggest.server';

export async function intake(
	db: Database,
	ctx: AuditContext,
	input: { file?: File; documentId?: string; suggestion?: unknown },
	storage?: Storage
): Promise<Result> {
	const { accountId } = ctx;
	const { file, documentId } = input;
	if (file && file.size > MAX_DOCUMENT_BYTES) return { error: documentErrorMessage('too-large') };
	const existing = documentId
		? await openDocument(db, accountId, documentId, { storage })
		: undefined;
	if (documentId && (!existing || existing.document.receiptDraft)) return { error: stale };
	if (!file && !existing) return { error: 'Bitte wähle eine Datei aus.' };

	const bytes = new Uint8Array(
		existing ? await new Response(existing.body).arrayBuffer() : await file!.arrayBuffer()
	);
	if (!bytes.length) return { error: documentErrorMessage('empty') };
	if (bytes.length > MAX_DOCUMENT_BYTES) return { error: documentErrorMessage('too-large') };

	const name = existing?.document.name ?? documentName(null, file!.name);
	const hash = toHex(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));

	async function duplicate() {
		const [same] = await db
			.select({ id: documents.id, name: documents.name, item: documents.costItemId })
			.from(documents)
			.where(
				and(
					eq(documents.accountId, accountId),
					eq(documents.contentHash, hash),
					documentId ? ne(documents.id, documentId) : undefined
				)
			)
			.limit(1);
		if (!same) return;
		return {
			error: `Diese Datei liegt bereits unter „${same.name}“ vor.`,
			existing: same.item ?? undefined
		};
	}

	const conflict = await duplicate();
	if (conflict) return conflict;

	const mimeType = existing?.contentType ?? file?.type ?? '';
	const xml = /\.xml$/i.test(name) || ['text/xml', 'application/xml'].includes(mimeType);
	let facts = readSuggestion(input.suggestion);
	if (xml) {
		try {
			facts = readInvoiceXml(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
		} catch {
			return { error: 'Die XML-Datei lässt sich nicht als UBL- oder CII-Rechnung lesen.' };
		}
	} else if (
		!['application/pdf', 'image/jpeg', 'image/webp', 'image/png'].includes(
			storedMimeType(mimeType, bytes)
		)
	) {
		return { error: 'Bitte verwende PDF, JPG, PNG, WebP oder Rechnungs-XML.' };
	}

	const draft = await suggest(db, accountId, facts);
	const receiptDraft = JSON.stringify(draft);
	let id: string;
	try {
		if (documentId) {
			const rows = await db
				.update(documents)
				.set({ contentHash: hash, receiptDraft })
				.where(
					and(
						eq(documents.accountId, accountId),
						eq(documents.id, documentId),
						...unassigned,
						eq(documents.sharedWithTenant, false),
						isNull(documents.receiptDraft)
					)
				)
				.returning({ id: documents.id });
			if (!rows.length) return { error: stale };
			id = documentId;
		} else {
			const stored = await storeDocument(
				db,
				ctx,
				{
					name,
					bytes,
					mimeType: xml ? 'application/xml' : mimeType,
					contentHash: hash,
					receiptDraft
				},
				{ storage }
			);
			if (!stored.ok) return { error: documentErrorMessage(stored.reason) };
			id = stored.id;
		}
	} catch (error) {
		const concurrent = await duplicate();
		if (concurrent) return concurrent;
		throw error;
	}
	return { id, notice: 'Zur Prüfung gespeichert.' };
}
