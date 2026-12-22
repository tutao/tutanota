//
//  SharedContactsUtils.swift
//  tutanota
//
//  Created by Tutao GmbH on 17.12.26.
//

import Contacts

extension StructuredContact {
	public func toNativeContact() -> CNMutableContact {
		let contact: CNMutableContact = .init()

		contact.givenName = firstName
		contact.familyName = lastName
		if let middleName { contact.middleName = middleName }
		contact.namePrefix = title
		if let nameSuffix { contact.nameSuffix = nameSuffix }
		if let phoneticFirst { contact.phoneticGivenName = phoneticFirst }
		if let phoneticMiddle { contact.phoneticMiddleName = phoneticMiddle }
		if let phoneticLast { contact.phoneticFamilyName = phoneticLast }
		contact.nickname = nickname
		contact.jobTitle = role
		if let department { contact.departmentName = department }
		contact.organizationName = company
		contact.note = notes
		contact.birthday = parseIsoDate(birthday)
		contact.emailAddresses = mailAddresses.map { $0.toNativeAddress() }
		contact.phoneNumbers = phoneNumbers.map { $0.toPhoneNumber() }
		contact.postalAddresses = addresses.map { $0.toNativeAddress() }
		contact.contactRelations = relationships.map { $0.toNativeRelationship() }
		contact.instantMessageAddresses = messengerHandles.map { $0.toNativeMessengerHandle() }
		contact.urlAddresses = websites.map { $0.toNativeUrlAddress() }
		contact.dates = customDate.compactMap { $0.toNativeCustomDate() }
		return contact

	}
}

public enum StructuredMessengerHandleTypeName: String {
	case signal = "Signal"
	case whatsapp = "WhatsApp"
	case telegram = "Telegram"
	case discord = "Discord"
	case matrix = "Matrix"
}

private func parseIsoDate(_ iso: String?) -> DateComponents? {
	guard let iso else { return nil }

	let isoFormatter = ISO8601DateFormatter()
	isoFormatter.formatOptions = [.withFullDate]

	let noYearFormatter = DateFormatter()
	noYearFormatter.dateFormat = "--MM-dd"

	if let date = isoFormatter.date(from: iso) {
		return NSCalendar(identifier: NSCalendar.Identifier.gregorian)?.components([.year, .day, .month], from: date)
	} else if let date = noYearFormatter.date(from: iso) {
		return NSCalendar(identifier: NSCalendar.Identifier.gregorian)?.components([.day, .month], from: date)
	} else {
		return nil
	}
}

extension StructuredMailAddress {
	fileprivate func toNativeAddress() -> CNLabeledValue<NSString> {
		let label =
			switch type {
			case ._private: CNLabelHome
			case .work: CNLabelWork
			case .other: CNLabelOther
			default: customTypeName
			}

		return .init(label: label, value: NSString(string: address))
	}
}

extension StructuredPhoneNumber {
	fileprivate func toPhoneNumber() -> CNLabeledValue<CNPhoneNumber> {
		let label =
			switch type {
			case ._private: CNLabelHome
			case .work: CNLabelWork
			case .mobile: CNLabelPhoneNumberMobile
			case .fax: CNLabelPhoneNumberOtherFax
			case .other: CNLabelOther
			default: customTypeName
			}

		return .init(label: label, value: CNPhoneNumber(stringValue: number))
	}
}

extension StructuredAddress {
	fileprivate func toNativeAddress() -> CNLabeledValue<CNPostalAddress> {
		let label =
			switch type {
			case ._private: CNLabelHome
			case .work: CNLabelWork
			case .other: CNLabelOther
			default: customTypeName
			}

		// TODO: use proper fields when we have them
		let postalAddress = CNMutablePostalAddress.init()
		postalAddress.street = address
		return .init(label: label, value: postalAddress)
	}
}

extension StructuredRelationship {
	fileprivate func toNativeRelationship() -> CNLabeledValue<CNContactRelation> {
		let label =
			switch type {
			case .parent: CNLabelContactRelationParent
			case .brother: CNLabelContactRelationBrother
			case .sister: CNLabelContactRelationSister
			case .child: CNLabelContactRelationChild
			case .friend: CNLabelContactRelationFriend
			case .spouse: CNLabelContactRelationSpouse
			case .partner: CNLabelContactRelationPartner
			case .assistant: CNLabelContactRelationAssistant
			case .manager: CNLabelContactRelationManager
			case .other: CNLabelOther
			default: customTypeName
			}

		return .init(label: label, value: CNContactRelation(name: person))
	}
}

extension StructuredMessengerHandle {
	fileprivate func toNativeMessengerHandle() -> CNLabeledValue<CNInstantMessageAddress> {
		let label =
			switch type {
			case .discord: StructuredMessengerHandleTypeName.discord.rawValue
			case .matrix: StructuredMessengerHandleTypeName.matrix.rawValue
			case .signal: StructuredMessengerHandleTypeName.signal.rawValue
			case .telegram: StructuredMessengerHandleTypeName.telegram.rawValue
			case .whatsapp: StructuredMessengerHandleTypeName.whatsapp.rawValue
			case .other: CNLabelOther
			default: customTypeName
			}

		return .init(label: label, value: CNInstantMessageAddress(username: handle, service: label))
	}
}

extension StructuredWebsite {
	fileprivate func toNativeUrlAddress() -> CNLabeledValue<NSString> {
		let label =
			switch type {
			case ._private: CNLabelHome
			case .work: CNLabelWork
			case .other: CNLabelOther
			case .custom: customTypeName
			}
		return .init(label: label, value: NSString(string: url))
	}
}

extension StructuredCustomDate {
	fileprivate func toNativeCustomDate() -> CNLabeledValue<NSDateComponents>? {
		let label =
			switch type {
			case .anniversary: CNLabelDateAnniversary
			case .other: CNLabelOther
			default: customTypeName
			}

		if let date = parseIsoDate(dateIso) { return .init(label: label, value: date as NSDateComponents) } else { return nil }
	}
}
