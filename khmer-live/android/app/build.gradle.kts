import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

/*
 * Release signing. The key NEVER lives in the repository. It is read from
 *   1. android/keystore.properties (gitignored):  storeFile=…  storePassword=…  keyAlias=…  keyPassword=…
 *   2. or the environment: KL_KEYSTORE_FILE, KL_KEYSTORE_PASSWORD, KL_KEY_ALIAS, KL_KEY_PASSWORD
 * (the GitHub workflow .github/workflows/khmer-live-android-release.yml uses 2.).
 * Without either, `assembleRelease` fails with a clear message; debug builds are unaffected.
 * See docs/ANDROID_RELEASE.md.
 */
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.isFile) f.inputStream().use { load(it) }
}
fun signingValue(prop: String, env: String): String? =
    (keystoreProps.getProperty(prop) ?: System.getenv(env))?.takeIf { it.isNotBlank() }
val releaseStoreFile = signingValue("storeFile", "KL_KEYSTORE_FILE")
val haveReleaseKey = releaseStoreFile != null && signingValue("storePassword", "KL_KEYSTORE_PASSWORD") != null &&
    signingValue("keyAlias", "KL_KEY_ALIAS") != null

// Version: raised for every published update (the updater only installs a HIGHER versionCode).
// Scheme: major*10000 + minor*100 + patch (3.0.0 → 30000, 3.0.1 → 30001), as in server-php/updates/android.json.sample.
// CI may override with -PklVersionCode=… -PklVersionName=…
val klVersionCode = (findProperty("klVersionCode") as String?)?.toIntOrNull() ?: 41000
val klVersionName = (findProperty("klVersionName") as String?) ?: "4.1.0"

android {
    namespace = "com.chandyhack.khmerlive"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.chandyhack.khmerlive"
        minSdk = 29 // AudioPlaybackCapture exists from Android 10
        targetSdk = 36
        versionCode = klVersionCode
        versionName = klVersionName
        // Samsung phones and tablets are ARM; leaving out x86 halves the size of the Azure Speech libraries.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
        // The web app the shell hosts. Changeable on the phone in the native "advanced" screen.
        buildConfigField("String", "DEFAULT_WEB_URL", "\"https://live.chandyhack.com/\"")
    }

    signingConfigs {
        create("release") {
            if (haveReleaseKey) {
                storeFile = rootProject.file(releaseStoreFile!!).let { if (it.isFile) it else file(releaseStoreFile) }
                storePassword = signingValue("storePassword", "KL_KEYSTORE_PASSWORD")
                keyAlias = signingValue("keyAlias", "KL_KEY_ALIAS")
                keyPassword = signingValue("keyPassword", "KL_KEY_PASSWORD") ?: signingValue("storePassword", "KL_KEYSTORE_PASSWORD")
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false // the Azure Speech SDK uses JNI + reflection; shrinking it was never tested on a device
            if (haveReleaseKey) signingConfig = signingConfigs.getByName("release")
        }
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.isIncludeAndroidResources = true // Robolectric tests load the real resources
        unitTests.all {
            // the integration test starts the real PHP backend from ../../server-php
            it.systemProperty("khmerlive.phpDir", rootProject.projectDir.resolve("../server-php").canonicalPath)
            it.testLogging { events("failed", "skipped") }
            it.maxHeapSize = "2g"
            // Robolectric downloads its Android jars from Maven Central at test time; behind a rate-limited
            // egress (HTTP 429) point it at a mirror: ROBOLECTRIC_REPO_URL=https://maven-central.storage-download.googleapis.com/maven2
            System.getenv("ROBOLECTRIC_REPO_URL")?.let { url -> it.systemProperty("robolectric.dependency.repo.url", url) }
            // 4.1: PreviewRenderTest writes PNG previews of the native screens into docs/screenshots/4.1 ONLY with
            // KL_RENDER_PREVIEWS=1 or -PrenderPreviews; a normal test run skips it and writes nothing.
            val renderPreviews = System.getenv("KL_RENDER_PREVIEWS") == "1" || project.hasProperty("renderPreviews")
            it.systemProperty("kl.renderPreviews", if (renderPreviews) "1" else "0")
            it.systemProperty("kl.previewDir", rootProject.projectDir.resolve("../docs/screenshots/4.1").canonicalPath)
        }
    }
    lint {
        abortOnError = true // 0 errors is required; warnings are listed in the report
        checkReleaseBuilds = false
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
        // 3.8: ML Kit brings androidx.appcompat in transitively, which adds its UseAppTint check. The app uses plain
        // platform Activities and views (no AppCompat), where android:tint is the correct attribute.
        disable += "UseAppTint"
    }
    packaging {
        resources.excludes += setOf("META-INF/*.kotlin_module", "META-INF/AL2.0", "META-INF/LGPL2.1")
        // 4.0: the Speech SDK's keyword-spotting extension ("Hey …" wake words) is never used (no
        // KeywordRecognizer anywhere; the microphone is on only after a tap) — about 4.5 MB less.
        jniLibs.excludes += setOf("**/libMicrosoft.CognitiveServices.Speech.extension.kws.so", "**/libMicrosoft.CognitiveServices.Speech.extension.kws.ort.so")
    }
}

// Fail early and clearly instead of producing an unsigned or wrongly signed release APK.
tasks.matching { it.name == "assembleRelease" || it.name == "packageRelease" }.configureEach {
    doFirst {
        if (!haveReleaseKey) throw GradleException(
            "No release key. Create android/keystore.properties or set KL_KEYSTORE_FILE, KL_KEYSTORE_PASSWORD, " +
                "KL_KEY_ALIAS, KL_KEY_PASSWORD — see khmer-live/docs/ANDROID_RELEASE.md",
        )
    }
}

dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    // Official Azure AI Speech SDK (Khmer neural voices). Used only with a 10-minute token from api/token.php.
    implementation("com.microsoft.cognitiveservices.speech:client-sdk:1.53.1")
    // FileProvider only (sharing exported documents with Telegram / e-mail / Files)
    implementation("androidx.core:core:1.18.0")
    // 3.8 camera translation: Google ML Kit text recognition, ON THE DEVICE and free (no key, no request, no charge).
    // All five scripts (Latin, Chinese, Japanese, Korean, Devanagari) are the unbundled models that Google Play
    // services downloads once (the bundled Latin model added ~18 MB of native code to every update; measured 58.8 MB
    // vs 34.6 MB). Until a model is there the app says so (`model_unavailable`) and sends nothing. Khmer, Thai,
    // Cyrillic and Arabic are not supported by ML Kit: those go to the server's vision path on Translate.
    implementation("com.google.android.gms:play-services-mlkit-text-recognition:19.0.1")
    implementation("com.google.android.gms:play-services-mlkit-text-recognition-chinese:16.0.2")
    implementation("com.google.android.gms:play-services-mlkit-text-recognition-japanese:16.0.2")
    implementation("com.google.android.gms:play-services-mlkit-text-recognition-korean:16.0.2")
    implementation("com.google.android.gms:play-services-mlkit-text-recognition-devanagari:16.0.2")

    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    // android.jar only has stubs of org.json; unit tests need a real implementation
    testImplementation("org.json:json:20260814")
    // JVM tests of Android components (bridge origin checks, share intents, notifications, web shell)
    testImplementation("org.robolectric:robolectric:4.18.1")
}
