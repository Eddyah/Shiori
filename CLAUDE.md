# CLAUDE.md

Ce fichier guide Claude quand il travaille dans ce repo.

## Langue et vocabulaire

- Réponds toujours en français.
- Dis « repo », jamais « dépôt ».

## Le projet

L'app s'appelle **Shiori** (栞, « marque-page ») ; le repo garde le nom
Toumei. C'est une app pour lire le japonais : on scanne un texte avec la caméra
du téléphone et l'app ajoute les furigana au-dessus des kanji, un peu comme
Google Lens. Construite à partir de zéro.

### Fonctions voulues

- Scan caméra en direct (sans prendre de photo), furigana par-dessus le texte.
  Un mode photo (prendre ou importer) vient en plus.
- Toucher un mot : lecture, sens, niveau JLPT, prononciation, ajout au
  dictionnaire perso.
- Fiche de chaque kanji du mot : sens, on'yomi, kun'yomi, ordre des traits.
  Base : la page existante « Kanji du JLPT, N5 à N1 »
  (KANJIDIC2, KanjiVG, listes JLPT de Jonathan Waller).
- Traduction du texte entier, en contexte (pas mot à mot).
- Dictionnaire perso, révisions en répétition espacée façon Anki.
- Historique des scans sur le téléphone, avec export et import.

### Ergonomie de la première version (choisie le 2026-12-18)

- Figer automatiquement quand le téléphone reste stable une demi-seconde.
- Toucher n'importe où sur l'écran pour figer, en plus du bouton.
- Zoom au pincement sur l'image figée, pour les petits textes.
- Mode manga ou livre détecté automatiquement (texte vertical ou horizontal).
- Retour haptique léger quand une lecture est terminée. Safari sur iPhone ne
  gère pas l'API Vibration : passer par une astuce (interrupteur
  `<input type="checkbox" switch>`), à vérifier.
- Ajouter un mot au dictionnaire d'un seul geste (appui long).
- Premier lancement guidé en trois écrans : viser, figer, toucher un mot.
- Réglages techniques (résolution, modèle) rangés dans un menu avancé.
- Pas de lampe torche (écartée).

### Déjà en place dans le prototype

- OCR sur WebGPU (modèles `.onnx` ; les `.ort` ne marchent qu'en
  WebAssembly) : environ 0,27 s par lecture sur l'iPhone de test.
- Manga : furigana à droite des colonnes, dans l'espace libre ; toucher une
  bulle ouvre son texte à l'horizontale avec les furigana.
- Les furigana suivent le texte quand la caméra bouge (suivi du mouvement
  entre deux lectures, `src/track.ts`).

### Décisions prises

- **Plateforme** : web app (PWA) pour iPhone, ouverte dans Safari et ajoutée à
  l'écran d'accueil. Raison : tester sur iPhone sans Mac, sans PC et sans
  compte développeur Apple payant.
- **Rien de payant** : ni service, ni API, ni hébergement.
- **Rien sur un serveur** : aucun scan ni aucune traduction ne quitte le
  téléphone. Tout le traitement (OCR, lectures, traduction) se fait sur
  l'appareil. L'hébergement ne sert qu'à livrer des fichiers statiques.
  Ne pas utiliser DeepL gratuit ni de service qui garde les textes.
- **Langue source** : japonais.
- **Définitions** : en anglais seulement pour l'instant (JMdict anglais,
  CC BY-SA 4.0). Les gloses françaises de JMdict ne sont pas sous licence
  libre : ne pas les embarquer sans l'accord de leurs auteurs.
- **Entrée** : caméra en direct, plus un mode photo.
- **Traduction** : vers l'anglais, modèle opus-mt-ja-en (Apache 2.0) avec
  transformers.js, téléchargé à la demande.
- **Kanji couverts** : tous ceux de KANJIDIC2, pas seulement ceux du JLPT.
- **Premier jalon** : un prototype de mesure (caméra, OCR, furigana) pour
  mesurer la vitesse sur l'iPhone de test, avant de construire le reste.
- **Hébergement** : repo public et GitHub Pages (gratuit). Un hébergement
  HTTPS est obligatoire : Safari n'ouvre la caméra que sur une page sécurisée.
  GitHub Pages ne permet pas d'en-têtes HTTP personnalisés (COOP/COEP).
- **Téléphone de test** : iPhone 16 Pro Max, iOS 27.3 (WebGPU disponible).

### Recommandations, à valider avant de coder

Voir le document d'architecture :
https://claude.ai/artifact/Jmm863hcitvJDkAHX8nrVM

- Socle : TypeScript, Vite, framework léger (Svelte recommandé).
- OCR : PaddleOCR dans le navigateur (ppu-paddle-ocr), Tesseract.js en
  secours, dans un Web Worker. WebGPU si disponible (iOS 26), sinon WebAssembly.
- Découpage en mots et lectures : kuromoji.js (IPADIC), derrière une
  interface pour pouvoir passer à Lindera ou UniDic.
- Prononciation : voix japonaise d'iOS (Web Speech API).
- Révisions : FSRS (ts-fsrs).
- Stockage : IndexedDB, stockage persistant demandé, export et import.

### Pas encore décidé

Ne l'invente pas et ne le suppose pas : demande avant de trancher.

- Framework de l'interface (Svelte, Preact ou aucun). Le langage sera
  TypeScript dans tous les cas.

Mets à jour cette section quand une décision est prise.

### Licences

Afficher un écran « Licences » dans l'app : JMdict et KANJIDIC2 (EDRDG,
CC BY-SA 4.0), KanjiVG (Ulrich Apel, CC BY-SA 3.0), listes JLPT de Jonathan
Waller (CC BY), modèles et bibliothèques utilisés. Les données dérivées de
ces sources restent sous la même licence.
