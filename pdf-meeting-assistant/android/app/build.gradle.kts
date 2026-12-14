import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing: the keystore and its passwords are NEVER in the repository. They are read from a
// keystore.properties file whose path is given by CHANDY_KEYSTORE_PROPERTIES (or android/keystore.properties,
// which .gitignore excludes). Every future APK must be signed with the SAME key, or Android refuses to update the
// installed app (see docs/V4.0-ANDROID-SIGNING.md).
val ksFile = rootProject.file(System.getenv("CHANDY_KEYSTORE_PROPERTIES") ?: "keystore.properties")
val ks = Properties().apply { if (ksFile.exists()) ksFile.inputStream().use { load(it) } }

android {
    namespace = "com.chandyhack.chandydocument"
    compileSdk = 36

    defaultConfig {
        // FIXED FOREVER: changing applicationId makes a different app (no update, data not carried over)
        applicationId = "com.chandyhack.chandydocument"
        minSdk = 26
        targetSdk = 36
        // versionCode = major*10000 + minor*100 + patch; must grow with every APK
        versionCode = 40002
        versionName = "4.0.2"
        buildConfigField("String", "SITE", "\"https://chandyhack.com\"")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (ks.getProperty("storeFile") != null) {
            create("release") {
                storeFile = rootProject.file(ks.getProperty("storeFile"))
                storePassword = ks.getProperty("storePassword")
                keyAlias = ks.getProperty("keyAlias")
                keyPassword = ks.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
        }
        debug {
            applicationIdSuffix = ".debug"      // a test build installs beside the real app, never over it
            versionNameSuffix = "-debug"
        }
        // Emulator end-to-end tests only: the same app pointed at a local test server (tests/run-local-port.sh 5,
        // reached through "adb reverse tcp:8350 tcp:8350", so the page is a secure context on 127.0.0.1). Own app ID,
        // debug-signed, never released. Its cleartext exception lives in src/e2e/res/xml (127.0.0.1 only).
        create("e2e") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".e2e"
            versionNameSuffix = "-e2e"
            buildConfigField("String", "SITE", "\"http://127.0.0.1:8350\"")
            matchingFallbacks += listOf("debug")
        }
    }

    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    lint {
        abortOnError = true
        checkReleaseBuilds = true
        // "a newer library exists" depends on the day of the build, not on the code; library updates are a
        // deliberate step (newer AndroidX releases need a newer Android Gradle plugin)
        disable += setOf("GradleDependency", "NewerVersionAvailable")
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("androidx.webkit:webkit:1.15.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
}
