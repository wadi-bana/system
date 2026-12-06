plugins {
    id("com.android.application")
}

android {
    namespace = "com.wadibina.admin"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.wadibina.admin"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        buildConfigField("String", "ADMIN_URL", "\"https://wadi-bana.github.io/system/\"")
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
