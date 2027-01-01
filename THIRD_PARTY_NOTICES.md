# Third-Party Notices

**lingua-franca** incorporates or interacts with the following third-party datasets, machine-learning models, open-source software packages, and public-domain literary excerpts. All third-party items remain governed by their respective licenses rather than the proprietary application license in [`LICENSE`](./LICENSE).

For detailed ShareAlike attribution and modification notes covering the adapted Russian lexical datasets, see [`DATA_LICENSE.md`](./DATA_LICENSE.md).

## Inventory

| Component | Type / Usage | Author / Source | License | License URL |
| :--- | :--- | :--- | :--- | :--- |
| **OpenRussian Dictionary** (`Badestrand/russian-dictionary`) | Adapted dictionary data (`src/vocab/russian-core.json`, `public/data/russian-dict.json`): lemmas, stress marks, glosses, inflection tables | OpenRussian — https://en.openrussian.org · https://github.com/Badestrand/russian-dictionary | **CC BY-SA 4.0** (adapted data) | https://creativecommons.org/licenses/by-sa/4.0/ |
| **FrequencyWords** (`OpenSubtitles 2018`) | Adapted frequency ordering (`ru_50k.txt`, `en_50k.txt`) used during dictionary build | `hermitdave/FrequencyWords` — https://github.com/hermitdave/FrequencyWords | **CC BY-SA 4.0** (data lists) / **MIT** (repo scripts) | https://creativecommons.org/licenses/by-sa/4.0/ · https://opensource.org/licenses/MIT |
| **OPUS-MT `en-ru`** (`Helsinki-NLP/opus-mt-en-ru` / `Xenova/opus-mt-en-ru`) | Optional on-device neural translation model weights (quantized `q8` ONNX, ~110 MB downloaded on demand from Hugging Face CDN) | Language Technology Research Group, University of Helsinki — https://huggingface.co/Helsinki-NLP/opus-mt-en-ru · ONNX port: https://huggingface.co/Xenova/opus-mt-en-ru | **CC-BY 4.0** *(OPUS-MT project license; HF model card also lists Apache-2.0)* | https://creativecommons.org/licenses/by/4.0/ |
| **`@huggingface/transformers`** | Client-side neural inference runtime (Web Worker, ONNX Runtime Web/WASM) | Hugging Face — https://github.com/huggingface/transformers.js | **Apache-2.0** | https://www.apache.org/licenses/LICENSE-2.0 |
| **`@capacitor/core`**, **`@capacitor/android`**, **`@capacitor/app`**, **`@capacitor/cli`** | Native Android container, WebView bridge, app lifecycle / back-button handling | Ionic / Capacitor — https://github.com/ionic-team/capacitor | **MIT** | https://opensource.org/licenses/MIT |
| **`@capacitor-community/text-to-speech`** | Native Android text-to-speech synthesis (`ru-RU` pronunciation fallback) | Capacitor Community — https://github.com/capacitor-community/text-to-speech | **MIT** | https://opensource.org/licenses/MIT |
| **`@capacitor-community/admob`** | Optional Android advertising & UMP consent bridge (disabled by default in source) | Capacitor Community — https://github.com/capacitor-community/admob | **MIT** | https://opensource.org/licenses/MIT |
| **Vite** | Build tool and dev server (dev dependency) | Vite Contributors — https://github.com/vitejs/vite | **MIT** | https://opensource.org/licenses/MIT |
| **Vitest** | Unit test runner (dev dependency) | Vitest Contributors — https://github.com/vitest-dev/vitest | **MIT** | https://opensource.org/licenses/MIT |
| **TypeScript** | Language compiler and type checker (dev dependency) | Microsoft — https://github.com/microsoft/TypeScript | **Apache-2.0** | https://www.apache.org/licenses/LICENSE-2.0 |
| **Bundled Sample Ebooks** (`src/samples/books.ts`) | Short introductory excerpts for immediate trial reading | Public-domain literary works (see details below) | **Public Domain** | — |

## Bundled Public-Domain Sample Books

The three sample excerpts bundled in `src/samples/books.ts` are in the public domain:

1. ***Alice's Adventures in Wonderland*** — Lewis Carroll (1865), Chapters I–II excerpt.
2. ***The Call of the Wild*** — Jack London (1903), Chapter I excerpt.
3. ***Pride and Prejudice*** — Jane Austen (1813), Chapters I–II excerpt.

## Attribution Statements

### OpenRussian & FrequencyWords (CC BY-SA 4.0)

Adapted Russian dictionary and corpus frequency datasets (`src/vocab/russian-core.json` and `public/data/russian-dict.json`) are derived from OpenRussian (`Badestrand/russian-dictionary`) and FrequencyWords (`hermitdave/FrequencyWords`, OpenSubtitles 2018 frequency lists). See [`DATA_LICENSE.md`](./DATA_LICENSE.md) for the exact list of modifications performed by `scripts/build_dictionary.py`.

### OPUS-MT (`Helsinki-NLP/opus-mt-en-ru` / `Xenova/opus-mt-en-ru`)

Optional on-device full-sentence neural translation uses the quantized ONNX conversion (`Xenova/opus-mt-en-ru`) of `Helsinki-NLP/opus-mt-en-ru`, created by the **Language Technology Research Group at the University of Helsinki** (OPUS-MT project). Model weights are not bundled inside this repository or app binary; they are downloaded directly from the Hugging Face CDN only when the user enables Neural AI translation.

### Optional Native SDKs (Disabled by Default)

When advertising is explicitly enabled in store builds, the Android app initializes Google Mobile Ads SDK and Google User Messaging Platform (UMP) SDK via `@capacitor-community/admob`. Those SDKs are proprietary Google services governed by Google's terms and policies:

- Google Mobile Ads SDK / AdMob Policies: https://developers.google.com/admob/terms
- Google Privacy Policy: https://policies.google.com/privacy

## Notice on Transitive Dependencies

Installed npm packages include transitive open-source dependencies (primarily MIT, Apache-2.0, ISC, and BSD-licensed packages). The exact dependency graph is recorded in `package-lock.json`, and individual license texts reside in `node_modules/<package>/LICENSE` after running `npm ci`.
