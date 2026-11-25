/* generated file, don't edit. */

import { ContactSuggestion } from "../types/ContactSuggestion"
import { StructuredContact } from "../types/StructuredContact"
import { ContactSyncResult } from "../types/ContactSyncResult"
import { ContactBook } from "../types/ContactBook"
/**
 * Contact-related funcionality on mobile.
 */
export interface MobileContactsFacade {
	/**
	 * Find suggestions in the OS contact provider.
	 */
	findSuggestions(query: string): Promise<ReadonlyArray<ContactSuggestion>>

	/**
	 * Store one or more contacts in system's contact book
	 */
	saveContacts(username: string, contacts: ReadonlyArray<StructuredContact>): Promise<void>

	/**
	 * Sync all Tuta contacts with system's contact book, this operation includes Inserts, Updates and Deletions
	 */
	syncContacts(username: string, contacts: ReadonlyArray<StructuredContact>): Promise<ContactSyncResult>

	/**
	 * Get all contact books on the device.
	 */
	getContactBooks(): Promise<ReadonlyArray<ContactBook>>

	/**
	 * Get all contacts in the specified contact book.
	 */
	getContactsInContactBook(bookId: string, username: string): Promise<ReadonlyArray<StructuredContact>>

	/**
	 * Delete all or a specific Tuta contact from system's contact book
	 */
	deleteContacts(username: string, contactId: string | null): Promise<void>

	/**
	 * Whether contacts can be persisted locally
	 */
	isLocalStorageAvailable(): Promise<boolean>

	/**
	 * Find all contacts that match the list, returning their raw IDs.
	 */
	findLocalMatches(contacts: ReadonlyArray<StructuredContact>): Promise<ReadonlyArray<string>>

	/**
	 * Erase all native contacts with the given raw IDs.
	 */
	deleteLocalContacts(contacts: ReadonlyArray<string>): Promise<void>

	/**
	 * Enables or disables the contact provider framework on iOS >= 18. Throws on Android and iOS < 18.
	 */
	setContactProviderEnabled(enabled: boolean): Promise<void>

	/**
	 * Queries whether the contact provider is enabled on iOS >= 18. Throws on Android and iOS < 18.
	 */
	isContactProviderEnabled(): Promise<boolean>
}
