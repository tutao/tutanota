/* generated file, don't edit. */


/**
 * The mails of a set of .eml/.mbox files that were opened to be read in batches.
 */
public struct ImportFileMailSource : Codable, Sendable {
	public init(
		sourceId: String,
		totalMails: Int
	) {
		self.sourceId = sourceId
		self.totalMails = totalMails
	}
	public let sourceId: String
	public let totalMails: Int
}
