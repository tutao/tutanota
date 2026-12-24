plugins {
	distribution
	alias(libs.plugins.kotlinJvm)
}

dependencies {
	implementation(libs.kotlinReflect)
	implementation(libs.kotlinxCoroutines)
	testImplementation(libs.kotlinTest)
}

tasks.test {
	useJUnitPlatform()
}

tasks.register<JavaExec>("ktfmtFormat") {
	group = "formatting"
	description = "Reformats Kotlin sources in place with ktfmt."
	classpath = files("/opt/bin/ktfmt.jar")
	args("--kotlinlang-style", "src/main/kotlin")
}
