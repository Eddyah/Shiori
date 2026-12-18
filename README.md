# Shiori (栞)

Le repo s'appelle Toumei ; l'app s'appelle Shiori.

Lire le japonais avec la caméra du téléphone : l'app ajoute les furigana
au-dessus des kanji. Web app pour iPhone, tout tourne sur le téléphone.

État actuel : prototype de mesure (caméra, OCR, furigana), en ligne sur
https://eddyah.github.io/Toumei/

## Lancer en local

```sh
npm install
npm run dev
```

`npm run assets` copie dans `public/` le dictionnaire de kuromoji, les fichiers
WebAssembly d'ONNX Runtime et, si le réseau le permet, les modèles PaddleOCR.

## Licences des composants

PaddleOCR et ses modèles (Apache 2.0), ppu-paddle-ocr (MIT), ONNX Runtime
(MIT), kuromoji.js (Apache 2.0) avec le dictionnaire IPADIC.
