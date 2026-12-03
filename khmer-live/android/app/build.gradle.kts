plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.chandyhack.khmerlive"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.chandyhack.khmerlive"
        minSdk = 29 // AudioPlaybackCapture exists from Android 10
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        // Samsung phones and tablets are ARM; leaving out x86 halves the size of the Azure Speech libraries.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.all {
            // the integration test starts the real PHP backend from ../../server-php
            it.systemProperty("khmerlive.phpDir", rootProject.projectDir.resolve("../server-php").canonicalPath)
            it.testLogging { events("failed", "skipped") }
        }
    }
    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
    packaging {
        resources.excludes += setOf("META-INF/*.kotlin_module", "META-INF/AL2.0", "META-INF/LGPL2.1")
    }
}

dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    // Official Azure AI Speech SDK (Khmer neural voices). Used only with a 10-minute token from api/token.php.
    implementation("com.microsoft.cognitiveservices.speech:client-sdk:1.53.1")

    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    // android.jar only has stubs of org.json; unit tests need a real implementation
    testImplementation("org.json:json:20260814")
}
