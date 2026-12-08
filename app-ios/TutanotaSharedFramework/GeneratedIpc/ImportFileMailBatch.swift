/* generated file, don't edit. */


/**
 * The next mails read from an import source.
 */
public struct ImportFileMailBatch : Codable, Sendable {
	public init(
		mails: [ImportFileMail],
		failedCount: Int,
		exhausted: Bool
	) {
		self.mails = mails
		self.failedCount = failedCount
		self.exhausted = exhausted
	}
	public let mails: [ImportFileMail]
	public let failedCount: Int
	public let exhausted: Bool
}
