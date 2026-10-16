extension Sequence {
  func asyncMap<T>(
    _ transform: (Element) async throws -> T
  ) async rethrows -> [T] {
    var values = [T]()

    for element in self {
      try await values.append(transform(element))
    }

    return values
  }
}

public protocol SwReadonlyArray<T>: Sendable, Sequence where Self.T == Self.Element {
  associatedtype T

  static func from(_ items: T...) -> SwArray<T>

  subscript(_ index: SwNumber) -> Nullable<T> { get set }

  var length: SwNumber { get }

  func at(_ index: SwNumber) throws -> Nullable<T>

  func first() throws -> T
  func second() throws -> T
  func third() throws -> T

  func atUnchecked(_ index: SwNumber) -> T

  func find(_ predicate: (T, SwNumber, SwArray<T>) throws -> Bool) rethrows -> Nullable<T>
  func find(_ predicate: (T, SwNumber) throws -> Bool) rethrows -> Nullable<T>
  func find(_ predicate: (T) throws -> Bool) rethrows -> Nullable<T>

  func includes(_ hay: SwString) throws -> Bool

  func indexOf(_ searchElement: T, _ from: SwNumber) -> SwNumber

  func push(_ item: T) -> SwNumber

  func map<R>(_ mapper: (T) throws -> R) rethrows -> SwArray<R>

  func flatMap<R>(_ mapper: (T) throws -> SwArray<R>) rethrows -> SwArray<R>

  func filter(_ predicate: (T) throws -> Bool) rethrows -> SwArray<T>

  func some(_ predicate: (T) throws -> Bool) rethrows -> Bool

  func every(_ predicate: (T) throws -> Bool) rethrows -> Bool

  func findIndex(_ predicate: (T) throws -> Bool) rethrows -> SwNumber

  func slice(_ start: SwNumber, _ count: Nullable<SwNumber>) throws -> SwArray<T>

  func splice(_ start: SwNumber, _ deleteCound: Nullable<SwNumber>, _ itemsToAdd: T...) throws
    -> SwArray<T>

  func join(_ s: SwString) throws -> SwString

  func concat(_ other: SwArray<T>) -> SwArray<T>

  func shift() throws -> Nullable<T>

  func pop() throws -> Nullable<T>

  func sort(_ sortingFn: (T, T) throws -> SwNumber) rethrows -> SwArray<T>

  func reverse() -> SwArray<T>

  func reduce<R>(
    _ callbackFn: (
      _ accumulator: R, _ currentValue: T, _ currentIndex: SwNumber, _ array: SwArray<T>
    ) throws -> R, _ initialValue: T
  ) rethrows -> R

  func reduce(
    _ callbackFn: (
      _ accumulator: T, _ currentValue: T, _ currentIndex: SwNumber, _ array: SwArray<T>
    ) throws -> T
  ) rethrows -> T

  func reduce<R>(
    _ callbackFn: (
      _ accumulator: R, _ currentValue: T, _ currentIndex: SwNumber
    ) throws -> R, _ initialValue: T
  ) rethrows -> R

  func reduce(
    _ callbackFn: (
      _ accumulator: T, _ currentValue: T, _ currentIndex: SwNumber
    ) throws -> T
  ) rethrows -> T

  func reduce<R>(
    _ callbackFn: (
      _ accumulator: R, _ currentValue: T
    ) throws -> R, _ initialValue: T
  ) rethrows -> R

  func reduce(
    _ callbackFn: (
      _ accumulator: T, _ currentValue: T
    ) throws -> T
  ) rethrows -> T
}

extension SwReadonlyArray {
  func indexOf(_ searchElement: T) -> SwNumber {
    return self.indexOf(searchElement, SwNumber(0))
  }

  func slice(_ start: SwNumber) throws -> SwArray<T> {
    return try self.slice(start, nil)
  }

  func splice(_ start: SwNumber) throws -> SwArray<T> {
    return try self.splice(start, nil)
  }
}

public final class SwArray<T>: @unchecked Sendable, Sequence, SwReadonlyArray {
  public typealias Element = T
  private var inner: [T]

  public init(_ items: [T]) {
    self.inner = items
  }

  public init(_ items: T...) {
    self.inner = items
  }

  public static func from(_ items: T...) -> SwArray<T> {
    return SwArray(items)
  }

  public subscript(_ index: SwNumber) -> Nullable<T> {
    get {
      fatalError("not yet implemented!")
    }
    set {
      fatalError("not yet implemented")
    }
  }

  public var length: SwNumber {
    return SwNumber(self.inner.count)
  }

  public func at(_ index: SwNumber) throws -> Nullable<T> {
    if index.int > self.inner.count {
      return nil
    }
    return self.inner[index.int]
  }

  public func first() throws -> T {
    return self.inner[0]
  }
  public func second() throws -> T {
    return self.inner[1]
  }
  public func third() throws -> T {
    let x = [1, 2, 3]
    for a: Int in x {
      print(a)
    }
    return self.inner[2]
  }

  public func atUnchecked(_ index: SwNumber) -> T {
    return self.inner[0]
  }

  public func find(_ predicate: (T, SwNumber, SwArray<T>) throws -> Bool) rethrows -> Nullable<T> {
    for (index, value) in self.inner.enumerated() {
      if try predicate(value, SwNumber(index), self) {
        return value
      }
    }
    return nil
  }

  public func find(_ predicate: (T, SwNumber) throws -> Bool) rethrows -> Nullable<T> {
    return try self.find({ (_ value, _ index, _ array) throws in try predicate(value, index) })
  }

  public func find(_ predicate: (T) throws -> Bool) rethrows -> Nullable<T> {
    return try self.find({ (_ value, _ index, _ array) throws in try predicate(value) })
  }

  public func includes(_ hay: SwString) throws -> Bool {
    fatalError("not yet implemented!")
  }

  public func indexOf(_ searchElement: T, _ from: SwNumber = SwNumber(0)) -> SwNumber {
    return SwNumber(-1)
  }

  public func makeIterator() -> IndexingIterator<[Element]> {
    self.inner.makeIterator()
  }

  public func push(_ item: T) -> SwNumber {
    self.inner.append(item)
    return self.length
  }

  public func map<R>(_ mapper: (T) throws -> R) rethrows -> SwArray<R> {
    return SwArray<R>(try self.inner.map(mapper))
  }

  public func flatMap<R>(_ mapper: (T) throws -> SwArray<R>) rethrows -> SwArray<R> {
    return SwArray<R>(try self.inner.flatMap(mapper))
  }

  public func filter(_ predicate: (T) throws -> Bool) rethrows -> SwArray<T> {
    return SwArray<T>(try self.inner.filter(predicate))
  }

  public func some(_ predicate: (T) throws -> Bool) rethrows -> Bool {
    return try self.inner.contains(where: predicate)
  }

  public func every(_ predicate: (T) throws -> Bool) rethrows -> Bool {
    fatalError("not yet implemented")
  }

  public func findIndex(_ predicate: (T) throws -> Bool) rethrows -> SwNumber {
    fatalError("not yet implemented")
  }

  public func slice(_ start: SwNumber, _ count: Nullable<SwNumber> = nil) throws -> SwArray<T> {
    fatalError("not yet implemented")
  }

  public func splice(_ start: SwNumber, _ deleteCound: Nullable<SwNumber> = nil, _ itemsToAdd: T...)
    throws -> SwArray<T>
  {
    // ref: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/splice
    fatalError("not yet implemented")
  }

  public func join(_ s: SwString) throws -> SwString {
    fatalError("not yet implemented")
  }

  public func concat(_ other: SwArray<T>) -> SwArray<T> {
    fatalError("not yet implemented!")
  }

  public func shift() throws -> Nullable<T> {
    fatalError("not yet implemented!")
  }

  public func pop() throws -> Nullable<T> {
    fatalError("not yet implemented!")
  }

  public func sort(_ sortingFn: (T, T) throws -> SwNumber) rethrows -> SwArray<T> {
    fatalError("not yet implemented!")
  }

  public func reverse() -> SwArray<T> {
    fatalError("not yet implemented!")
  }

  public func reduce<R>(
    _ callbackFn: (
      _ accumulator: R, _ currentValue: T, _ currentIndex: SwNumber, _ array: SwArray<T>
    ) throws -> R, _ initialValue: T
  ) rethrows -> R {
    fatalError("not yet implemented!")
  }

  public func reduce(
    _ callbackFn: (
      _ accumulator: T, _ currentValue: T, _ currentIndex: SwNumber, _ array: SwArray<T>
    ) throws -> T
  ) rethrows -> T {
    fatalError("not yet implemented!")
  }

  public func reduce<R>(
    _ callbackFn: (
      _ accumulator: R, _ currentValue: T, _ currentIndex: SwNumber
    ) throws -> R, _ initialValue: T
  ) rethrows -> R {
    fatalError("not yet implemented!")
  }

  public func reduce(
    _ callbackFn: (
      _ accumulator: T, _ currentValue: T, _ currentIndex: SwNumber
    ) throws -> T
  ) rethrows -> T {
    fatalError("not yet implemented!")
  }

  public func reduce<R>(
    _ callbackFn: (
      _ accumulator: R, _ currentValue: T
    ) throws -> R, _ initialValue: T
  ) rethrows -> R {
    fatalError("not yet implemented!")
  }

  public func reduce(
    _ callbackFn: (
      _ accumulator: T, _ currentValue: T
    ) throws -> T
  ) rethrows -> T {
    fatalError("not yet implemented!")
  }
}

public typealias TsReadonlyArray<T> = SwReadonlyArray<T>
public typealias TsArray<T> = SwArray<T>
public typealias SwList<T> = SwReadonlyArray<T>
public typealias TsList<T> = SwReadonlyArray<T>
