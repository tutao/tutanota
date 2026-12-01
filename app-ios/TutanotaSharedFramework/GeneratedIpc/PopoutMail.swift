/* generated file, don't edit. */


/**
 * A mail of the mailbox as it was loaded in an app window, to be shown in a pop-out window. The body is not sanitized.
 */
public struct PopoutMail : Codable, Sendable {
	public init(
		subject: String,
		body: String,
		headers: String?,
		date: Int?,
		from: [ParsedEmlContact],
		to: [ParsedEmlContact],
		cc: [ParsedEmlContact],
		bcc: [ParsedEmlContact],
		replyTo: [ParsedEmlContact],
		attachments: [PopoutMailAttachment]
	) {
		self.subject = subject
		self.body = body
		self.headers = headers
		self.date = date
		self.from = from
		self.to = to
		self.cc = cc
		self.bcc = bcc
		self.replyTo = replyTo
		self.attachments = attachments
	}
	public let subject: String
	public let body: String
	public let headers: String?
	public let date: Int?
	public let from: [ParsedEmlContact]
	public let to: [ParsedEmlContact]
	public let cc: [ParsedEmlContact]
	public let bcc: [ParsedEmlContact]
	public let replyTo: [ParsedEmlContact]
	public let attachments: [PopoutMailAttachment]
}
