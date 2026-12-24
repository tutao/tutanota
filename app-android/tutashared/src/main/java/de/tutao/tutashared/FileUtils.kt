package de.tutao.tutashared

import java.io.File

/**
 * Compares a filename to a list of filenames and finds the first number-suffixed
 * filename not already contained in the list.
 */
fun getNonClobberingFileName(takenFilenames: List<String>, providedChildName: String): String {
	val childName = sanitizeFilename(providedChildName)

	val file = File(childName)
	val base = file.nameWithoutExtension
	val ext = file.extension

	tailrec fun doGetNonClobberingFileName(
		siblings: List<String>,
		base: String,
		ext: String, suffix: Int = 0
	): String {
		val nameToTry = if (suffix == 0) {
			"$base.$ext"
		} else {
			"$base ($suffix).$ext"
		}
		if (siblings.firstOrNull { it == nameToTry } == null) {
			return nameToTry
		}
		// yay tail recursion
		return doGetNonClobberingFileName(siblings, base, ext, suffix + 1)
	}
	return doGetNonClobberingFileName(takenFilenames, base, ext)
}

// doing a tiny optimization to (hopefully) lazily compute the regexps
private object SanitizeRegexps {
	// / ? < > \ : * | "
	val illegalRe = "[/?<>\\:*|\"]".toRegex()

	// Unicode control codes
	val controlRe = "\\p{C}".toRegex()

	// trailing period in Windows file names
	// this is valid in linux but can't be checked from the browser
	val windowsTrailingRe = "[. ]+$".toRegex()
}

/** Make sure that the name is usable as a filename */
fun sanitizeFilename(filename: String): String {
	return filename
		.replace(SanitizeRegexps.illegalRe, "_")
		.replace(SanitizeRegexps.controlRe, "_")
		.replace(SanitizeRegexps.windowsTrailingRe, "_")
}

/** Checks if [path] is a direct or indirect child of [this]. */
fun File.isAncestorOf(path: String): Boolean = isAncestorOf(File(path))

/** Checks if [path] is a direct or indirect child of [this]. */
fun File.isAncestorOf(file: File): Boolean =
	// canonicalPath does resolve the symlinks which is not something we really want or need but there's no better
	// alternative at the moment
	file.canonicalPath.startsWith(this.canonicalPath)