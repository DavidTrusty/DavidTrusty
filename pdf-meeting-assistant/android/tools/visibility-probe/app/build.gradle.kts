plugins { id("com.android.application") }
android { namespace = "t.probe"; compileSdk = 36
  defaultConfig { applicationId = "t.probe"; minSdk = 26; targetSdk = 35; versionCode = 1; versionName = "1" }
  lint { abortOnError = false; checkReleaseBuilds = false } }
