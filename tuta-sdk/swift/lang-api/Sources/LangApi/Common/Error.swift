public protocol TutanotaErrorWithData<Data> {
  associatedtype Data
  var data: Data { get }
}

open class TutanotaError: SwError, @unchecked Sendable {
  private let _name: String

  public var name: SwString {
    return SwString(self._name)
  }

  public init(_ name: SwString, _ message: SwString) throws {
    self._name = name.inner
    try super.init(message)
  }
}

open class ProgrammingError: TutanotaError, @unchecked Sendable {
  public init(_ m: Nullable<SwString> = nil) throws {
    if let m {
      try super.init(SwString("ProgrammingError"), m)
    } else {
      try super.init(SwString("ProgrammingError"), SwString("Unknown Programming error"))
    }
  }
}
