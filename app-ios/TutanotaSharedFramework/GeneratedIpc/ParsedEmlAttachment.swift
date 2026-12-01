/* generated file, don't edit. */


/**
 * An attachment of a mail parsed from an .eml file.
 */
public struct ParsedEmlAttachment : Codable, Sendable {
	public init(
		fileName: String,
		mimeType: String,
		contentId: String?,
		content: DataWrapper
	) {
		self.fileName = fileName
		self.mimeType = mimeType
		self.contentId = contentId
		self.content = content
	}
	public let fileName: String
	public let mimeType: String
	public let contentId: String?
	public let content: DataWrapper
}
