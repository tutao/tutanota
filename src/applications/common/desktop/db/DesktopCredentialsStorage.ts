import { log } from "../DesktopLog.js"
import { Database } from "@signalapp/sqlcipher"
import fs from "node:fs"
import { OfflineDbClosedError } from "../../api/common/error/OfflineDbClosedError.js"
import { CryptoError } from "../../../../platform-kit/crypto/error"
import { CredentialEncryptionMode } from "../../../../platform-kit/app-env"
import { UntaggedQuery, usql } from "../../../../app-kit/local-store/Sql.js"
import { PersistedCredentials } from "@tutao/native-bridge/generatedIpc/types"
import { CredentialType } from "../../../../platform-kit/network/types"
import { SqlValue } from "../../../../app-kit/local-store/Types"
import { catchSqlError } from "./DbUtils"

const TableDefinitions = Object.freeze({
	meta: "key TEXT NOT NULL, value",
	// v1: add encryptedPassphraseKey BLOB
	credentials:
		"login TEXT NOT NULL, userId TEXT NOT NULL, type TEXT NOT NULL, accessToken BLOB NOT NULL, databaseKey BLOB," +
		" encryptedPassword TEXT NOT NULL, PRIMARY KEY (userId), UNIQUE(login)",
	credentialEncryptionMode:
		"id INTEGER NOT NULL, credentialEncryptionMode TEXT NOT NULL, FOREIGN KEY(credentialEncryptionMode) REFERENCES credentialEncryptionModeEnum(mode), PRIMARY KEY (id), CHECK (id=0)",
	credentialEncryptionKey: "id INTEGER NOT NULL, credentialEncryptionKey BLOB NOT NULL, PRIMARY KEY (id), CHECK (id=0)",
} as const)

/**
 * Sql database for storing already encrypted user credentials
 */
export class DesktopCredentialsStorage {
	private _db: Database | null = null
	private get db(): Database {
		if (this._db == null) {
			throw new OfflineDbClosedError()
		}
		return this._db
	}

	constructor(
		private readonly dbPath: string,
		app: Electron.App,
	) {
		if (this._db == null) {
			this.create().then(() => {
				app.on("will-quit", () => this.closeDb())
			})
		}
	}

	async create(retry: boolean = true): Promise<void> {
		try {
			this.openDb()
			this.createTables()
		} catch (e) {
			if (!retry) throw e
			log.debug("retrying to create credentials db")
			await this.deleteDb()
			return this.create(false)
		}
	}

	private openDb(): void {
		this._db = new Database(this.dbPath, {
			// Remove ts-ignore once proper definition of Options exists, see https://github.com/DefinitelyTyped/DefinitelyTyped/discussions/59049#
			// @ts-ignore missing type
			nativeBinding: this._sqliteNativePath,
			// verbose: (message, args) => console.log("DB", message, args),
		})
		try {
			this.initSql()
		} catch (e) {
			// If we can't initialize the database we don't want to be stuck in a state where we hold the file lock, we need to retry the whole process again
			this.db.close()
			this._db = null
			throw e
		}
	}

	private initSql() {
		this.db.pragma("cipher_memory_security = ON")

		const errors = this.db.pragma("cipher_integrity_check")
		if (errors.length > 0) {
			throw new CryptoError(`Integrity check failed with result : ${JSON.stringify(errors)}`)
		}
	}

	async closeDb(): Promise<void> {
		this.db.close()
		this._db = null
	}

	async deleteDb(): Promise<void> {
		log.debug("deleting credentials db")
		await fs.promises.rm(this.dbPath, { maxRetries: 3, force: true })
	}

	private createTables() {
		log.debug(`Creating tables...`)
		this.createEnumTable()
		for (let [name, definition] of Object.entries(TableDefinitions)) {
			this.run({ query: `CREATE TABLE IF NOT EXISTS ${name} (${definition})`, params: [] })
		}

		const version = this.get(usql`SELECT value FROM meta WHERE key = 'version'`)?.value
		log.debug(`Current credentials version: ${version}`)
		if (version == null) {
			log.debug(`Migrating to v1`)
			this.db.transaction(() => {
				this.run({ query: `ALTER TABLE credentials ADD COLUMN encryptedPassphraseKey BLOB`, params: [] })
				this.run({ query: `INSERT INTO meta VALUES ('version', 1)`, params: [] })
			})()
		}

		log.debug(`Tables created successfully!`)
	}

	store(credentials: PersistedCredentials) {
		const formattedQuery = usql`INSERT OR REPLACE INTO credentials (login, userId, type, accessToken, databaseKey, encryptedPassword, encryptedPassphraseKey) VALUES (
${credentials.credentialInfo.login}, ${credentials.credentialInfo.userId}, ${credentials.credentialInfo.type},
${credentials.accessToken}, ${credentials.databaseKey}, ${credentials.encryptedPassword}, ${credentials.encryptedPassphraseKey})`
		return this.run(formattedQuery)
	}

	getAllCredentials(): PersistedCredentials[] {
		const records = this.all(usql`SELECT * FROM credentials`)
		return records.map((row) => this.unmapCredentials(row))
	}

	getCredentialsByUserId(userId: string) {
		const row = this.get(usql`SELECT * FROM credentials WHERE userId = ${userId}`)
		if (!row) return null
		return this.unmapCredentials(row)
	}

	deleteByUserId(userId: string) {
		return this.run(usql`DELETE FROM credentials WHERE userId = ${userId}`)
	}

	deleteAllCredentials() {
		this.run(usql`DELETE FROM credentials`)
	}

	private createEnumTable() {
		this.run({ query: `CREATE TABLE IF NOT EXISTS credentialEncryptionModeEnum (mode TEXT UNIQUE)`, params: [] })
		for (let i in CredentialEncryptionMode) {
			const insertQuery = usql`INSERT OR REPLACE INTO credentialEncryptionModeEnum (mode) VALUES (${i})`
			this.run(insertQuery)
		}
	}

	private unmapCredentials(row: Record<string, string | number | Uint8Array<ArrayBuffer> | null>): PersistedCredentials {
		const credentialType = row.type as CredentialType
		return {
			credentialInfo: {
				login: row.login as string,
				userId: row.userId as string,
				type: credentialType,
			},
			encryptedPassword: row.encryptedPassword as string,
			encryptedPassphraseKey: row.encryptedPassphraseKey as Uint8Array<ArrayBuffer> | null,
			accessToken: row.accessToken as Uint8Array<ArrayBuffer>,
			databaseKey: row.databaseKey as Uint8Array<ArrayBuffer>,
		}
	}

	private run({ query, params }: UntaggedQuery): void {
		catchSqlError(query, () => this.db.prepare(query).run(params))
	}

	/**
	 * Execute a query
	 * @returns a single object or undefined if the query returns nothing
	 */
	private get({ query, params }: UntaggedQuery): Record<string, SqlValue> | null {
		return catchSqlError(query, () => this.db.prepare(query).get(params)) ?? null
	}

	/**
	 * Execute a query
	 * @returns a list of objects or an empty list if the query returns nothing
	 */
	private all({ query, params }: UntaggedQuery): Array<Record<string, SqlValue>> {
		return catchSqlError(query, () => this.db.prepare(query).all(params))
	}

	getCredentialEncryptionMode(): CredentialEncryptionMode | null {
		const row = this.get(usql`SELECT credentialEncryptionMode FROM credentialEncryptionMode LIMIT 1`)
		if (!row) return null
		return row.credentialEncryptionMode as CredentialEncryptionMode
	}

	getCredentialEncryptionKey(): Uint8Array<ArrayBuffer> | null {
		const row = this.get(usql`SELECT credentialEncryptionKey FROM credentialEncryptionKey LIMIT 1`)
		if (!row) return null
		return row.credentialEncryptionKey as Uint8Array<ArrayBuffer>
	}

	setCredentialEncryptionMode(encryptionMode: CredentialEncryptionMode | null) {
		if (encryptionMode != null) {
			this.run(usql`INSERT OR REPLACE INTO credentialEncryptionMode (id, credentialEncryptionMode) VALUES (0, ${encryptionMode})`)
		} else {
			this.run(usql`DELETE FROM credentialEncryptionMode`)
		}
	}

	setCredentialEncryptionKey(encryptionKey: Uint8Array<ArrayBuffer> | null) {
		if (encryptionKey != null) {
			this.run(usql`INSERT OR REPLACE INTO credentialEncryptionKey (id, credentialEncryptionKey) VALUES (0, ${encryptionKey})`)
		} else {
			this.run(usql`DELETE FROM credentialEncryptionKey`)
		}
	}
}
