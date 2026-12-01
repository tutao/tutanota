//! Parsing of an .eml file for display only. Nothing is imported, encrypted or uploaded.

use crate::importer::importable_mail::{ImportableMail, MailContact, MailParseError};
use mail_parser::MessageParser;

pub struct EmlPreviewAttachment {
	pub file_name: String,
	pub mime_type: String,
	pub content_id: Option<String>,
	pub content: Vec<u8>,
}

pub struct EmlPreview {
	pub subject: String,
	/// html, not sanitized
	pub body: String,
	pub headers: String,
	/// milliseconds since the unix epoch
	pub date: Option<u64>,
	pub from: Vec<MailContact>,
	pub to: Vec<MailContact>,
	pub cc: Vec<MailContact>,
	pub bcc: Vec<MailContact>,
	pub reply_to: Vec<MailContact>,
	pub attachments: Vec<EmlPreviewAttachment>,
}

/// Parses the content of an .eml file with the same parser that is used for importing, so that the preview shows what an import would produce.
pub fn parse_eml_for_preview(eml_content: &[u8]) -> Result<EmlPreview, MailParseError> {
	let parsed_message = MessageParser::default()
		.parse(eml_content)
		.ok_or(MailParseError::InvalidMimeMessage)?;
	let mut mail = ImportableMail::from_parsed_message(&parsed_message);
	let attachments = mail
		.take_out_attachments()
		.into_iter()
		.map(|attachment| EmlPreviewAttachment {
			file_name: attachment.meta_data.filename,
			mime_type: attachment.meta_data.content_type,
			content_id: attachment.meta_data.content_id,
			content: attachment.content,
		})
		.collect();

	Ok(EmlPreview {
		subject: mail.subject,
		body: mail.html_body_text,
		headers: mail.headers_string,
		date: mail.date.map(|date| date.as_millis()),
		from: mail.from_addresses,
		to: mail.to_addresses,
		cc: mail.cc_addresses,
		bcc: mail.bcc_addresses,
		reply_to: mail.reply_to_addresses,
		attachments,
	})
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn parses_subject_body_and_recipients() {
		let eml = "From: Alice <alice@example.com>\r\nTo: bob@example.com\r\nSubject: Hello\r\nDate: Thu, 01 Jan 1970 00:01:00 +0000\r\nContent-Type: text/plain\r\n\r\nHi Bob";

		let preview = parse_eml_for_preview(eml.as_bytes()).unwrap();

		assert_eq!(preview.subject, "Hello");
		assert!(preview.body.contains("Hi Bob"));
		assert_eq!(preview.from.len(), 1);
		assert_eq!(preview.from[0].mail_address, "alice@example.com");
		assert_eq!(preview.from[0].name, "Alice");
		assert_eq!(preview.to[0].mail_address, "bob@example.com");
		assert_eq!(preview.date, Some(60_000));
		assert!(preview.attachments.is_empty());
	}

	#[test]
	fn returns_attachments_with_content() {
		let eml = "From: a@example.com\r\nTo: b@example.com\r\nSubject: s\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=\"b\"\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nbody\r\n--b\r\nContent-Type: text/csv; name=\"a.csv\"\r\nContent-Disposition: attachment; filename=\"a.csv\"\r\n\r\n1,2\r\n--b--\r\n";

		let preview = parse_eml_for_preview(eml.as_bytes()).unwrap();

		assert_eq!(preview.attachments.len(), 1);
		assert_eq!(preview.attachments[0].file_name, "a.csv");
		assert_eq!(preview.attachments[0].content, b"1,2");
	}
}
