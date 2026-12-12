plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "kz.zanqyzmeti.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "kz.zanqyzmeti.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 21
        versionName = "0.6.6"

        val configuredApi = project.findProperty("API_BASE_URL")?.toString()?.takeIf { it.isNotBlank() }
            ?: System.getenv("API_BASE_URL")?.takeIf { it.isNotBlank() }
            ?: "http://10.0.2.2:8080"
        val apiUrl = configuredApi.replace("\\", "\\\\").replace("\"", "\\\"")
        buildConfigField("String", "API_BASE_URL", "\"$apiUrl\"")

        fun firebaseConfigValue(name: String): String =
            project.findProperty(name)?.toString()?.takeIf { it.isNotBlank() }
                ?: System.getenv(name)?.takeIf { it.isNotBlank() } ?: ""
        fun quotedBuildValue(value: String): String =
            "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
        buildConfigField("String", "FIREBASE_API_KEY", quotedBuildValue(firebaseConfigValue("FIREBASE_API_KEY")))
        buildConfigField("String", "FIREBASE_APPLICATION_ID", quotedBuildValue(firebaseConfigValue("FIREBASE_APPLICATION_ID")))
        buildConfigField("String", "FIREBASE_PROJECT_ID", quotedBuildValue(firebaseConfigValue("FIREBASE_PROJECT_ID")))
        buildConfigField("String", "FIREBASE_SENDER_ID", quotedBuildValue(firebaseConfigValue("FIREBASE_SENDER_ID")))

        manifestPlaceholders["usesCleartextTraffic"] = "false"
    }

    buildTypes {
        debug {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
        }
        release {
            isMinifyEnabled = false
            manifestPlaceholders["usesCleartextTraffic"] = "false"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation(platform("com.google.firebase:firebase-bom:35.2.0"))
    implementation("com.google.firebase:firebase-messaging")
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
