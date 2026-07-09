import com.vanniktech.maven.publish.SonatypeHost

plugins {
    kotlin("jvm") version "2.0.20"
    kotlin("plugin.serialization") version "2.0.20"
    // Handles Central Portal upload, GPG signing, and sources/javadoc jars.
    id("com.vanniktech.maven.publish") version "0.30.0"
}

group = "io.github.gauthamchinna"
version = "0.1.0"

repositories {
    mavenCentral()
}

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    testImplementation(kotlin("test"))
}

kotlin {
    jvmToolchain(17)
}

tasks.test {
    useJUnitPlatform()
    testLogging { events("passed", "failed", "skipped") }
}

mavenPublishing {
    // automaticRelease = false → the release is staged on Central Portal for a
    // manual "Publish" click. Flip to true once you trust the pipeline.
    publishToMavenCentral(SonatypeHost.CENTRAL_PORTAL, automaticRelease = false)
    signAllPublications()

    coordinates("io.github.gauthamchinna", "launchsoftly", "0.1.0")

    pom {
        name.set("LaunchSoftly Kotlin SDK")
        description.set(
            "LaunchSoftly feature-flag client SDK for the JVM. Streams flags from " +
                "the gateway and evaluates them locally and synchronously.",
        )
        url.set("https://github.com/GauthamChinna/launchsoftly")
        inceptionYear.set("2026")
        licenses {
            license {
                name.set("MIT License")
                url.set("https://opensource.org/licenses/MIT")
                distribution.set("repo")
            }
        }
        developers {
            developer {
                id.set("GauthamChinna")
                name.set("Gautham")
                email.set("gautham.soft@gmail.com")
            }
        }
        scm {
            url.set("https://github.com/GauthamChinna/launchsoftly")
            connection.set("scm:git:git://github.com/GauthamChinna/launchsoftly.git")
            developerConnection.set("scm:git:ssh://git@github.com/GauthamChinna/launchsoftly.git")
        }
    }
}
