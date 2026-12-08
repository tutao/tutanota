/* generated file, don't edit. */


/**
 * A mail read from an .eml or .mbox file, with everything that is needed to import it. Dates are timestamps in milliseconds.
 */
public struct ImportFileMail : Codable, Sendable {
	public init(
		sourceId: String,
		subject: String,
		bodyText: String,
		sentDate: Int,
		receivedDate: Int,
		state: String,
		unread: Bool,
		messageId: String?,
		inReplyTo: String?,
		references: [String],
		senderMailAddress: String,
		senderName: String,
		method: String,
		replyType: String,
		differentEnvelopeSender: String?,
		headers: String,
		replyTos: [ImportFileMailRecipient],
		toRecipients: [ImportFileMailRecipient],
		ccRecipients: [ImportFileMailRecipient],
		bccRecipients: [ImportFileMailRecipient],
		attachments: [ImportFileMailAttachment]
	) {
		self.sourceId = sourceId
		self.subject = subject
		self.bodyText = bodyText
		self.sentDate = sentDate
		self.receivedDate = receivedDate
		self.state = state
		self.unread = unread
		self.messageId = messageId
		self.inReplyTo = inReplyTo
		self.references = references
		self.senderMailAddress = senderMailAddress
		self.senderName = senderName
		self.method = method
		self.replyType = replyType
		self.differentEnvelopeSender = differentEnvelopeSender
		self.headers = headers
		self.replyTos = replyTos
		self.toRecipients = toRecipients
		self.ccRecipients = ccRecipients
		self.bccRecipients = bccRecipients
		self.attachments = attachments
	}
	public let sourceId: String
	public let subject: String
	public let bodyText: String
	public let sentDate: Int
	public let receivedDate: Int
	public let state: String
	public let unread: Bool
	public let messageId: String?
	public let inReplyTo: String?
	public let references: [String]
	public let senderMailAddress: String
	public let senderName: String
	public let method: String
	public let replyType: String
	public let differentEnvelopeSender: String?
	public let headers: String
	public let replyTos: [ImportFileMailRecipient]
	public let toRecipients: [ImportFileMailRecipient]
	public let ccRecipients: [ImportFileMailRecipient]
	public let bccRecipients: [ImportFileMailRecipient]
	public let attachments: [ImportFileMailAttachment]
}
