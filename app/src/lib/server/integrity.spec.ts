import { describe, expect, it } from 'vitest';
import { associationStatements, expenses, taxSelfUse, taxYears } from './db/schema';
import { integrityProblems } from './integrity';
import { seedUnit, testDatabase } from './testing';

describe('integrityProblems tax allocation checks', () => {
	it('accepts valid private-use, § 82b spread, and rental-share rows', async () => {
		const db = await testDatabase();
		const { propertyId, unitId } = await seedUnit(db, 'a');
		await db.insert(taxSelfUse).values({
			accountId: 'a',
			unitId,
			startDate: '2025-01-01',
			endDate: '2025-06-30'
		});
		await db.insert(expenses).values({
			accountId: 'a',
			propertyId,
			date: '2025-03-01',
			amount: 500000,
			category: 'maintenance',
			description: 'Dach',
			taxRentalShare: 80,
			maintenanceYears: 4,
			maintenanceEndYear: 2027
		});
		await db.insert(associationStatements).values({
			accountId: 'a',
			propertyId,
			periodStart: '2025-01-01',
			periodEnd: '2025-12-31',
			allocableCosts: 0,
			nonAllocableCosts: 0,
			reserveContribution: 0,
			reserveWithdrawal: 200000,
			feesDue: 0,
			taxRentalShare: 100,
			maintenanceYears: 3,
			maintenanceEndYear: 2026
		});
		await db.insert(taxYears).values({
			accountId: 'a',
			propertyId,
			year: 2025,
			rentalShare: 75
		});
		expect(await integrityProblems(db)).toEqual([]);
	});

	it('flags invalid private-use date ranges, § 82b invariants, and rental_share bounds', async () => {
		const db = await testDatabase();
		const { propertyId, unitId } = await seedUnit(db, 'a');
		await db.insert(taxSelfUse).values({
			accountId: 'a',
			unitId,
			startDate: '2025-08-01',
			endDate: '2025-07-01'
		});
		await db.insert(expenses).values([
			{
				accountId: 'a',
				propertyId,
				date: '2025-03-01',
				amount: 50000,
				category: 'operating_costs',
				description: 'Wrong category',
				taxRentalShare: 0,
				maintenanceYears: 3,
				maintenanceEndYear: 2027
			},
			{
				accountId: 'a',
				propertyId,
				date: '2025-03-02',
				amount: 10000,
				category: 'other',
				description: 'Share out of range',
				taxRentalShare: 120
			}
		]);
		await db.insert(associationStatements).values({
			accountId: 'a',
			propertyId,
			periodStart: '2025-01-01',
			periodEnd: '2025-12-31',
			allocableCosts: 0,
			nonAllocableCosts: 0,
			reserveContribution: 0,
			reserveWithdrawal: 0,
			feesDue: 0,
			taxRentalShare: -5,
			maintenanceYears: 2,
			maintenanceEndYear: 2024
		});
		await db.insert(taxYears).values({
			accountId: 'a',
			propertyId,
			year: 2025,
			rentalShare: 101
		});
		const problems = await integrityProblems(db);
		expect(problems).toEqual(
			expect.arrayContaining([
				expect.stringContaining('private-use periods end before they start'),
				expect.stringContaining('expenses have an invalid § 82b end year'),
				expect.stringContaining('expenses spread a non-spreadable or zero-share cost'),
				expect.stringContaining('expenses have a rental share outside 0..100'),
				expect.stringContaining('association statements have an invalid § 82b end year'),
				expect.stringContaining(
					'association statements spread a non-positive or zero-share withdrawal'
				),
				expect.stringContaining('association statements have a rental share outside 0..100'),
				expect.stringContaining('tax years have a rental share outside 0..100')
			])
		);
	});
});
