/* generated file, don't edit. */


/**
 * An attachment of a mail read from a file that is going to be imported.
 */
public struct ImportFileMailAttachment : Codable, Sendable {
	public init(
		name: String,
		mimeType: String,
		cid: String?,
		data: DataWrapper
	) {
		self.name = name
		self.mimeType = mimeType
		self.cid = cid
		self.data = data
	}
	public let name: String
	public let mimeType: String
	public let cid: String?
	public let data: DataWrapper
}
