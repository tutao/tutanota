package de.tutao.tutashared

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class FileUtilsTest {
	@Test
	fun testSanitizeFilenameUnixChars() {
		val filename = "../test.jpg"
		assertEquals(".._test.jpg", sanitizeFilename(filename))
	}

	@Test
	fun testSanitizeFilenameUnicodeControlChars() {
		val filename = "test\u000A.jpg"
		assertEquals("test_.jpg", sanitizeFilename(filename))
	}

	@Test
	fun testSanitizeFilenameTrailingSpace() {
		val filename = "test.jpg "
		assertEquals("test.jpg_", sanitizeFilename(filename))
	}

	@Test
	fun testSanitizeFilenameTrailingPeriod() {
		val filename = "test.jpg."
		assertEquals("test.jpg_", sanitizeFilename(filename))
	}

	@Test
	fun testSanitizeFilenameDoubleQuote() {
		val filename = "test\"quoted\".jpg"
		assertEquals("test_quoted_.jpg", sanitizeFilename(filename))
	}

	@Test
	fun testGetNonClobberingFileName() {
		assertEquals("test.jpg", getNonClobberingFileName(listOf(), "test.jpg"))
	}

	@Test
	fun `testGetNonClobberingFileName returns suffixed name when provided name is already taken`() {
		assertEquals("test (1).jpg", getNonClobberingFileName(listOf("test.jpg"), "test.jpg"))
	}

	@Test
	fun `testGetNonClobberingFileName returns next suffixed name when provided and suffixed names are already taken`() {
		assertEquals("test (2).jpg", getNonClobberingFileName(listOf("test.jpg", "test (1).jpg"), "test.jpg"))
	}

	@Test
	fun `testIsAncestorOf direct`() {
		assertEquals(true, File("/path/to/dir").isAncestorOf("/path/to/dir/file"))
	}

	@Test
	fun `testIsAncestorOf unrelated`() {
		assertEquals(false, File("/path/to/dir").isAncestorOf("/some/other/path"))
	}

	@Test
	fun `testIsAncestorOf relative but inside`() {
		assertEquals(true, File("/path/to/dir").isAncestorOf("/path/to/dir/subdir/../file"))
	}

	@Test
	fun `testIsAncestorOf relative outside`() {
		assertEquals(false, File("/path/to/dir").isAncestorOf("/path/to/dir/subdir/../../file"))
	}
}