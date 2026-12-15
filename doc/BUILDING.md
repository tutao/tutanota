## Building and running your own Tuta Mail web client

You can build your own Tuta Mail client and run it locally. Remember that you have to update your Tuta Mail client on
your own. If you prefer the auto-update feature, you can use the official [mail](https://app.tuta.com) client.

Instructions here will produce a *release* version of the client. For *debug* version see [HACKING.md](./HACKING.md).

#### Pre-requisites:

* An up-to-date version of Git is installed
* Node.js (check package.json `engines` field for the version)
* Emscripten 3.1.59
* WASM2JS (included in binaryen, sometimes includes with emscripten)
* Cargo & Rust (1.80 up)

#### Build steps:

1. Clone the repository: `git clone https://github.com/tutao/tutanota.git`
2. Switch into the repository directory: `cd tutanota`
3. Checkout the latest web release tag: `git checkout tutanota-release-xxx`
4. Initialize liboqs and argon2 submodules: `git submodule init`
5. Synchronize submodules: `git submodule sync --recursive`
6. Update submodules: `git submodule update`
7. run `npm ci` to install dependencies.
8. Build the web part: `node webapp prod`
9. Switch into the build directory: `cd build`
10. Run the local server e.g. `npx serve build -s -p 9000` or `python -m SimpleHTTPServer 9000`.
11. Open `localhost:9000` with your favorite browser (tested: Firefox, Chrome/Chromium, Safari).

> If you try building without initializing the submodules, you might end up with
> the following error:
>
> ```
> Build error: Error: Could not load wasm-loader:liboqs.wasm (imported by src/applications/common/api/worker/facades/KyberFacade.ts): Command failed: make -f Makefile_liboqs build
> liboqs/src/kem/kem.c:12:10: fatal error: 'oqs/oqs.h' file not found
> ```
>
> Just delete the `libs/webassembly/include` directory and re-build.

## Building and running your own Tuta Mail Android app

If you build and install the Tuta Mail Android app by yourself, keep in mind that you will not get updates
automatically. If you prefer the auto-update feature, download the app from the Google Play Store or F-Droid. The APK is
also published on the GitHub releases page https://github.com/tutao/tutanota/releases. You can
add https://github.com/tutao/tutanota/releases.atom to your feed reader to get notified about available updates.

#### Pre-requisites:

* An up-to-date version of Git is installed
* Node.js (check package.json `engines` field for the version)
* An up-to-date version of the Android SDK is installed

#### Build steps:

1. Clone the repository: `git clone https://github.com/tutao/tutanota.git`
2. Switch into the Tutanota directory: `cd tutanota`
3. Checkout the latest android release tag: `git checkout tutanota-android-release-xxx`
4. Initialize liboqs and argon2 submodules: `git submodule init`
5. Synchronize submodules: `git submodule sync --recursive`
6. Update submodules: `git submodule update`
7. Install dependencies: `npm ci`
8. Create a keystore if you don't have one:
   `keytool -genkey -noprompt -keystore MyKeystore.jks -alias tutaKey -keyalg RSA -keysize 2048 -validity 10000 -deststoretype pkcs12 -storepass CHANGEME -keypass CHANGEME -dname "CN=com.example"`
9. run
   `APK_SIGN_ALIAS="tutaKey" APK_SIGN_STORE='MyKeystore.jks' APK_SIGN_STORE_PASS="CHANGEME" APK_SIGN_KEY_PASS="CHANGEME" node android`

10. Install the app on your device: `adb install -r <path-to-apk>` (path as printed by the build script)

## Building and running your own Tuta Mail iOS app

If you build and install the Tuta Mail iOS app by yourself, keep in mind that you will not get updates automatically.
If you prefer the auto-update feature, download the app from the App Store. The IPA is also published on the GitHub
releases page https://github.com/tutao/tutanota/releases.

The iOS app is a native shell around the web client: at runtime it loads the web app from a folder that is bundled
into the app (`build/` for Mail, `build-calendar-app/` for Calendar, `build-drive-app/` for Drive). Building the
Xcode project alone is therefore not enough — you first have to build the web part into that folder with `node ios`
(see step 9). If that folder is empty or missing, the app builds and shows the splash screen, then a blank screen,
because there is nothing for the web view to load.

#### Pre-requisites:

* macOS with a recent version of Xcode installed (the minimum deployment target is iOS 16.0)
* An up-to-date version of Git is installed
* Node.js (check package.json `engines` field for the version)
* Emscripten 3.1.59 and WASM2JS (see the web client pre-requisites above; `node ios` builds the web part, including
  the WASM dependencies)
* Cargo & Rust (check `rust-version` in [Cargo.toml](../Cargo.toml)) with the iOS targets installed, e.g.
  `rustup target add aarch64-apple-ios aarch64-apple-ios-sim` (Xcode builds the Rust `tutasdk` framework as part of
  the app build)
* XcodeGen (at least 2.41.0) and optionally SwiftLint and swift-format, e.g. `brew install xcodegen swiftlint swift-format`
* Your own Apple developer team for signing when building for a real device. The projects are configured for Tutao's
  team, which you cannot use (see step 8).

#### Build steps:

1. Clone the repository: `git clone https://github.com/tutao/tutanota.git`
2. Switch into the Tutanota directory: `cd tutanota`
3. Checkout the latest iOS release tag: `git checkout tutanota-ios-release-xxx`
4. Initialize liboqs and argon2 submodules: `git submodule init`
5. Synchronize submodules: `git submodule sync --recursive`
6. Update submodules: `git submodule update`
7. Install dependencies: `npm ci`
8. (Only needed to run the app under your own signing identity, e.g. on a real device) Point the project at your own
   team and bundle identifier **before** generating the Xcode projects in step 11. In `app-ios/mail-project.yml`
   (and in `app-ios/calendar-project.yml` / `app-ios/drive-project.yml` if you build those apps) change
   `DEVELOPMENT_TEAM` (currently Tutao's `JKCH89Z3M9`) to your own team ID and `bundleIdPrefix` (currently
   `de.tutao.tutanota`) to a bundle identifier you control. The app extensions and frameworks derive their bundle
   identifiers from `bundleIdPrefix`, so they follow automatically. Do not edit the generated `*.xcodeproj` files
   instead: they are regenerated by XcodeGen and are not committed.
9. Build the web part for the iOS app: `node ios prod --app mail`
   (use `--app calendar` or `--app drive` for the other apps, and `test`, `local` or `host <url>` instead of `prod`
   to target a different server; see `buildSrc/ios.js`). This creates `build/` (Mail), `build-calendar-app/`
   (Calendar) or `build-drive-app/` (Drive) containing `index-app.html` and the bundled JavaScript. If the build
   runs out of memory, retry with `node --max-old-space-size=8192 ios prod --app mail`.
10. Create the remaining build directories if they do not exist yet:
    `mkdir -p build build-calendar-app build-drive-app`. Every generated Xcode project references one of these
    folders, and the workspace references all projects, so XcodeGen/Xcode fail if a folder is missing. Creating an
    *empty* folder only silences that error — it does not replace step 9.
11. Generate the Xcode projects: `npm run ios:generate-project`. This runs XcodeGen for the Mail, Calendar and Drive
    projects in `app-ios/` as well as for the Rust SDK project in `tuta-sdk/ios/`.
12. Open the workspace (not one of the `.xcodeproj` files) in Xcode: `open app-ios/tuta.xcworkspace`
13. Select a scheme and a simulator or device, then build and run. For the Mail app the schemes are `tuta debug`
    (Debug Development configuration, bundle identifier suffix `.debug`) and `tuta prod` (Debug Production
    configuration, i.e. built against the production server by step 9);
    Calendar and Drive have corresponding `calendar debug`/`drive debug` and `calendar prod`/`drive prod` schemes.
    Use a `Debug` scheme with automatic signing for your own builds: the `Release` configurations use manual
    signing with provisioning profiles managed by Tutao's Fastlane setup, which you do not have access to.
14. The first build takes a while because Xcode also compiles the Rust SDK (`tutasdk`) and the SQLCipher tokenizer.

After changing JavaScript/TypeScript code you have to repeat step 9 and rebuild the app in Xcode — Xcode does not
rebuild the web part on its own. After changing a `*-project.yml` file you have to repeat step 11 (and step 8 if it
sets the team or bundle identifier).

#### Troubleshooting:

* **Blank screen after the splash screen:** the native shell started, but the web view found nothing to load. Check
  that the folder for your app contains `index-app.html` (e.g. `build/index-app.html` for Mail), then repeat steps 9
  and 13. Note that `build/index.html` is removed on purpose when preparing the mobile build — `index-app.html` is
  the file the app loads.
* **Signing errors mentioning team `JKCH89Z3M9` or bundle identifier `de.tutao.tutanota`:** you are still using
  Tutao's configuration. Complete step 8 (in the `*-project.yml` files, not in the generated project), then repeat
  steps 11–13 and select your team for the app target under *Signing & Capabilities* in Xcode if prompted.

## Building and running your own Tuta Mail Desktop client

Keep in mind that your own build of Tuta Mail Desktop will not update automatically.

### Pre-requisites:

* An up-to-date version of Git is installed.
* Node.js (check package.json `engines` field for the version)

### Preparations:

0. Open a terminal.
1. Clone the repository: `git clone https://github.com/tutao/tutanota.git`.
2. Switch into the Tutanota directory: `cd tutanota`
3. Checkout the latest web release tag: `git checkout tutanota-release-xxx`
4. Initialize liboqs and argon2 submodules: `git submodule init`
5. Synchronize submodules: `git submodule sync --recursive`
6. Update submodules: `git submodule update`
7. Run `npm ci` to install dependencies.

### Build:

Run `node desktop prod --custom-desktop-release`.
The client is built for your current platform; add `--platform linux|win|mac` to build for another one.

The client for your platform will be in `artifacts/desktop/`. Note that you can add `--unpacked` to the build command to
skip the packaging of the installer. This will yield a directory in `build/desktop/` containing the client that can be
run without installation.

### Extra Notes:

The **windows** client uses a native dependency to enable MAPI Support. The source can be found
at https://github.com/tutao/mapirs. You can build it yourself before building the client and the build process will pick
the artifact up automatically if you structure the projects a such:

```
parent dir
├── mapirs
└── tutanota-3
```

Otherwise, the builder will load the current release from https://github.com/tutao/mapirs/releases/latest .