import o from "@tutao/otest"
import { difference } from "../../../src/platform-kit/utils"
import en from "../../../src/ui/translations/en.js"
import de from "../../../src/ui/translations/de.js"
import de_sie from "../../../src/ui/translations/de_sie.js"
import { comparePointer } from "../../../src/lang-api/common"

o.spec("TranslationKeys", () => {
	o.spec("synchronisation of translation keys", function () {
		o("en, de and de_sie have exactly the same keys", async function () {
			const enKeys = Object.keys(en.keys)
			const deKeys = Object.keys(de.keys)
			const deSieKeys = Object.keys(de_sie.keys)
			const extraKeysInEn = difference(enKeys, deKeys, comparePointer)
			const extraKeysInDe = difference(deKeys, enKeys, comparePointer)
			const extraKeysInDeSie = difference(deSieKeys, deKeys, comparePointer)
			const keysNotInDeSie = difference(deKeys, deSieKeys, comparePointer)
			o(extraKeysInEn).deepEquals([])("extra keys in en")
			o(extraKeysInDe).deepEquals([])("extra keys in de")
			o(extraKeysInDeSie).deepEquals([])("extra keys in de_sie")
			o(keysNotInDeSie).deepEquals([])("keys not in de_sie")
		})
	})
})