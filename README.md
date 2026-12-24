# FlipBClip

A frame-by-frame drawing and animation studio for Windows, macOS, Linux and Android, with an iPhone/iPad project included. All apps share one codebase.

## Build the apps on GitHub

1. Create an empty GitHub repository and push this folder to its `main` branch. The **Check** workflow runs the tests.
2. Open **Actions > Build apps > Run workflow**. When it finishes, the installers are under **Artifacts** on the run page.
3. To publish a release with download links, push a version tag: `git tag v1.0.0 && git push origin v1.0.0`.

| App | File |
| --- | --- |
| Windows | `FlipBClip-x.y.z-Windows-Setup.exe`, or the portable `.exe` |
| macOS | `FlipBClip-x.y.z-macOS.dmg` (Intel and Apple silicon) |
| Linux | `.AppImage` and `.deb` |
| Android | `.apk`, plus an `.aab` for Google Play once signing is set up |
| iOS | unsigned `.ipa`, which must be signed with an Apple Developer account before it can be installed |

### Signing (optional)

Without these secrets the builds still work, but Windows and macOS warn about an unknown developer, and the Android file is a test APK. Each unsigned Android build may need the previous one uninstalled first, **which deletes its projects**, so set up the Android key before you rely on the app. Add secrets under **Settings > Secrets and variables > Actions**.

- **Android:** `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
  Make a key with `keytool -genkeypair -v -keystore release.jks -alias flipbclip -keyalg RSA -keysize 2048 -validity 10000`, then encode it with `base64 -w0 release.jks`. Keep a copy: updates must use the same key.
- **Windows:** `WIN_CSC_LINK` (base64 `.pfx`), `WIN_CSC_KEY_PASSWORD`.
- **macOS:** `MAC_CSC_LINK` (base64 `.p12`), `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.

The app ID is `com.flipbclip.app`. To change it, edit `capacitor.config.json`, `electron-builder.yml`, `android/app/build.gradle`, the Java package folder and the Xcode project. Google Play never lets you change it after the first upload.

## Work on it locally

Needs Node 22 or newer.

```sh
npm ci
npm run dev        # in a browser, with live reload
npm run desktop    # the desktop app
npm run android    # builds and syncs; then open android/ in Android Studio
npm test           # unit tests
npm run test:e2e   # full workflows in Chrome (run a build first; needs ffmpeg and CHROME_PATH)
```

## How it is organised

| Folder | What is in it |
| --- | --- |
| `src/engine` | Document model, timeline editing, brushes, fill, compositing, audio, video, playback, storage. No interface code. |
| `src/state` | The editor's operations, undo history, shortcuts, library, templates |
| `src/ui` | Desktop screens, panels, the drawing stage and the timeline |
| `src/ui/mobile` | Phone and tablet screens. Same engine and operations, separate layout. |
| `src/export` | MP4, WebM, GIF, PNG sequence, sprite sheet and `.flipb` project files |
| `desktop` | Electron shell |
| `android`, `ios` | Capacitor projects. `SpeechFilePlugin.java` gives Voice Maker the phone's own voices. |
| `tests`, `e2e` | Unit tests and end-to-end workflow tests |

A few rules the code relies on:

- The project is an immutable tree. An undo step is two references plus the pixels that changed.
- A layer is a track, and a drawing is a clip with a duration, so holding a frame never copies artwork. Groups are timelines inside clips.
- Pixels live outside the tree in `CelStore`, which packs drawings that haven't been used lately to stay within a memory budget.
- Every export goes through `paintFrame()`, which knows nothing about guides or onion skins, so they can't leak into a file.
- With sound, playback follows the audio clock. A late picture is skipped rather than letting sound drift.

## Good to know

- The phone layout is used in the Android and iOS apps, and in browser windows narrower than 700 pixels. In **Explore** and **Learn**, the dashed boxes are reserved space with nothing behind them yet (`src/ui/mobile/MobileHome.tsx`).
- Videos and GIFs made on a phone are also kept under **Movies**, and take storage until they are deleted there.
- Projects are stored on the device. Uninstalling the app or clearing its data deletes them. Use **Export project file** for backups and for moving work between phone and computer.
- **Magic Cut** works offline by outlining a box. The build also tries to bundle Google's MediaPipe model, which adds "point at it". If that download fails, the build carries on without it.
- **Voice Maker** uses the voices installed on the computer or Android phone. Linux needs `espeak-ng`. It isn't available on iOS; recording is.

## Third-party software

React, Zustand, Vite, Electron, Capacitor, lucide, fflate, gifenc, idb and h264-mp4-encoder (MIT or ISC); Mediabunny (MPL-2.0) and its AAC encoder, which contains FFmpeg code (LGPL); MediaPipe (Apache-2.0); IBM Plex, Merriweather, Oswald, Bangers, Caveat, Pacifico, Special Elite and Press Start 2P fonts (open font licences). Check their terms before you sell the app.
