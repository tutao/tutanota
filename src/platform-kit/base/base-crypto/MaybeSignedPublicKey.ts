import { Nullable } from "@tutao/utils"
import { PublicKey, Versioned } from "@tutao/crypto"
import { PublicKeySignature } from "@tutao/entities/sys"

export type MaybeSignedPublicKey = { publicKey: Versioned<PublicKey>; signature: Nullable<PublicKeySignature> }
