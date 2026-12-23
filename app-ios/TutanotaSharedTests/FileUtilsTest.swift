import Foundation
import Testing

@testable import TutanotaSharedFramework

struct FileUtilsTest {
	@Test func testSanitizeFilenameUnixChars() {
		let filename = "../test.jpg"
		#expect(sanitize(filename: filename) == ".._test.jpg")
	}
	@Test func testSanitizeFilenameUnicodeControlChars() {
		let filename = "test\u{000A}.jpg"
		#expect(sanitize(filename: filename) == "test_.jpg")
	}
	@Test func testSanitizeFilenameTrailingSpace() {
		let filename = "test.jpg "
		#expect(sanitize(filename: filename) == "test.jpg_")
	}
	@Test func testSanitizeFilenameTrailingPeriod() {
		let filename = "test.jpg."
		#expect(sanitize(filename: filename) == "test.jpg_")
	}
	@Test func testSanitizeFilenameDoubleQuote() {
		let filename = "test\"quoted\".jpg"
		#expect(sanitize(filename: filename) == "test_quoted_.jpg")
	}
}
