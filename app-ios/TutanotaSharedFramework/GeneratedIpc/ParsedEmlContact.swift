/* generated file, don't edit. */


/**
 * A sender or recipient of a mail parsed from an .eml file.
 */
public struct ParsedEmlContact : Codable, Sendable {
	public init(
		mailAddress: String,
		name: String
	) {
		self.mailAddress = mailAddress
		self.name = name
	}
	public let mailAddress: String
	public let name: String
}
