# Yomishiori (栞)

Read Japanese with your phone camera: the app adds furigana above the kanji.
Web app for iPhone, everything runs on the phone.

Version 1 (scan with furigana and word meanings, word and kanji sheets,
carnet and quiz, history with export and import), live at
https://eddyah.github.io/Yomishiori/. The first measurement prototype stays at
https://eddyah.github.io/Yomishiori/prototype/ (branch `prototype`).

## Run locally

```sh
npm install
npm run dev
```

`npm run assets` copies into `public/` the kuromoji dictionary, the ONNX
Runtime WebAssembly files, the PaddleOCR models (checked against their
SHA-256), the JMdict dictionary and the kanji data, if the network allows it.

## Component licences

PaddleOCR and its models (Apache 2.0), ppu-paddle-ocr (MIT), ONNX Runtime
(MIT), kuromoji.js (Apache 2.0) with the IPADIC dictionary, JMdict and
KANJIDIC2 (EDRDG, CC BY-SA 4.0), KanjiVG (CC BY-SA 3.0), JLPT lists by
Jonathan Waller (CC BY). The full list with licence texts is in
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt), generated at each build.

## Licence

Copyright (c) 2026 Eddyah. All rights reserved: see [LICENSE](LICENSE).
Third-party data, models and libraries keep their own licences (see
THIRD_PARTY_NOTICES.txt).
