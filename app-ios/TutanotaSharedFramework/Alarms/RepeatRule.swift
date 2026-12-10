struct RepeatRule: Equatable {
	let frequency: RepeatPeriod
	let interval: Int
	let timeZone: String
	let endCondition: RepeatEndCondition
	let excludedDates: [Date]
	let advancedRules: [AdvancedRule]
}

extension RepeatRule {
	init(encrypted: EncryptedRepeatRule, sessionKey: Key) throws {
		self.frequency = try decrypt(base64: encrypted.frequency, key: sessionKey)
		var interval: Int = try decrypt(base64: encrypted.interval, key: sessionKey)
		if interval <= 0 {
			printLog("WARNING: Invalid repeat rule interval=\(interval) <= 1! Recovering by using interval=1.")
			interval = 1
		}
		self.interval = interval
		self.timeZone = try decrypt(base64: encrypted.timeZone, key: sessionKey)
		var endType: EndType = try decrypt(base64: encrypted.endType, key: sessionKey)
		var endValue: Int64? = try encrypted.endValue.map { endValue in try decrypt(base64: endValue, key: sessionKey) }
		if endType == .count && (endValue == nil || endValue! <= 0) {
			printLog("WARNING: Invalid repeat rule count=\(endValue.map { "\($0) <= 0" } ?? "nil")! Recovering by dropping count.")
			endType = .never
			endValue = nil
		}
		self.endCondition = RepeatEndCondition(endType: endType, endValue: endValue ?? 0)
		let decryptedExclusions: [Date] = try encrypted.excludedDates.map { try decrypt(base64: $0.date, key: sessionKey) }
		self.excludedDates = decryptedExclusions
		let advancedRules: [AdvancedRule] = try encrypted.advancedRules.map {
			let decryptedType: String = try decrypt(base64: $0.ruleType, key: sessionKey)
			let type = try ByRuleType(value: decryptedType)

			let interval: String = try decrypt(base64: $0.interval, key: sessionKey)
			if type == .bysetpos && Int(string: interval) == nil { throw TUTErrorFactory.createError("Invalid bySetPos rule with interval \(interval)") }
			return AdvancedRule(ruleType: type, interval: interval)
		}
		self.advancedRules = advancedRules
	}
}
