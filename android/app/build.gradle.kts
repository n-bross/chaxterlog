import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// The signing key lives outside the (public) repository. Losing it means installed apps can no longer be updated.
val signing = Properties().apply {
    val file = File(System.getProperty("user.home"), ".config/chaxterlog-android/signing.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

android {
    testOptions { unitTests.isIncludeAndroidResources = true }
    namespace = "de.nbross.chaxterlog"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "de.nbross.chaxterlog"
        minSdk = 26
        targetSdk = 36
        versionCode = 8
        versionName = "1.7.0"
    }
    signingConfigs {
        if (signing.isNotEmpty()) create("release") {
            storeFile = file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }
    buildTypes {
        // Test builds talk to the dev database, so taps while testing never reach the real statistics.
        debug {
            applicationIdSuffix = ".debug"
            buildConfigField("String", "API", "\"https://calculating-tapir-450.eu-west-1.convex.site/api/v1\"")
        }
        release {
            buildConfigField("String", "API", "\"https://chaxterlog.jufo-grafing.de/api/v1\"")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("sh.calvin.reorderable:reorderable:3.1.0")
    implementation("com.google.android.gms:play-services-location:21.4.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.16")
    // The Android stub of org.json only throws in local tests.
    testImplementation("org.json:json:20250517")
}
