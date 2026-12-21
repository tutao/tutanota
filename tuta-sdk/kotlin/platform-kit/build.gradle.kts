// Kotlin code transpiled from src/platform-kit (app-env, utils) by ../tuta-transpiler.
// Sources in src/ are generated (see transpiler.config.json) and gitignored; do not edit them by hand.
plugins {
	alias(libs.plugins.kotlinJvm)
}

dependencies {
	// generated public signatures use lang-api types (KtString, KtArray, ...), so expose it to consumers
	api(project(":lang-api"))
	implementation(libs.kotlinReflect)
	implementation(libs.kotlinxCoroutines)
}

tasks.register<JavaExec>("ktfmtFormat") {
	group = "formatting"
	description = "Reformats Kotlin sources in place with ktfmt."
	classpath = files("/opt/bin/ktfmt.jar")
	args("--kotlinlang-style", "src/main/kotlin")
}
