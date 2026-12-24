import LangApi
import Testing

/// Operators have to give the same result as in JavaScript.
struct SwNumberTests {
  @Test func remainder() {
    #expect(SwNumber(7) % SwNumber(3) == SwNumber(1))
    #expect(SwNumber(6) % SwNumber(3) == SwNumber(0))
    #expect(SwNumber(5.5) % SwNumber(2) == SwNumber(1.5))
  }

  @Test func remainderHasTheSignOfTheLeftSide() {
    #expect(SwNumber(-7) % SwNumber(3) == SwNumber(-1))
    #expect(SwNumber(7) % SwNumber(-3) == SwNumber(1))
  }

  @Test func remainderByZeroIsNaN() {
    let result = SwNumber(7) % SwNumber(0)
    #expect(result != result)
  }

  @Test func power() {
    #expect((SwNumber(2) ** SwNumber(3)) == SwNumber(8))
    #expect((SwNumber(2) ** SwNumber(-1)) == SwNumber(0.5))
  }

  @Test func assigningOperatorsMatchTheirPlainVersion() {
    var remainder = SwNumber(7)
    remainder %= SwNumber(3)
    #expect(remainder == SwNumber(7) % SwNumber(3))

    var power = SwNumber(2)
    power **= SwNumber(3)
    #expect(power == (SwNumber(2) ** SwNumber(3)))
  }
}
