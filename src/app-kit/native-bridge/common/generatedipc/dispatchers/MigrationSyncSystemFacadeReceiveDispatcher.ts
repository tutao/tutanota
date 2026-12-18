/* generated file, don't edit. */

import { MigrationSyncContext } from "../types/MigrationSyncContext"
import { MigrationCredential } from "../types/MigrationCredential"
import { MigrationSyncSystemFacade } from "@tutao/native-bridge/generatedIpc/types"

export class MigrationSyncSystemFacadeReceiveDispatcher {
	constructor(private readonly facade: MigrationSyncSystemFacade) {}
	async dispatch(method: string, arg: Array<any>): Promise<any> {
		switch (method) {
			case "startSync": {
				const mailboxMigrationSyncId: IdTuple = arg[0]
				const migrationSyncContext: MigrationSyncContext = arg[1]
				return this.facade.startSync(mailboxMigrationSyncId, migrationSyncContext)
			}
			case "getMigrationMailboxes": {
				const migrationCredential: MigrationCredential = arg[0]
				return this.facade.getMigrationMailboxes(migrationCredential)
			}
			case "stopSync": {
				const mailboxMigrationSyncId: IdTuple = arg[0]
				return this.facade.stopSync(mailboxMigrationSyncId)
			}
		}
	}
}
