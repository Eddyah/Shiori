# Shiori (栞)

The repo is called Toumei; the app is called Shiori.

Read Japanese with your phone camera: the app adds furigana above the kanji.
Web app for iPhone, everything runs on the phone.

Current state: measurement prototype (camera, OCR, furigana), live at
https://eddyah.github.io/Toumei/

## Run locally

```sh
npm install
npm run dev
```

`npm run assets` copies into `public/` the kuromoji dictionary, the ONNX
Runtime WebAssembly files and, if the network allows it, the PaddleOCR models.

## Component licences

PaddleOCR and its models (Apache 2.0), ppu-paddle-ocr (MIT), ONNX Runtime
(MIT), kuromoji.js (Apache 2.0) with the IPADIC dictionary, JMdict (EDRDG,
CC BY-SA 4.0). The full list with licence texts is in
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt), generated at each build.

## Licence

Copyright (c) 2026 Eddyah. All rights reserved: see [LICENSE](LICENSE).
Third-party data, models and libraries keep their own licences (see
THIRD_PARTY_NOTICES.txt).
