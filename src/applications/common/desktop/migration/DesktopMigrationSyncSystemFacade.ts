import { MigrationMailbox } from "../../api/common/utils/migrationImportUtils/MigrationMailbox"
import { MigrationCredential, MigrationSyncContext } from "../../api/common/utils/migrationImportUtils/MigrationSyncContext"
import { MigrationSyncSession } from "./MigrationSyncSession"
import { getMigrationFetchMethod, MigrationFetchMethod } from "../../api/common/utils/migrationImportUtils/MigrationKnownConfigs"
import { MigrationSyncSystemFacade } from "@tutao/native-bridge/generatedIpc/types"

export type MigrationSyncFactory = (migrationSyncId: IdTuple, fetchMethod: MigrationFetchMethod) => MigrationSyncSession
export type MigrationInitFolderSyncFactory = (fetchMethod: MigrationFetchMethod) => MigrationSyncSession

export class DesktopMigrationSyncSystemFacade implements MigrationSyncSystemFacade {
	// Visible for testing
	activeSyncs = new Map<string, MigrationSyncSession>()

	constructor(
		private readonly migrationSyncFactory: MigrationSyncFactory,
		private readonly migrationInitFolderSyncFactory: MigrationInitFolderSyncFactory,
	) {}

	async startSync(mailboxMigrationSyncId: IdTuple, migrationSyncContext: MigrationSyncContext): Promise<void> {
		await this.stopSync(mailboxMigrationSyncId)
		const idKey = mailboxMigrationSyncId.join("/")
		const migrationFetchMethod = getMigrationFetchMethod(
			migrationSyncContext.migrationCredential.provider,
			migrationSyncContext.migrationCredential.isLegacy,
		)
		const sync = this.migrationSyncFactory(mailboxMigrationSyncId, migrationFetchMethod)
		this.activeSyncs.set(idKey, sync)

		return sync.startSync(migrationSyncContext)
	}

	async getMigrationMailboxes(migrationCredential: MigrationCredential): Promise<MigrationMailbox[]> {
		const migrationFetchMethod = getMigrationFetchMethod(migrationCredential.provider, migrationCredential.isLegacy)
		return await this.migrationInitFolderSyncFactory(migrationFetchMethod).getMigrationMailboxes(migrationCredential)
	}

	async stopSync(mailboxMigrationSyncId: IdTuple): Promise<void> {
		const idKey = mailboxMigrationSyncId.join("/")
		const sync = this.activeSyncs.get(idKey)
		if (sync) {
			await sync.stopSync()
			this.activeSyncs.delete(idKey)
		}
	}
}
