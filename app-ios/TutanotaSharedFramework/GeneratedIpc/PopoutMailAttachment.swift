/* generated file, don't edit. */


/**
 * An attachment of a mail that is shown in a pop-out window. The content stays in the app window that the mail was popped out of.
 */
public struct PopoutMailAttachment : Codable, Sendable {
	public init(
		id: String,
		name: String,
		mimeType: String,
		size: Int
	) {
		self.id = id
		self.name = name
		self.mimeType = mimeType
		self.size = size
	}
	public let id: String
	public let name: String
	public let mimeType: String
	public let size: Int
}
