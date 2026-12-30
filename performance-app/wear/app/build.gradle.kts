import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// The watch app carries the version of the phone app whose rules it holds.
val app = JsonSlurper().parse(file("../../package.json")) as Map<*, *>
val number = app["version"] as String

android {
    namespace = "com.nusagolf.ngshot"
    compileSdk = 37
    defaultConfig {
        applicationId = "com.nusagolf.ngshot"
        minSdk = 30 // Wear OS 3: Galaxy Watch4, Pixel Watch, TicWatch Pro 3 and later
        targetSdk = 35
        versionName = number
        versionCode = number.split(".").fold(0) { n, part -> n * 100 + part.toInt() }
    }
    signingConfigs {
        // For trying out only. Its password is no secret, so the test app has a name of its own (.test):
        // it can never take the place of the real one.
        create("tryout") {
            storeFile = file("../tryout.keystore")
            storePassword = "android"
            keyAlias = "tryout"
            keyPassword = "android"
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
        create("tryout") {
            initWith(getByName("release"))
            applicationIdSuffix = ".test"
            versionNameSuffix = "-test"
            signingConfig = signingConfigs.getByName("tryout")
            matchingFallbacks += "release"
        }
    }
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    testOptions.unitTests {
        isIncludeAndroidResources = true
        all {
            it.maxHeapSize = "2g"
            // Another place to get the Android image for the tests from, when Maven Central is busy.
            System.getenv("ROBOLECTRIC_REPO")?.let { url -> it.systemProperty("robolectric.dependency.repo.url", url) }
        }
    }
    lint { checkReleaseBuilds = false }
}

/** The phone app's rules and sync, bundled into one file. Needs `npm ci` in ../.. once. */
val brain = tasks.register<Exec>("brain") {
    workingDir = file("../..")
    commandLine("node", "scripts/build-wear.mjs")
    inputs.dir("../brain")
    inputs.dir("../../src/lib")
    inputs.files("../../scripts/build-wear.mjs", "../../.env.production")
    outputs.file("src/main/assets/brain.js")
}
tasks.named("preBuild") { dependsOn(brain) }

dependencies {
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.core:core-ktx:1.20.0")
    implementation("androidx.wear:wear:1.4.0")
    implementation("androidx.wear:wear-ongoing:1.1.1")
    implementation("androidx.wear.compose:compose-foundation:1.7.2")
    implementation("io.github.dokar3:quickjs-kt-android:1.1.5")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.18.1")
    testImplementation("androidx.test:core:1.7.0")
    testImplementation("androidx.compose.ui:ui-test-junit4:1.10.0")
}
// The tests run on this computer, so they need the engine for this computer.
configurations.matching { it.name.endsWith("UnitTestRuntimeClasspath") }.configureEach {
    resolutionStrategy.dependencySubstitution {
        substitute(module("io.github.dokar3:quickjs-kt-android")).using(module("io.github.dokar3:quickjs-kt-jvm:1.1.5"))
    }
}
