# chat-android

The Android app (React Native, Android 10 and later). Protocol, encryption, state and texts come from the web page's sources in the
`chat-front` submodule; only what a browser has and Android does not is replaced, in `src/platform/`.

## Run

In VS Code press F5, or run `node scripts/dev.mjs`: it takes a phone connected by USB (with USB debugging on), else opens the
emulator, then builds, installs, starts the bundler and opens the app.

## Build

Needs Node 24, JDK 17, the Android SDK (platform 37.0, build-tools 37.0.0, NDK 28.2) and Rust with the Android targets.

```
git submodule update --init
npm ci
npm test && npm run typecheck
npm run interop                        # the native OPAQUE client against the web library
npm start                              # the bundler, for a debug build
cd android && ./gradlew assembleDebug
```

A release build is signed with the key named by `CHAT_KEYSTORE`, `CHAT_KEYSTORE_PASSWORD`, `CHAT_KEY_ALIAS` and `CHAT_KEY_PASSWORD`,
and allows no screenshots. No key is kept in the repository.

The sign-in page is typed on the app's own keyboard (`src/ui/SecureKeyboard.tsx`), so that no keyboard app sees a password. The app looks for
a newer release by itself, downloads it, and installs it only after the person agrees (`src/app/update.ts`); a package is accepted only
when it carries the signature of the app that is installed.

Server addresses are build variables (`VITE_CHAT_API`, `VITE_CHAT_WS`, `VITE_CHAT_ORIGIN`, ...), taken in the workflow from the
repository variables. A debug build with none talks to a server on `localhost:8788` of the connected computer.
