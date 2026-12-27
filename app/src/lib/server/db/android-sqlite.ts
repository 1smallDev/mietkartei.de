import { existsSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

// The Android build uses Node's built-in SQLite. Drizzle's synchronous driver and
// the backup code use this subset of the better-sqlite3 interface.
class Statement {
	private firstColumn = false;

	constructor(private readonly statement: StatementSync) {}

	raw(enabled = true) {
		this.firstColumn = false;
		this.statement.setReturnArrays(enabled);
		return this;
	}

	pluck(enabled = true) {
		this.firstColumn = enabled;
		this.statement.setReturnArrays(enabled);
		return this;
	}

	run(...args: SQLInputValue[]) {
		return this.statement.run(...args);
	}

	get(...args: SQLInputValue[]) {
		const row = this.statement.get(...args);
		return this.firstColumn ? row?.[0] : row;
	}

	all(...args: SQLInputValue[]) {
		const rows = this.statement.all(...args);
		return this.firstColumn ? rows.map((row) => row[0]) : rows;
	}

	*iterate(...args: SQLInputValue[]) {
		for (const row of this.statement.iterate(...args)) {
			yield this.firstColumn ? row[0] : row;
		}
	}
}

export default class AndroidSqlite {
	readonly name: string;
	readonly memory: boolean;
	private readonly client: DatabaseSync;
	private savepoint = 0;

	constructor(path: string, options: { readonly?: boolean; fileMustExist?: boolean } = {}) {
		this.name = path;
		this.memory = path === ':memory:';
		if (options.fileMustExist && !this.memory && !existsSync(path)) {
			throw new Error('The SQLite database file does not exist');
		}
		this.client = new DatabaseSync(path, {
			readOnly: options.readonly ?? false,
			enableForeignKeyConstraints: false,
			enableDoubleQuotedStringLiterals: false
		});
	}

	get open() {
		return this.client.isOpen;
	}

	close() {
		this.client.close();
	}

	prepare(sql: string) {
		return new Statement(this.client.prepare(sql));
	}

	exec(sql: string) {
		this.client.exec(sql);
		return this;
	}

	pragma(sql: string, { simple = false } = {}) {
		const statement = this.prepare(`PRAGMA ${sql}`);
		return simple ? statement.pluck().get() : statement.all();
	}

	transaction<Args extends unknown[], Result>(callback: (...args: Args) => Result) {
		const wrap = (mode: 'DEFERRED' | 'IMMEDIATE' | 'EXCLUSIVE') => (...args: Args) => {
			const nested = this.client.isTransaction;
			const name = `android_tx_${++this.savepoint}`;
			this.exec(nested ? `SAVEPOINT ${name}` : `BEGIN ${mode}`);
			try {
				const result = callback(...args);
				this.exec(nested ? `RELEASE ${name}` : 'COMMIT');
				return result;
			} catch (error) {
				if (this.client.isTransaction) {
					if (nested) this.exec(`ROLLBACK TO ${name}; RELEASE ${name}`);
					else this.exec('ROLLBACK');
				}
				throw error;
			}
		};

		const deferred = wrap('DEFERRED');
		return Object.assign(deferred, {
			deferred,
			immediate: wrap('IMMEDIATE'),
			exclusive: wrap('EXCLUSIVE')
		});
	}
}
