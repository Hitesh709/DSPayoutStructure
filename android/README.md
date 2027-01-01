# PayoutStructure Android app

This Android WebView app opens the live PayoutStructure application at
https://payoutstructure.vercel.app/demo.

## Build from GitHub

1. Open the repository's Actions tab.
2. Select **Build Android APK**.
3. Select **Run workflow** on the main branch.
4. Open the completed workflow run.
5. Download the **PayoutStructure-Android-APK** artifact.
6. Extract the ZIP and install app-debug.apk on your Android phone.

This debug APK is installable for testing. It loads the live web application and requires an internet connection. The web app's browser-local storage is stored inside the Android WebView and is not a shared cloud database.
