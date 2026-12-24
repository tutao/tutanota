import DictionaryCoding
import Foundation

private let SAVED_CONTACTS: String = "SavedContacts"

public final class ContactsStorage: AnyObject, Sendable {

	private let userPreferencesProvider: any UserPreferencesProvider

	public init(_ userPreferencesProvider: any UserPreferencesProvider) { self.userPreferencesProvider = userPreferencesProvider }

	public func storeContacts(_ username: String, _ contacts: [StructuredContact]) {
		var dict = getContactsDictionary()
		let encodedContacts = try! JSONEncoder().encode(contacts)
		dict[username] = encodedContacts
		self.userPreferencesProvider.setValue(dict, forKey: SAVED_CONTACTS)
	}

	public func getContactsDictionary() -> [String: Any] { self.userPreferencesProvider.getDictionary(forKey: SAVED_CONTACTS) as? [String: Any] ?? [:] }

	public func getContactLists() -> [StructuredContact] {
		getContactsDictionary().flatMap { try! JSONDecoder().decode([StructuredContact].self, from: $0.value as! Data) }
	}

	public func syncContacts(_ username: String, _ contacts: [StructuredContact]) {
		let existingContacts = getContactLists()

	}
}
