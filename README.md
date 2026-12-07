# localreel-android

The Android client for a LocalReel server: a native Expo/React Native app that
opens the library on the phone, plays it with the system video pipeline, and
keeps a native, mobile-first surface instead of a browser tab.

The app talks to a LocalReel server on the same Wi-Fi. It stores one server
address and one device token in the Android keystore; there is no cloud account,
no analytics and no upload path.

## What it does

- **Connect** — enter the address shown in LocalReel → Console → Settings, then
  sign in with a LocalReel account. The server issues a device token; the app
  never stores the password.
- **Home** — a continue-watching hero, the rest of the queue, series, and the
  latest additions.
- **Library** — search, All / Continue / Saved filters, an authenticated poster
  grid and incremental paging.
- **Flow** — a vertical, snap-scrolling feed. Tap to pause, double-tap to like,
  hold for 2×, drag the bottom bar to seek. Only the visible card mounts a
  player; swiping away releases it.
- **Show** — a show's poster, progress and episode wall; tap an episode to play.
- **Watch** — the native player with a custom overlay: play/pause, seek, mute,
  fullscreen, next episode, resume from the server position, and progress saved
  back to the signed-in account.
- **Settings** — the *Screening room* and *Daylight* themes, four accents, a
  language choice (phone language / English / 中文), playback preferences,
  keep-screen-on and an HLS-first compatible mode. Disconnecting revokes the
  token.
- **Language** — the app follows the phone on first start (a Chinese phone opens
  in Chinese), and Settings can pin English or 中文. Every screen is translated.
- **Volume** — the single-file player has a level bar beside mute, and the level
  is remembered.

The UI is built from LocalReel's tokens. The palette is **not** declared in
this repository: `src/theme.ts` derives it from `vendor/design/native/tokens.ts`,
the same generated output the web app and the desktop shell read, so a colour
change is one edit in `localreel-design`. `src/design.test.ts` enforces it -- any
`#hex` or `rgba(...)` left in `src/` fails the suite.

```powershell
cd ..\localreel-design; node build.mjs
cd ..\localreel-android
Copy-Item ..\localreel-design\dist\native\tokens.ts vendor\design\native\ -Force
Copy-Item ..\localreel-design\dist\manifest.json vendor\design\ -Force
Copy-Item ..\localreel-design\dist\.hash vendor\design\ -Force
npm test
```

## TikLocal / LumaFold attribution

The interaction model and several layout ideas are adapted from
[ChanMo/TikLocal](https://github.com/ChanMo/TikLocal), whose native client
(LumaFold) is MIT-licensed:

- the full-screen Flow with tap / double-tap / hold-to-speed / drag-to-seek;
- the section-and-card mobile settings page, theme previews and accent dots;
- the large serif titles, kicker labels and card rhythm;
- the "connect to your own server, no cloud" framing.

The code here is an independent React Native implementation. It does not copy
TikLocal's source; the names, colours, server protocol and product are
LocalReel's. TikLocal's MIT licence permits reuse; this note is the attribution.

## How it talks to the server

Every request carries `Authorization: Bearer <device token>`. That matters for
video: ExoPlayer makes its own Range and HLS requests, and it cannot share a
browser cookie jar. The server accepts the token instead of a session cookie and
skips CSRF for it, because browsers never attach a bearer token automatically.

| Endpoint | Use |
| --- | --- |
| `POST /api/v1/auth/device` | exchange username/password for a device token |
| `POST /api/v1/auth/device/revoke` | forget this phone's token |
| `GET /api/v1/auth/me` | validate the stored token |
| `GET /api/v1/feed` | Home and Flow |
| `GET /api/v1/media` | search and paging |
| `GET /api/v1/series`, `/series/:id` | shows and episodes |
| `POST /api/v1/media/:id/playback` | direct / transcode / HLS decision |
| `GET /api/v1/media/:id/stream` | authenticated media with Range |
| `GET/PUT /api/v1/media/:id/state` | resume position, likes and favourites |
| `GET /thumbnails/:path` | authenticated posters |

The console (Accounts → Paired devices) lists every paired phone and can sign
one out immediately. Changing an account's password also ends its device tokens.

## Develop

Requirements: Node 22, JDK 17 and the Android SDK (platform 36, build-tools
36.1.0, NDK 27.1.12297006, CMake 3.22.1 — the same set as the other native
builds). The first build downloads Gradle and the Expo native project.

The generated project pins a **JDK 17 toolchain**. Install a JDK 17 and make it
visible to Gradle (`JAVA_HOME`, or `org.gradle.java.installations.paths` in
`android/gradle.properties`); Gradle will not download one for you.

```powershell
npm install
npx expo prebuild --platform android
npm run android        # installs a debug build on a connected device/emulator
```

`expo run:android` needs a device or an emulator. An emulator can be started
from Android Studio or with the SDK's `emulator -avd <name>` before the build.

For a standalone APK with the JavaScript bundled in (no Metro):

```powershell
npx expo prebuild --platform android
cd android
.\gradlew assembleRelease
# app\build\outputs\apk\release\app-release.apk
```

The generated release build signs with the local debug keystore so the APK can
be installed for testing; replace that signing config before distributing it.

## Releases

The app is released independently of the desktop product: a tag `v<version>` in
this repository builds the APK on GitHub Actions and publishes it here, with a
`SHA256SUMS.txt`, under **Releases**. The workflow pins the Gradle wrapper to
9.3.1 after `expo prebuild`, because Expo's template asks for 9.5.1 and that
Gradle's Kotlin metadata is newer than the compiler React Native uses.

The published APK is `arm64-v8a` and debug-signed, which is enough to sideload
and to update in place; it is not a Play Store artifact. A push to `main` only
runs the type check and the unit tests, and a manual run builds the APK without
publishing it.
The `android/` directory is generated by `expo prebuild` and is not tracked.

Start the server in development mode first (port 3101, `.dev-data/`):

```powershell
cd ..\localreel-core
.\scripts\dev.ps1
```

The phone must be on the same network and the server's LAN access must be
enabled (Console → Settings → Allow other devices). A LAN server normally uses
plain HTTP; the app enables cleartext traffic for that local address and stores
the token in the platform keystore.

### Checks

```powershell
npm run typecheck
npm test
```

## Layout

```text
App.tsx                  splash → connect → tabs, root stack (Show / Watch)
app.config.ts            Android package, cleartext LAN, icons
src/
  api.ts                 bearer client, URL normalisation, asset URLs
  AppContext.tsx         connection, preferences and theme provider
  playback.ts            prepare + poll, absolute playback URL
  preferences.ts         theme/accent/playback preferences
  storage.ts             server + token in SecureStore
  theme.ts               cinema/paper palettes, accents, spacing and type
  components/            Text, Button, Field, Screen, MediaCard, EmptyState…
  screens/               Connect, Home, Library, Flow, Show, Watch, Settings
```

## Not in this build

- QR pairing and automatic LAN discovery; connect by address + password today.
- Offline downloads and a local-only library; the app is a client for the
  server's library.
- Administration (sources, jobs, cache, backups); the responsive web console
  remains the place for those.
- iOS. The project is configured for Android; the shared Expo source would run
  on iOS after a separate prebuild and native review.

## Licence

Apache-2.0, like the rest of LocalReel. TikLocal/LumaFold is MIT; see the
attribution above.
