/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * A sender or recipient of a mail parsed from an .eml file.
 */
@Serializable
data class ParsedEmlContact(
	val mailAddress: String,
	val name: String,
)
