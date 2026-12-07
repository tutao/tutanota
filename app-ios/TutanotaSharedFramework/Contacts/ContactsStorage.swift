//
//  ContactsStorage.swift
//  tutanota
//
//  Created by Tutao GmbH on 07.12.26.
//

public final class ContactsStorage: AnyObject, Sendable{
	private let userPreferencesProvider: any UserPreferencesProvider

	init(userPreferencesProvider: any UserPreferencesProvider) {
		self.userPreferencesProvider = userPreferencesProvider
	}

	public func storecontacts(){

	}

	public func getContacts(){

	}

}
