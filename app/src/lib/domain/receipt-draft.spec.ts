import { describe, expect, it } from 'vitest';
import { emptyFacts } from './invoice';
import {
	canonicalAmounts,
	initialFields,
	invoiceKey,
	readFields,
	readSuggestion,
	suggestedCategory,
	validDraft
} from './receipt-draft';

describe('receipt drafts', () => {
	const facts = { ...emptyFacts('Scan'), supplier: 'Erde GmbH', number: 'E-1', total: '100,00' };
	const fields = initialFields(facts);

	it('canonicalizes DATEV amounts without corrupting partial input', () => {
		expect(canonicalAmounts({ ...fields, total: '?' }, 'datev').total).toBe('?');
		expect(canonicalAmounts({ ...fields, total: '9900' }, 'datev').total).toBe('99,00');
		expect(invoiceKey({ supplier: 'Erde GmbH', number: 'E-1' })).toBe('["erdegmbh","e1"]');
		expect(invoiceKey({ ...facts, number: '' })).toBeNull();
	});

	it('rejects malformed fields at form boundaries and discards untrusted suggestions', () => {
		expect(readFields(fields)).toEqual(fields);
		expect(readFields({ ...fields, number: 'A'.repeat(101) })).toBeUndefined();
		expect(readFields({ ...fields, propertyId: null })).toBeUndefined();
		expect(readFields({ ...fields, allocable: 'true' })).toBeUndefined();
		expect(readFields({ ...fields, description: 'x'.repeat(201) })).toBeUndefined();

		for (const patch of [
			{ date: 42 },
			{ source: 'unknown' },
			{ description: 'x'.repeat(201) },
			{ number: 'X'.repeat(101) },
			{ supplier: 'X'.repeat(201) }
		]) {
			expect(readSuggestion({ ...facts, ...patch })).toEqual(emptyFacts());
		}

		const draft = { facts, fields, hints: [], revision: '1' };
		expect(validDraft(JSON.stringify(draft))).toBe(true);
		expect(validDraft(JSON.stringify(draft).padEnd(64001))).toBe(false);
		expect(validDraft(JSON.stringify({ ...draft, fields: { ...fields, allocable: 'yes' } }))).toBe(
			false
		);
		expect(suggestedCategory('Gartenpflege')).toBe(10);
		expect(suggestedCategory('Heizung und Warmwasser')).toBeUndefined();
	});
});
