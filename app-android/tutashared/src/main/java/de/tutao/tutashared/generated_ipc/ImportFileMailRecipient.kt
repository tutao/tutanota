/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * A sender or recipient of a mail read from a file that is going to be imported.
 */
@Serializable
data class ImportFileMailRecipient(
	val address: String,
	val name: String,
)
