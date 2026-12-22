//
//  TutanotaContactProviderExtension.swift
//  TutanotaContactProviderExtension
//
//  Created by Tutao GmbH on 24.11.26.
//
import ContactProvider
import ExtensionFoundation
import Foundation
import OSLog
import TutanotaSharedFramework

@main class TutanotaContactProviderExtension: ContactProviderExtension {
	private let userDefaults: UserPreferencesProvider = UserPreferencesProviderImpl()
	private let rootContainerEnumerator: TutanotaContactProviderExtensionRootContainerEnumerator
	private let contactsStorage: ContactsStorage

	required init() {
		// Initialize your extension here.
		contactsStorage = ContactsStorage(userDefaults)
		rootContainerEnumerator = TutanotaContactProviderExtensionRootContainerEnumerator(contactsStorage)
	}

	func configure(for domain: ContactProviderDomain) {
		// Configure your extension here.
		rootContainerEnumerator.configure(for: domain)
	}

	func enumerator(for collection: ContactItem.Identifier) -> ContactItemEnumerator { rootContainerEnumerator }

	func invalidate() async throws {
		// TODO: Stop any enumeration and cleanup as the extension will be terminated.
	}
}
