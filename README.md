# chat-android

The Android app (React Native, Android 10 and later). Protocol, encryption, state and texts come from the web page's sources in the
`chat-front` submodule; only what a browser has and Android does not is replaced, in `src/platform/`.

This is the verification build: self-checks and a call audio test screen, not the app yet.

## Run

In VS Code press F5, or run `node scripts/dev.mjs`: it takes a phone connected by USB (with USB debugging on), else opens the
emulator, then builds, installs, starts the bundler and opens the app.

## Build

Needs Node 24, JDK 17, the Android SDK (platform 37.0, build-tools 37.0.0, NDK 28.2) and Rust with the Android targets.

```
git submodule update --init
npm ci
npm run interop                        # the native OPAQUE client against the web library
npm start                              # the bundler, for a debug build
cd android && ./gradlew assembleDebug
node scripts/device-test.mjs           # with a device or emulator connected, and a chat server checkout beside this one
```

A release build is signed with the key named by `CHAT_KEYSTORE`, `CHAT_KEYSTORE_PASSWORD`, `CHAT_KEY_ALIAS` and `CHAT_KEY_PASSWORD`,
and allows no screenshots. No key is kept in the repository.
