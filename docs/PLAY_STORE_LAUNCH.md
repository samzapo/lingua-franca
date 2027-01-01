# Google Play Store Launch & Operations Guide

Practical checklist for building, publishing, and updating **Mixlingual** (Play Store listing: **Mixlingual Reader**, package ID `com.mixlingual.reader`) on Google Play as a clean, ad-free, privacy-first reader.

---

## Quick Answers

### 1. Do you need a custom domain?

**No.** You do **not** need a custom domain to build locally, run on Android devices, or publish **Mixlingual Reader** on Google Play.

- Free **GitHub Pages** hosts [`public/privacy.html`](../public/privacy.html) directly (e.g., `https://samzapo.github.io/lingua-franca/privacy.html`), which satisfies Google Play’s Privacy Policy URL requirement.
- Because the app ships with no ads or third-party trackers, no `app-ads.txt` or domain root verification is required.

### 2. How easy is it to ship cleanup or dictionary updates later?

Very easy — once your app is published on Google Play, regular updates do **not** require another 14-day closed test. We keep the **web app and Android app in exact parity** and tag every release in Git (e.g., `v0.2.0`):

1. Edit source code, phrases, or rebuild language packs (`scripts/build_spanish_dictionary.py`, `scripts/build_dictionary.py` + `scripts/clean_russian_dictionary.py`).
2. Bump `"version"` in `package.json` and matching `versionCode` (strictly increasing integer) + `versionName` in `android/app/build.gradle`.
3. Run tests, build, and sync Android (using `npm run android:sync`, which strips `packs/` from the Android asset bundle so packs remain opt-in downloads from GitHub Pages):
   ```bash
   npm test && npm run android:sync
   ```
4. Commit, tag (`git tag -a v0.2.0 -m "Release v0.2.0"`), and push `main` + the tag so GitHub Pages immediately deploys the exact same UI and updated `packs/*.json`:
   ```bash
   git push origin main --tags
   ```
5. Build a signed Android App Bundle (`.aab`) using the **same upload keystore**:
   ```bash
   cd android && JAVA_HOME="$HOME/ThirdParty/jdk-21" ANDROID_HOME="$HOME/Android/Sdk" ./gradlew bundleRelease
   ```
6. Upload the `.aab` to Google Play Console (**Release → Production → Create new release**), add release notes, and roll out. Review typically takes a few hours to a couple of days.

> **Tip:** Before uploading a dictionary update, confirm that `public/packs/es.json` and `public/packs/ru.json` still comply with [`DATA_LICENSE.md`](../DATA_LICENSE.md) (CC BY-SA 4.0) and check bundle size.

---

## 1. Local Android SDK & Signing Setup

On this development machine:

- **Java 21 JDK (for Gradle 8.14 / AGP 8.13):** `$HOME/ThirdParty/jdk-21` (`javac 21.0.13.1`, Eclipse Temurin)
- **Android SDK:** `$HOME/Android/Sdk` (contains `platforms/android-36`, `build-tools/36.0.0`, `build-tools/35.0.0`, `ndk/28.2.13676358`, `platform-tools`, `emulator`, `system-images`)
- **Upload Keystore (kept outside Git):** `$HOME/ThirdParty/android-signing/lingua-franca/upload-keystore.jks` (with credentials in `$HOME/ThirdParty/android-signing/lingua-franca/signing-credentials.txt`, mode `600`)

> **Important:** Back up `$HOME/ThirdParty/android-signing/lingua-franca/` securely offline (e.g., password manager + encrypted backup). Never commit `.jks`, `.keystore`, or `keystore.properties` files to Git.

### Build a Signed Release `.aab` (Android 16 / API 36)

`android/app/build.gradle` reads release signing settings from `android/keystore.properties` (gitignored) or environment variables (`LINGUA_FRANCA_KEYSTORE`, `LINGUA_FRANCA_STORE_PASSWORD`, `LINGUA_FRANCA_KEY_ALIAS`, `LINGUA_FRANCA_KEY_PASSWORD`):

```bash
export JAVA_HOME="$HOME/ThirdParty/jdk-21"
export ANDROID_HOME="$HOME/Android/Sdk"
npm run build
npx cap sync android
cd android && ./gradlew bundleRelease
```

Output: `android/app/build/outputs/bundle/release/app-release.aab`.

### Verify Target SDK & 16 KB Page Size Compliance

- Confirm `compileSdkVersion = 36`, `targetSdkVersion = 36`, and `ndkVersion = "28.2.13676358"` in `android/variables.gradle` and `android/app/build.gradle`.
- `packaging { jniLibs { useLegacyPackaging = false } }` ensures uncompressed 16 KB–aligned native libraries.
- Smoke-test on an Android 16 emulator or physical device:
  - Importing `.epub` / `.mobi` / `.txt` via the Android file picker
  - Pronunciation via **Listen** (`@capacitor-community/text-to-speech`, `ru-RU`)
  - Hardware back button / gesture navigation
  - Offline restart persistence (saved books, progress, custom dictionary)
  - Optional Neural AI toggle (download progress, memory usage, greedy decoding speed)
  - Edge-to-edge display cutouts and navigation bar safe-area insets

---

## 2. Google Play Console Checklist

1. **Create developer account:**
   - **$25 one-time** registration fee at https://play.google.com/console.
   - Choose **Personal** or **Organization** account and complete identity verification.
2. **Closed testing rule (Personal accounts created after Nov 13, 2023):**
   - Must run a **Closed Test** with at least **12 opted-in testers continuously for 14 days** before applying for Production access.
   - Tip: Recruit 15–20 testers so a few uninstalls/opt-outs do not reset the timer.
   - Organization accounts with verified DUNS numbers are exempt from this gate.
3. **Store listing assets:**
   - App icon: `store-assets/play-icon-512.png` (512×512 opaque PNG)
   - Feature graphic: `store-assets/feature-graphic-1024x500.png` (1024×500 opaque PNG)
   - Phone screenshots (2–8 screenshots showing reader, slider, gloss card, library shelf, dark/sepia theme)
   - Short description (≤ 80 chars) and full description (ready-to-paste copy below; Play Store title: **`Mixlingual Reader`**, in-app name: **`Mixlingual`**)
4. **App content declarations:**
   - **Privacy Policy URL:** Hosted URL of `public/privacy.html` (e.g., `https://samzapo.github.io/lingua-franca/privacy.html`)
   - **Ads (`Contains Ads`):** **No**
   - **Advertising ID (`AD_ID`):** **No** (not declared in manifest or dependencies)
   - **Content Rating (IARC):** General utility/book reader; note user-imported content stays local
   - **Target Audience:** General audience / 13+ (or 18+ if you prefer not to enter the Families program)
   - **Data Safety form:** **No data collected, no data shared.** Local ebooks, progress, settings, and custom dictionary never leave the device. (Optional Neural AI downloads model weights from Hugging Face CDN only on user opt-in; no book content is transmitted.)
   - **Play App Signing:** Enable when creating the app so Google manages the final app-signing key and your local key acts as the replaceable *upload key*.

### Ready-to-Paste Store Listing Copy

**App title (Google Play Store):** `Mixlingual Reader` *(17 chars — inside the 30-char limit)*

**In-app & launcher name:** `Mixlingual`

**Android package ID:** `com.mixlingual.reader`

**Short description** *(79 chars — fits Google Play's 80-char limit)*:
```text
Read your own ebooks in blended Spanish or Russian. Offline, private & ad-free.
```

**Full description:**
```text
Read the books you already own—and absorb a new language along the way.

Open any DRM-free .epub, .mobi, .prc, .azw, .html, .txt, or .md ebook directly on your phone and slide smoothly from 0% to 100% target-language immersion. Opt-in Spanish and Russian language packs are available today, with no bloat included by default.

WHAT MAKES IT DIFFERENT
• Bring your own full-length ebooks: Read your personal library instead of being limited to a small catalog of preset short stories. (Public-domain classics are included if you want to start right away.)
• 100% on-device & offline-first: Reading, weaving, pronunciation, and even optional full-sentence neural translation run locally on your device—no cloud AI subscriptions, no API keys, and no internet required after pack download.
• Zero accounts, zero ads, zero tracking: No sign-up wall, no banner ads, no analytics SDKs, and no Advertising ID access. Your books, progress, and custom dictionary never leave your device.
• Diglot & Reverse Diglot in one tap:
  – Diglot mode weaves conjugated target-language words and multi-word phrases directly into your English prose.
  – Reverse Diglot mode renders fluent target-language grammar using on-device neural translation while keeping rarer words (above your slider level or on your Blacklist) in English.
• Built for Android: Native offline text-to-speech pronunciation, edge-to-edge layout, hardware back-button support, and tiny initial app size with opt-in downloadable packs you can remove anytime.

STUDY & READING TOOLS
• Tap any word or phrase for gloss, grammar info, pronunciation, English peek, or Blacklist.
• Highlight any text to auto-translate it, save a custom dictionary entry, or blacklist it directly.
• Built-in Flashcards drill your blacklisted words alongside the next +5% difficulty band from the book you are reading.
• Comfortable reading modes: continuous scroll or page-turn spread, four themes (Ivory, White, Sepia, Dark Night), inline glosses, vowel stress marks, and transliteration for Cyrillic packs.
• Per-language settings and custom dictionaries persisted independently on your device.

LANGUAGE PACKS (OPT-IN)
• Spanish (es): 11,580 frequency-ranked entries with conjugations, gender & plurals + on-device neural model.
• Russian (ru): 21,028 frequency-ranked entries with stress marks, cases & conjugations + on-device neural model.

No DRM-protected books supported. Language packs are downloaded on demand and cached locally on your device.
```

---

## 3. Commercial IP & Licensing Checklist

- [x] **Proprietary app license in place:** [`LICENSE`](../LICENSE) reserves all rights to `Mixlingual` source code, algorithms, UI design, brand assets, tooling scripts, and original docs under `samzapo` (contact: `samzapo+lf@gmail.com`).
- [x] **ShareAlike isolation documented:** [`DATA_LICENSE.md`](../DATA_LICENSE.md) scopes CC BY-SA 4.0 strictly to `src/vocab/russian-core.json` and `public/data/russian-dict.json` — keeping application code cleanly separated from open-data copyleft terms.
- [x] **Full third-party inventory:** [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) lists OpenRussian (CC BY-SA 4.0), FrequencyWords (CC BY-SA 4.0 data / MIT scripts), `Helsinki-NLP/opus-mt-en-ru` & `Xenova/opus-mt-en-ru` (CC-BY 4.0), `@huggingface/transformers` (Apache-2.0), Capacitor packages (MIT), dev tools, and public-domain sample books.
- [x] **In-app attribution & privacy link:** **About & Licenses** credits and **Privacy Policy** (`public/privacy.html`) are surfaced directly in the app.
- [x] **Clean user experience & zero trackers:** No advertising SDKs, analytics trackers, or `AD_ID` permissions in the release binary.
- [x] **Contact email configured:** `samzapo+lf@gmail.com` set in [`LICENSE`](../LICENSE) and [`public/privacy.html`](../public/privacy.html).
- [ ] **Contributor Agreements (when adding collaborators):** Require written IP assignment / CLA from any future contractors or contributors before merging proprietary code.
- [ ] **Trademark clearance (optional before major marketing):** Verify trademark availability of the app name and package ID in target jurisdictions.
