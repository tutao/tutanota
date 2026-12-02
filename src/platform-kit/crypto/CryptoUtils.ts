import { CryptoError } from "@tutao/crypto/error"
import { KeyVersion, isKeyVersion, Versioned } from "./CryptoTypes"

export function parseKeyVersion(version: NumberString): KeyVersion {
	const versionAsNumber = Number(version)
	return checkKeyVersionConstraints(versionAsNumber)
}

export function checkKeyVersionConstraints(version: number): KeyVersion {
	if (!isKeyVersion(version)) {
		throw new CryptoError("key version is not a non-negative integer")
	}
	return version
}

/**
 * Create a versioned object with version 0
 */
export function freshVersioned<T>(object: T): Versioned<T> {
	return { object, version: 0 }
}
