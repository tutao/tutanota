open class SwError: Error, @unchecked Sendable, EquitableIsIdentity {
  private let _message: String

  public var message: SwString {
    return SwString(self._message)
  }

  public init(_ message: SwString) throws {
    self._message = message.inner
  }
}
