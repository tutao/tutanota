import o from "@tutao/otest"
import { catchSqlError } from "../../../../src/applications/common/desktop/db/DbUtils"
import { SQLError } from "../../../../src/platform-kit/app-env/SQLError"

o.spec("catchSqlError", () => {
	o.test("returns value returned by callback", () => {
		const result = catchSqlError("SELECT * FROM space;", () => "you :)")
		o.check(result).equals("you :)")
	})
	o.test("throws SQLError when callback throws", () => {
		const query = "SELECT * FROM void;"
		const callback = () => {
			throw new Error("the void stares back -_-")
		}
		o.check(() => catchSqlError(query, callback)).throws(SQLError)
		o.check(() => catchSqlError(query, callback)).throws("sql command failed: Error: the void stares back -_-; original query: SELECT * FROM void;")
	})
})
