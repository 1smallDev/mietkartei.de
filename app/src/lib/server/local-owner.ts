import { and, asc, eq, sql } from 'drizzle-orm';
import { DEFAULT_ACCOUNT_ID, ensureDefaultAccount } from './accounts';
import type { SessionUser } from './auth';
import type { Database } from './db';
import { runBatch } from './db/batch';
import { memberships, users, type Theme } from './db/schema';

const userFields = {
	id: users.id,
	email: users.email,
	name: users.name,
	accountId: memberships.accountId,
	role: memberships.role,
	amountInput: users.amountInput
};
type Identity = Pick<SessionUser, 'id' | 'accountId'>;
let identity: Promise<Identity> | undefined;

async function provisionOwner(db: Database): Promise<Identity> {
	// Keep the owner and account that held the device's data in Android 2.0.
	const [existing] = await db
		.select({ id: users.id, accountId: memberships.accountId })
		.from(memberships)
		.innerJoin(users, eq(users.id, memberships.userId))
		.where(eq(memberships.role, 'owner'))
		.orderBy(
			sql`case when ${memberships.accountId} = ${DEFAULT_ACCOUNT_ID} then 0 else 1 end`,
			asc(memberships.accountId),
			asc(users.id)
		)
		.limit(1);
	if (existing) return existing;

	const accountId = await ensureDefaultAccount(db);
	const id = crypto.randomUUID();
	await runBatch(db, [
		db.insert(users).values({
			id,
			email: `device-${id}@local.invalid`,
			name: 'Lokaler Bestand',
			passwordHash: 'no-local-password'
		}),
		db.insert(memberships).values({ userId: id, accountId, role: 'owner' })
	]);
	return { id, accountId };
}

/** The local process has one database. Wait for its identity on concurrent first requests. */
export async function localOwner(db: Database): Promise<{ user: SessionUser; theme: Theme }> {
	identity ??= provisionOwner(db).catch((error) => {
		identity = undefined;
		throw error;
	});
	const { id, accountId } = await identity;
	const [owner] = await db
		.select({ user: userFields, theme: users.theme })
		.from(users)
		.innerJoin(memberships, eq(memberships.userId, users.id))
		.where(and(eq(users.id, id), eq(memberships.accountId, accountId), eq(memberships.role, 'owner')));
	if (!owner) throw new Error('The local data owner is unavailable');
	return owner;
}
