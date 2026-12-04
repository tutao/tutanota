import { SQLError } from "../../../../platform-kit/app-env/SQLError"

export function catchSqlError<T>(query: string, what: () => T): T {
	try {
		return what()
	} catch (e) {
		throw new SQLError(`sql command failed: ${e?.name}: ${e?.message}; original query: ${query}`)
	}
}
