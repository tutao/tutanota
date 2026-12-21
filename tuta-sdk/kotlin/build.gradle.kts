plugins {
	// declared once at the root so all subprojects use the same Kotlin plugin version
	alias(libs.plugins.kotlinJvm) apply false
}

allprojects {
	// consumers using includeBuild() get de.tutao:lang-api substituted with :lang-api by group:name
	group = "de.tutao"
	version = "1.0.0"
}