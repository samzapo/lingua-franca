# Google Play Store Launch & Operations Guide

Practical checklist for building, publishing, updating, and (optionally) monetizing **lingua-franca** on Google Play.

---

## Quick Answers

### 1. Do you need a custom domain?

**No** — you do **not** need a custom domain to build locally, run on your phone, or publish **lingua-franca** on Google Play.

- Free **GitHub Pages** hosts [`public/privacy.html`](../public/privacy.html) directly (e.g., `https://<username>.github.io/lingua-franca/privacy.html`), which satisfies Google Play’s Privacy Policy URL requirement.
- A custom domain (~$10–15/year) is **only** required later if you enable **Google AdMob** ads and want `app-ads.txt` verified at the domain root (`https://[YOUR_DOMAIN]/app-ads.txt`), because AdMob does not crawl subpath URLs such as `username.github.io/repo-name/app-ads.txt`.

### 2. How easy is it to ship cleanup or dictionary updates later?

Very easy — once your app is published on Google Play, regular updates do **not** require another 14-day closed test.

1. Edit source code, phrases, or rebuild dictionary JSON (`python3 scripts/build_dictionary.py <path_to_openrussian_dir>`).
2. Run verification locally:
   ```bash
   npm test && npm run build
   ```
3. Bump `versionCode` (integer, must strictly increase) and `versionName` (e.g., `"0.1.1"`) in `android/app/build.gradle`.
4. Sync web assets into Android:
   ```bash
   npx cap sync android
   ```
5. Build a signed Android App Bundle (`.aab`) using the **same upload keystore**.
6. Upload the `.aab` to Google Play Console (**Release → Production → Create new release**), add release notes, and roll out (staged rollout recommended, e.g., 20% → 100%). Review typically takes a few hours to a couple of days.

> **Tip:** Before uploading a dictionary update, confirm that `src/vocab/russian-core.json` and `public/data/russian-dict.json` still comply with [`DATA_LICENSE.md`](../DATA_LICENSE.md) (CC BY-SA 4.0) and check bundle size.

---

## 1. Local Android SDK & Signing Keystore Setup

`ANDROID_HOME` may not be configured in a headless Linux shell. To build signed `.aab` files locally:

### Option A — Android Studio (easiest)
1. Install **Android Studio** on your desktop machine.
2. In **SDK Manager**, install:
   - **Android SDK Platform 36** (Android 16)
   - **Android SDK Build-Tools** (latest stable)
   - **Android SDK Command-line Tools (latest)**
   - **NDK (Side by side) r28+** (required if any native `.so` libraries are built/repackaged so binaries are aligned to **16 KB page sizes**)
3. Run:
   ```bash
   npm install
   npm run build
   npx cap sync android
   npx cap open android
   ```

### Option B — Command-line SDK (`ANDROID_HOME`)
Set environment variables in your shell profile (`~/.bashrc` or `~/.zshrc`):
```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$PATH:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools"
```

### Generate an Upload Keystore (Once — Back It Up Safely!)
Never commit `.jks` / `.keystore` files or passwords to Git.

```bash
keytool -genkeypair -v \
  -keystore "$HOME/.android/lingua-franca-upload.jks" \
  -alias lingua-franca-upload \
  -keyalg RSA -keysize 2048 \
  -validity 10000
```

- Enable **Play App Signing** when creating the app in Google Play Console so Google manages the final app-signing key and your local key acts as the replaceable *upload key*.
- Store a secure offline backup of the `.jks` file and passwords.

### Build a Signed Release `.aab` (Android 16 / API 36)
From Android Studio: **Build → Generate Signed Bundle / APK → Android App Bundle**, or from CLI (with `android/keystore.properties` ignored by Git or Gradle env vars):

```bash
cd android
./gradlew bundleRelease
```

Output: `android/app/build/outputs/bundle/release/app-release.aab`.

### Verify Target SDK & 16 KB Page Size Compliance
Before uploading to Google Play:

- Confirm `compileSdkVersion = 36` and `targetSdkVersion = 36` in `android/variables.gradle` / `android/app/build.gradle`.
- Inspect the generated `.aab` in Android Studio (**Build → Analyze APK...**) to verify:
  - Target SDK is **36**.
  - Any bundled native `.so` libraries (if present from dependencies) are **16 KB page-size aligned** (ZIP alignment / ELF `LOAD` segment alignment `0x4000`). NDK r28+ and modern AGP handle this automatically for newly compiled libraries.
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
   - Short description (≤ 80 chars) and full description (position as a progressive diglot ebook reader, currently supporting Russian — do not advertise unbuilt language packs as shipped)
4. **App content declarations:**
   - **Privacy Policy URL:** Hosted URL of `public/privacy.html` (e.g., GitHub Pages URL)
   - **Ads (`Contains Ads`):** Set to **No** while `ADS_ENABLED = false`; flip to **Yes** before releasing any build with ads enabled.
   - **Advertising ID (`AD_ID`):** Declare accurately! If ads are disabled and no SDK uses `AD_ID`, remove or keep the declaration aligned with your manifest/dependencies. If AdMob is enabled, declare **Yes — Advertising or marketing / Analytics / Fraud prevention**.
   - **Content Rating (IARC):** Complete questionnaire (general utility/book reader; note user-imported content is local).
   - **Target Audience:** General audience / 13+ (or 18+ if you prefer not to enter the Families program).
   - **Data Safety form:**
     - **With `ADS_ENABLED = false`:** Local ebooks, progress, settings, and custom dictionary never leave the device; declare no developer-collected user data. (Note: Hugging Face CDN downloads model weights only when the user opts into Neural AI; no user book content is transmitted.)
     - **With `ADS_ENABLED = true`:** Declare Google Mobile Ads SDK data collection accurately (Device or other IDs / Advertising ID, Approximate location via IP, App interactions, Diagnostics; encrypted in transit; used for advertising, analytics, fraud prevention).

---

## 3. Enabling AdMob Safely (Optional)

By default, `ADS_ENABLED` is `false` and `android/app/src/main/AndroidManifest.xml` uses Google’s **official test App ID** (`ca-app-pub-3940256099942544~3347511713`) with the **official test banner unit ID** (`ca-app-pub-3940256099942544/6300978111`). **Never ship live builds with test IDs or test live ads on your own phone without registering it as a test device.**

When you decide to turn ads on:

1. **Create an AdMob account** and register the Android app (`com.linguafranca.reader`).
2. **Create a Banner ad unit** (keep banners strictly outside reading prose — e.g., `'library-only'` mode).
3. **Replace test IDs** in your release build configuration:
   - App ID (`ca-app-pub-...~...`) in `android/app/src/main/AndroidManifest.xml`
   - Banner unit ID (`ca-app-pub-.../...`) in `src/monetization/ads.ts`
   - Set `initializeForTesting: false` for release builds
   - Set `ADS_ENABLED = true` (and preferred `mode`) in `src/monetization/ads.ts`
4. **Configure Google UMP Consent (Privacy & Messaging):**
   - Create a GDPR / EEA+UK consent message (and US state regulations message if applicable) in AdMob → **Privacy & messaging**.
   - Verify **Settings → Privacy Options** opens `showPrivacyOptions()` properly inside the app.
5. **Host `app-ads.txt` on your custom domain root:**
   - Purchase a domain (~$10/yr) and point it to GitHub Pages (via a `CNAME` file + DNS `A`/`CNAME` records) or Firebase Hosting.
   - Set the **Developer website** in Google Play Console to `https://[YOUR_DOMAIN]`.
   - Uncomment and populate your real publisher ID in [`public/app-ads.txt`](../public/app-ads.txt) so it is live at `https://[YOUR_DOMAIN]/app-ads.txt`.
   - Confirm AdMob detects and verifies the file (can take 24–48 hours).
6. **Update Google Play declarations:**
   - Update **Contains Ads** → **Yes**
   - Update **Data Safety** form for AdMob data types
   - Update **AD_ID** declaration

---

## 4. Recommended Monetization Path

To keep the core reading experience calm, distraction-free, and acquisition-attractive:

1. **Phase 1 — Ad-free core (`ADS_ENABLED = false`):** Launch cleanly, collect reader feedback, tune dictionary quality and morphology rules.
2. **Phase 2 — Non-intrusive library banner (optional):** Enable ads in `library-only` mode so prose pages remain completely free of banners.
3. **Phase 3 — One-time "Pro / Remove Ads" unlock:** Add **Google Play Billing** (15% service fee on your first $1M/year in revenue) for an optional one-time purchase unlocking ad-free browsing, extra themes, future language packs, or backup/sync features.

---

## 5. Commercial IP & Licensing Checklist

Before commercial launch, partnerships, or acquisition due diligence:

- [x] **Proprietary app license in place:** [`LICENSE`](../LICENSE) reserves all rights to `lingua-franca` source code, algorithms, UI design, brand assets, tooling scripts, and original docs under `samzapo`.
- [x] **ShareAlike isolation documented:** [`DATA_LICENSE.md`](../DATA_LICENSE.md) scopes CC BY-SA 4.0 strictly to `src/vocab/russian-core.json` and `public/data/russian-dict.json` — keeping application code cleanly separated from open-data copyleft terms.
- [x] **Full third-party inventory:** [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) lists OpenRussian (CC BY-SA 4.0), FrequencyWords (CC BY-SA 4.0 data / MIT scripts), `Helsinki-NLP/opus-mt-en-ru` & `Xenova/opus-mt-en-ru` (CC-BY 4.0), `@huggingface/transformers` (Apache-2.0), Capacitor packages (MIT), dev tools, and public-domain sample books.
- [x] **In-app attribution & privacy link:** Ensure the app exposes **About / Licenses** credits and **Privacy Policy** (`public/privacy.html`) visibly in Settings/Menu.
- [x] **No secrets or live IDs committed:** Repository contains only test AdMob IDs and placeholders (`[CONTACT_EMAIL]`, `[YOUR_DOMAIN]`, `pub-XXXXXXXXXXXXXXXX`).
- [ ] **Contributor Agreements (when adding collaborators):** Require written IP assignment / CLA from any future contractors or contributors before merging proprietary code.
- [ ] **Trademark clearance (optional before major marketing):** Verify trademark availability of the app name and package ID in target jurisdictions.
- [ ] **Replace placeholders before store launch:** Update `[CONTACT_EMAIL]` in `LICENSE` and `public/privacy.html` (and `[YOUR_DOMAIN]` / `pub-XXXXXXXXXXXXXXXX` in `public/app-ads.txt` if enabling AdMob).
