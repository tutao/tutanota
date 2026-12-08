/* generated file, don't edit. */


/**
 * A sender or recipient of a mail read from a file that is going to be imported.
 */
public struct ImportFileMailRecipient : Codable, Sendable {
	public init(
		address: String,
		name: String
	) {
		self.address = address
		self.name = name
	}
	public let address: String
	public let name: String
}
