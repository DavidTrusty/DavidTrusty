plugins { id("com.android.application") }
android { namespace = "t.probe"; compileSdk = 36
  defaultConfig { applicationId = "t.probe"; minSdk = 26; targetSdk = 35; versionCode = 1; versionName = "1" }
  flavorDimensions += "q"
  // each flavour = a host app with a typical <queries> pattern (see README)
  productFlavors {
    create("gmail") { dimension = "q"; applicationIdSuffix = ".gmail" }          // copy of Gmail's queries
    create("none") { dimension = "q"; applicationIdSuffix = ".none" }            // no queries at all
    create("send") { dimension = "q"; applicationIdSuffix = ".send" }            // "share to" apps (SEND text/plain)
    create("processtext") { dimension = "q"; applicationIdSuffix = ".processtext" } // declares PROCESS_TEXT
    create("browser") { dimension = "q"; applicationIdSuffix = ".browser" }      // only finds browsers
  }
  lint { abortOnError = false; checkReleaseBuilds = false } }
