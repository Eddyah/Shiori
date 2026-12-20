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
- Sens des mots à furigana (JMdict, anglais). La traduction du texte
  entier, en contexte, est repoussée après la première version.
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
- Ne pas faire chauffer le téléphone (demandé le 2026-12-19) : relire le
  texte seulement quand la caméra a bougé puis s'est stabilisée, rien quand
  l'image est figée, veille automatique quand rien ne bouge.
- Pas de lampe torche (écartée).

### Prototype de mesure : résultats (iPhone de test, 2026-12-18)

En ligne : https://eddyah.github.io/Toumei/ (T majuscule, `/toumei/` répond 404).

- OCR PP-OCRv6 small : environ 600 ms par lecture en WebAssembly (un seul
  cœur), **270 ms avec WebGPU** (300 ms au total avec les furigana).
  PP-OCRv6 tiny est plus rapide mais lit mal les kana.
- WebGPU exige les modèles `.onnx` : les `.ort` (optimisés processeur)
  échouent (`com.ms.internal.nhwc:Conv`). Le build télécharge les deux.
- La détection de ppu-paddle-ocr réduisait l'image à 960 px : on fixe
  `detection.maxSideLength` à 1920. Résolution conseillée 1280 px ; image
  figée et photo lues à 1920 px.
- GitHub Pages fait garder la page 10 minutes en cache : l'app affiche sa
  version (commit) et se recharge quand `version.json` change.
- Manga (choisi par l'utilisatrice) : furigana discrets à droite des
  colonnes, dans l'espace libre ; toucher une bulle ouvre son texte à
  l'horizontale, en grand, avec les furigana.
- Petites bulles (choisi le 2026-12-19, pistes 1, 3 et 5) : les furigana
  prennent la plus grande taille qui tient entre les colonnes sans glisser
  sur un autre kanji (`src/ruby.ts`, 7 points au moins). Une bulle où ils ne
  tiennent pas est « serrée » : soulignée en pointillés vermillon avec un
  numéro, et listée dans le panneau du bas qui s'ouvre tout seul (texte à
  l'horizontale avec furigana, un tiers de l'écran, l'image remonte si la
  bulle lue est dessous, glisser vers le bas pour fermer ; fermé à la main,
  il ne se rouvre que pour de nouvelles bulles). Réglage « Kanji que je
  connais » (N5, N5 et N4…) : pas de furigana pour ces kanji, ce qui libère
  de la place (listes de Jonathan Waller dans `src/jlpt.ts`). Le panneau
  vaut aussi pour le texte horizontal dense (choix du 2026-12-19, capture
  Instagram) ; il garde les retours à la ligne des blocs horizontaux.
  Ordre des bulles serrées : manga par bandes de haut en bas, de droite à
  gauche ; texte horizontal par découpes (`readingOrder`) : une gouttière
  verticale sépare des colonnes lues l'une après l'autre, même quand leurs
  paragraphes tombent à la même hauteur (2026-12-20).
- Placement : le worker OCR mesure l'encre de chaque ligne dans l'image
  (`src/ink.ts`) ; les furigana se calent sur cette boîte, plus juste que
  le cadre de l'OCR (qui déborde, pas toujours également). Un caractère
  isolé lu à moins de 0,7 de confiance est ignoré (motifs pris pour des
  kanji). Sont aussi écartés (`keepText`, 2026-12-20) : les lectures sans
  kana ni kanji, les bouts de 1 ou 2 signes deux fois plus petits que le
  texte, les furigana imprimés (kana seuls, 2 à 4 signes, plus serrés que
  le texte ; ou plus longs, groupes séparés par des blancs comme
  « ちちおや ははおや », moins de 0,72 fois la taille de la ligne à kanji
  qu'ils surmontent ou bordent, et aussi serrés le long de la ligne), les bouts de 3 signes ou moins peu sûrs (< 0,65) ou collés au
  bord de l'image. Une bulle n'est « serrée » qu'avec 2 signes japonais
  au moins (la fausse bulle « あ器 »).
- Repérage du texte (2026-12-20) : ppu-paddle-ocr garde tout pixel de la
  carte de probabilité au-dessus de 0, ce qui gonfle les lignes et colle les
  colonnes voisines. Le worker applique un seuil de 50/255 avant
  (`patchDetectionThreshold`) : toutes les colonnes de la page de test sont
  trouvées et les petites bulles se lisent mieux. Essayés et écartés : le
  repérage sur 2 millions de pixels (colonnes collées sur d'autres images,
  et mémoire), deux repérages fusionnés, les zones claires de l'image comme
  intérieur des bulles (fuient dans le fond de la case). En test local,
  `localStorage` `dev.detThresh` et `dev.detPixels` changent ces réglages.
- Bulles : le regroupement des colonnes garde les cadres d'avant la mesure
  de l'encre (avec l'encre, des bulles voisines se collaient, 2026-12-19),
  et deux lignes séparées par un trait (bord de bulle, de case, pli de
  page) ne vont jamais dans la même bulle (`wallBetween`, `src/ink.ts`).
  Deux colonnes ne sont de la même bulle que si elles se recouvrent sur au
  moins la moitié de la plus courte (lignes : 30 % de la plus courte) : deux
  bulles l'une sous l'autre ne se touchent que par un coin (2026-12-20).
  L'écart entre deux colonnes d'une bulle ne dépasse pas 0,55 largeur de
  colonne (`VGAP`). Une colonne coupée en deux morceaux l'un sous l'autre
  reste une colonne (lue de haut en bas, `sortColumns`). Ordre des bulles
  d'une page manga (`readingOrder`) : bandes séparées par un vide sur toute
  la largeur, de haut en bas ; sinon une gouttière (partie droite d'abord) ;
  sinon de droite à gauche. Le numéro d'une bulle reste à l'écran même si
  la bulle déborde.
- Page penchée (2026-12-20, `src/deskew.ts`) : on mesure l'angle des
  colonnes (ou des lignes) sur une petite image ; si toute la page penche du
  même angle (entre 1 et 6°, les trois tiers de la page d'accord), l'image est
  tournée avant la lecture et c'est elle qui s'affiche. Une page bombée ou
  prise en perspective (colonnes en éventail) n'est pas tournée : tourner
  l'ensemble abîmait la lecture. En test local, `localStorage`
  `dev.noDeskew` coupe le redressement. Zones penchées (2026-12-20,
  `rereadTilted` dans le worker) : sur une page en perspective, le repérage
  collait 4 colonnes penchées d'un coin en un seul cadre (lu en charabia, les
  autres perdues). Un cadre plus épais que 1,6 caractère signale ce cas : sa
  zone (étendue à toute la hauteur du texte, élargie selon l'angle) est
  tournée de l'angle mesuré sur elle (`localSkew`, à partir de 1,5°) puis
  relue ; la relecture remplace les gros cadres si elle lit plus de texte
  sûr, les lignes fines déjà bien lues sont gardées (comparées par leur
  cadre étroit, pas par le grand cadre qui touche les voisines). Le cadre
  d'une ligne relue est celui qui contient la colonne penchée (ses quatre
  coins tournés en sens inverse) : elle se rattache au texte comme les
  autres. 4 zones au plus.
- Mode texte (2026-12-20, roman et texte horizontal suivi) : un bloc d'au
  moins 4 colonnes (ou lignes) parallèles, au même pas de caractères, qui
  partent du même bord, à 3 caractères d'écart au plus, dont 3 lignes de 8
  signes et une médiane de 10 (`proseBlocks`), est lu d'un trait : colonnes
  de droite à gauche, lignes de haut en bas (`proseColumns`), puis découpé en
  phrases à 。！？ avec les fermants qui suivent (」…), et à chaque fin de
  paragraphe (ligne qui s'arrête 2,5 caractères avant ses voisines)
  (`splitSentences`) ; seuil de fin de paragraphe : 1,5 caractère (l'OCR perd
  souvent le « ——。 » d'une fin de paragraphe), et une ligne qui finit sur
  un tiret long finit la phrase. Page d'exercices (au moins 3 lignes qui
  commencent par ①, 1., (1), 例, ou avec des cases □, （　）, « はい・いいえ »,
  « ・分からない ») : pas de mode texte, lue en blocs comme un manga
  (demandé le 2026-12-20 ; marques comptées aussi : chiffre en début de
  ligne, « a »/« b » entre deux caractères japonais). Morceaux écartés en mode
  texte (2026-12-20, « phrases » 13 et 14 qui venaient de nulle part) : une
  ligne hors du texte posée à 40 % ou plus sur une ligne du texte (doublon
  d'une colonne penchée relue), ou un bout court (8 signes au plus) peu sûr
  (< 0,8) dans la zone du texte ; un « こ », « J » ou « 」 seul en bas de
  colonne juste après ？！ est le 」 de la phrase d'avant. Livre ouvert
  (`otherPage`) : les colonnes séparées du bloc de texte vertical par un trait
  (la reliure), et celles au-delà, sont la page voisine : pas lues, en mode
  texte comme en manga. Limite connue : près de la reliure, les colonnes
  courbées se collent au repérage et sont mal lues ou perdues, même relues
  en pleine résolution. Panneau : une carte par phrase. Sur la photo : pas de
  cadre, un petit numéro par phrase : au-dessus du premier caractère d'une
  colonne ; pour une ligne, dans la marge de gauche à la hauteur de la ligne
  où la phrase commence, avec un petit trait vermillon au début exact de la
  phrase (choix de l'utilisatrice, 2026-12-20), ou dans l'interligne s'il n'y
  a pas de marge ; décalé s'il en touche un autre, toujours entier à l'écran, et la phrase lue
  surlignée morceau par morceau. Toucher le texte ouvre la phrase la plus
  proche. Le reste de la page (prix, éditeur, bulles) garde le mode manga.
  Bouton « Manga / Texte » dans le panneau : force l'un ou l'autre pour
  l'image en cours (revient à « auto » à la lecture suivante). Les petites
  bulles de manga n'ont pas des colonnes assez longues pour passer en texte.
- Gel automatique (2026-12-20, choix de l'utilisatrice, remplace les
  furigana sur la vidéo qui bouge) : pendant un mouvement, rien ne
  s'affiche. Dès que le téléphone reste immobile 0,5 s, l'image du moment
  est « tenue » (posée par-dessus la vidéo) et lue en 1920 px ; les furigana
  s'y posent. La caméra continue de tourner derrière (ni flou ni saut de
  zoom à la reprise) : quand l'image bouge de plus de 30 points ou de 8 %
  de zoom par rapport à l'image tenue, celle-ci s'efface en fondu et on
  attend la prochaine immobilité (`holdWatch`, `holdFrame`, `releaseHold`).
  Une seule lecture par immobilité. « Figer » garde l'image tenue (sans la
  relire) et coupe la caméra. Pincer change toujours le zoom de la caméra.
  Une image unie (page blanche) compte comme immobile (`flat` dans
  `src/track.ts`). Veille (image figée, caméra coupée) après 90 s sans
  mouvement. Le suivi des furigana sur la vidéo (`trackStep`) ne sert plus
  qu'avec une lecture continue (réglage avancé « intervalle »).
- Mémoire (photo qui plantait, 2026-12-19) : le texte est repéré sur
  1 million de pixels au plus (une photo de 1920 px d'un bloc demandait au
  GPU trois fois plus et iOS fermait la page), mais les caractères sont lus
  sur l'image entière. Détecter par morceaux a été essayé : moins bon (le
  modèle colle les colonnes voisines). Le cache de tampons WebGPU d'ONNX
  Runtime est plafonné à 2 tampons par taille à partir de 16 Mo (plugin
  dans `vite.config.ts`). Plantage du 2026-12-20 (photos et images figées
  enchaînées) : chaque taille d'image remplissait d'autres cases de cette
  réserve, jusqu'à 1,5 Go possibles. La réserve est donc aussi plafonnée au
  total (128 Mo, `GPU_CACHE_BUDGET` ; le build échoue si une autre version
  d'ONNX Runtime ne contient plus les motifs à modifier), et le worker OCR
  est remplacé toutes les 10 lectures (`recycleOcrWorker`) : l'ancien
  détruit ses sessions et son appareil WebGPU avant que le nouveau charge
  les modèles (environ 1 s, invisible). Le journal note la réserve GPU à
  chaque lecture (« réserve GPU … Mo »). Objectif de l'utilisatrice : lire
  100 pages d'affilée sans plantage. WebGPU ne peut pas être mesuré ici
  (Chromium sans vrai GPU ne finit aucune lecture) : test d'endurance en
  WebAssembly, sur des pages générées. Plantage sur une page A4 (2026-12-20) : la lecture
  des caractères met les lignes par lots de la largeur de la plus longue ; une
  ligne A4 fait plus de 2000 px à 48 px de haut, et chaque largeur nouvelle
  créait d'autres tampons. Un lot ne dépasse plus 2560 px de large au total
  (`LOT_WIDTH`, 4 lignes au plus) et sa largeur est arrondie à l'une de 41
  tailles fixes (plugin `boundRecognitionBatches` dans `vite.config.ts`, le
  build échoue si ppu-paddle-ocr change). Délai d'une lecture : 20 s en
  WebGPU, 120 s en WebAssembly (pages denses). Endurance vérifiée : 30
  lectures enchaînées (A4, romans, pages denses), mêmes zones à chaque
  passage, mémoire stable. Si iOS ferme quand même la page pendant une
  lecture de photo, les suivantes sont lues en 1280 px jusqu'à la version
  suivante.
- Mode photo : la caméra en direct est coupée avant d'ouvrir l'appareil
  photo d'iOS (sinon écran noir) ; photo réduite à 1920 px, sans
  `img.decode()` (décodage pleine taille). Ne pas relancer
  le worker OCR à chaque photo (la mémoire WebGPU grimpe, la page plante).
  Si l'iPhone ferme la page pendant une photo, l'écran d'accueil le signale.
  Le sélecteur d'iOS (prendre une photo) enregistre aussi la photo dans
  Photos et n'indique pas l'orientation : on n'y peut rien depuis une page
  web. Bouton « Tourner » (quart de tour, puis nouvelle lecture) ; « Figer »
  reste la capture dans l'app, sans rien enregistrer.
- Mise au point : sur iPhone Pro, l'objectif principal ne fait pas le point
  de près. On choisit la caméra virtuelle « triple » ou « double grand-angle »
  (macro automatique). Le zoom se règle après la première
  image reçue : réglé avant, iOS l'annonçait sans l'appliquer au premier
  démarrage (vue plus large qu'après « Reprendre »). L'identifiant de la
  caméra virtuelle est gardé (`shiori.camera`) pour l'ouvrir directement.
  Réglage « Objectif de la caméra » (2026-12-20) : « Auto, avec macro »
  (caméra virtuelle, par défaut) ou « Principal, sans macro » (« Back
  Camera » seule) : sur une grande page tenue de plus loin, la caméra
  virtuelle hésitait entre objectifs et l'image restait floue.
- Écran de scan : `touch-action: manipulation` et `gesturestart` bloqué
  (pas de zoom de la page au double appui ni au pincement). Sur la photo ou
  l'image figée, pincer zoome (jusqu'à ×6) et un doigt déplace l'image ;
  double appui pour revenir. La page elle-même ne zoome pas
  (`touch-action: none` sur l'image) et le zoom de la caméra en direct ne
  change pas. En direct, le
  panneau des bulles serrées reste replié (une ligne) ; le toucher l'ouvre.
- Sens des mots (2026-12-20, à la place de la traduction) : pour chaque mot
  qui a des furigana, sa forme du dictionnaire (kuromoji `basic_form`) est
  cherchée dans JMdict (anglais seulement, `src/dict.ts`). On essaie d'abord
  les mots composés de 2 ou 3 morceaux (同い + 年, 仲 + 良く → 仲良い), et
  la lecture du texte départage les homographes (今日 : きょう). Panneau du
  bas : sous chaque bulle, « 食べる (たべる) : to eat » (premier sens). Toucher un
  kanji à furigana (ou ses furigana) sur la page ouvre une petite fiche
  (lecture, jusqu'à 3 sens, bouton « Texte de la bulle ») ; ailleurs dans
  une bulle, le toucher ouvre le panneau comme avant.
  Données : `scripts/build-jmdict.mjs` télécharge `JMdict_e.gz` de l'EDRDG
  (ftp.edrdg.org, gardé dans `.cache/`, renouvelé chaque mois par la CI) et
  écrit `public/jmdict/NN.json` (128 morceaux selon le premier caractère du
  mot) et `meta.json` (date). L'app ne charge que les morceaux utiles,
  adresse `?v=<date>` pour que le service worker reprenne les nouveaux.
  Le build CI échoue si JMdict manque. Crédit EDRDG dans « Mesures ».
- Traduction de tout le texte : retirée le 2026-12-20 (décision de
  l'utilisatrice). opus-mt-ja-en traduisait mal, et son chargement (environ
  +700 Mo au pic, mesuré sous Chromium, pour un modèle de 108 Mo) faisait
  fermer la page sur l'iPhone dès la deuxième traduction, même avec la
  lecture et la traduction jamais en mémoire ensemble. Le modèle déjà gardé
  sur le téléphone est effacé au lancement.
- Rapport de plantage (`src/journal.ts`) : chaque étape est notée dans le
  stockage local, avec une marque « en cours » retirée quand la page passe
  en arrière-plan. Si la marque est restée, la page a été fermée d'un coup :
  l'écran d'accueil le dit, avec la dernière étape et un bouton « Copier le
  rapport » (le rapport complet est aussi dans « Copier les mesures », au
  lancement qui suit le plantage seulement : il est effacé ensuite).
  Rien n'est envoyé.
- Zoom : ×1,5 par défaut (Safari compte le zoom depuis l'objectif principal :
  ×2 trop serré, ×1 caractères trop petits, des bulles n'étaient plus
  lues) ; pincer l'image en direct change le
  zoom, retenu (`shiori.zoom`). La vidéo reste cachée, et l'image figée
  affichée, jusqu'à ce que la caméra soit au bon zoom et nette
  (`settleCamera`, 2026-12-20) : l'iPhone change encore de zoom quelques
  images après le réglage et fait la mise au point, donc on attend que la
  netteté du centre de l'image ne bouge plus (0,35 s au moins, 1,5 s au
  plus ; durée notée dans le journal « nette en … ms »). L'OCR attend aussi.
  Puis fondu de 0,25 s de l'image figée vers la vidéo.
- CI : les modèles sont gardés en cache (`actions/cache`) et les
  téléchargements réessayés : Hugging Face répond parfois 429.
- Revue de bugs du 2026-12-19 corrigée (rapport
  `/mnt/project-files/prototype/revue-bugs-cd5c4c1.md`) : panne des modèles
  ou du worker signalée au lieu de boucler, délais d'attente sur l'OCR,
  une seule caméra à la fois, relecture après un grand mouvement, kanji
  rares (plans étendus), rotation de l'écran, service worker pour le hors
  ligne (`public/sw.js`), le build CI échoue si des modèles manquent.
- Reste fragile : petits signes (す/ず, が/か), mots isolés.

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
- **Traduction** : pas de traduction du texte entier dans la première
  version (2026-12-20) ; à la place, le sens anglais (JMdict) des mots à
  furigana. opus-mt-ja-en a été essayé et retiré (qualité, mémoire).
- **Kanji couverts** : tous ceux de KANJIDIC2, pas seulement ceux du JLPT.
- **Premier jalon** : un prototype de mesure (caméra, OCR, furigana) pour
  mesurer la vitesse sur l'iPhone de test, avant de construire le reste.
- **Hébergement** : repo public et GitHub Pages (gratuit). Un hébergement
  HTTPS est obligatoire : Safari n'ouvre la caméra que sur une page sécurisée.
  GitHub Pages ne permet pas d'en-têtes HTTP personnalisés (COOP/COEP).
- **Téléphone de test** : iPhone 16 Pro Max, iOS 27.3 (WebGPU disponible).
- **Push** : Claude peut pousser directement sur `main` dans ce repo.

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
- Design visuel. Maquettes : https://claude.ai/artifact/TtuFhTEYnVHQsEDDqkYdVR
  En lice : Washi, Aizome, Ruban, et le mélange « Washi × Ruban » demandé par
  l'utilisatrice. Écartées : « Surligneur » et « Verre », à ne pas reproposer.
  Le design doit gérer le texte vertical des mangas.

Mets à jour cette section quand une décision est prise.

### Tests de non-régression (avant chaque mise en ligne)

Demandé par l'utilisatrice le 2026-12-20 : avant de pousser sur `main` une
version qui touche à la lecture (OCR, bulles, mode texte, affichage, mémoire),
relancer **tous** ces tests et ne mettre en ligne que s'ils passent. Les
lancer sur le build (`npm run build`, puis `npx vite preview --port 5200`,
adresse `http://localhost:5200/`) : certains correctifs ne s'appliquent pas
au serveur de dev. Pages générées : `python3 scripts/test/gen-pages.py
/tmp/synth` (romans verticaux, texte horizontal, A4 denses, pages penchées,
manga). Les vérifications sur les photos de l'utilisatrice se font hors du
repo (`/tmp`), puis on les supprime (voir plus bas).

1. **Endurance et mémoire** : 100 lectures enchaînées
   (`scripts/test/endurance.cjs`, `N=100`), en mélangeant pages A4 denses,
   romans, manga et pages penchées. Aucun plantage, aucun « timeout », le
   même nombre de zones à chaque passage d'un même fichier, mémoire en dents
   de scie sans hausse au fil des lectures, worker relancé toutes les 10
   lectures. (WebGPU ne finit aucune lecture dans Chromium sans GPU : ce
   test se fait en WebAssembly.) Les tests qui lisent le texte affiché
   (lignes attendues) demandent un build de test, `VITE_TEST=1 npm run
   build`, qui expose `__bubbles`, `__sentences`, `__raw` ; le reste du build
   est identique. Rebâtir sans le drapeau avant de mettre en ligne n'est pas
   nécessaire (la CI bâtit elle-même).
2. **Pages A4 denses** : lues sans plantage ni lot de lecture géant (le
   plugin `boundRecognitionBatches` doit s'appliquer au build).
3. **Manga** : toutes les bulles trouvées, ordre de lecture (bandes de haut
   en bas, de droite à gauche), texte des bulles imprimées exact, colonnes
   voisines jamais mélangées, furigana imprimés écartés, bulles serrées
   numérotées et listées dans le panneau, sens des mots sous chaque bulle.
   Le mode texte ne doit pas s'y déclencher (petites bulles).
4. **Roman (texte vertical)** : les colonnes d'un bloc lues comme un seul
   texte, de droite à gauche ; une carte par phrase ; une phrase à cheval
   sur deux colonnes recollée ; fins de paragraphe respectées ; furigana
   imprimés qui ne brouillent pas la lecture ; pas de cadre par colonne ;
   bouton « Manga / Texte » qui bascule.
5. **Texte horizontal suivi** (résumé, quatrième de couverture) : lignes
   lues de haut en bas, phrases recollées d'une ligne à l'autre, blocs
   séparés (prix, éditeur) gardés à part.
6. **Pages penchées** : une page penchée d'un seul angle (1 à 6°) est
   redressée et mieux lue ; une page droite, bombée ou en perspective n'est
   pas tournée (`page redressée de …°` dans le journal seulement quand il
   faut). Comparer avec `dev.noDeskew`.
7. **Numéros des phrases et des bulles** : ne cachent aucun caractère, ne se
   chevauchent pas, restent à l'écran (regarder les captures agrandies).
8. **Gel automatique et caméra** : rien pendant le mouvement, image tenue et
   lue après 0,5 s d'immobilité, relâchée au mouvement, caméra nette avant
   le fondu, zoom ×1,5 par défaut, pincement retenu, veille après 90 s.
9. **Photo dans la PWA** : pas d'écran noir après « Utiliser la photo »,
   bouton « Tourner », zoom au pincement sur la photo, plusieurs photos de
   suite sans plantage.
10. **Fiche de mot** : toucher un kanji à furigana ouvre lecture et sens
    anglais (JMdict) ; homographes départagés par la lecture.
11. **Lignes attendues sur ses photos** (demandé le 2026-12-20 : la stabilité
    seule n'avait pas vu les « phrases » 13 et 14 venues de nulle part, ni le
    haut d'une page d'exercices jamais lu) : pour chaque photo envoyée par
    l'utilisatrice, une liste des lignes attendues, écrite à la main en
    regardant la photo, gardée **hors du repo** (dossier du projet
    `/mnt/project-files/tests/attendu/`, un fichier par photo, nommé par
    l'empreinte md5 de la photo). Chaque test compare la lecture à cette
    liste : aucune ligne oubliée, rien de lu en trop (motifs, bouts de
    lignes en double, furigana imprimés), rien de la page voisine. Un écart
    bloque la mise en ligne, ou se note comme limite connue avec l'accord de
    l'utilisatrice.

Après la mise en ligne : attendre la CI, vérifier que le site en ligne
montre la nouvelle version (`version.json`), puis dire à l'utilisatrice ce
qui a été testé et ce qui reste à vérifier sur son iPhone (WebGPU).

### Photos et captures : jamais dans le repo

Le repo est public. Les photos, captures d'écran et scans de manga, de
livres ou de tout autre texte, envoyés par l'utilisatrice ou utilisés pour
tester, ne doivent **jamais** être commités, même comme images de test ou
fixtures. Les garder hors du repo (`/tmp`, dossier du projet). Le
`.gitignore` exclut les images hors de `public/` et les dossiers de test ;
avant chaque commit, vérifier `git status` pour qu'aucune image n'entre.
Seules les icônes de l'app (`public/icon-*.png`) sont dans le repo.

Supprimer ses photos et captures à la fin de chaque test (demandé par
l'utilisatrice le 2026-12-20) : copies de travail (`/tmp`…), captures
d'écran des tests, vidéos de test tirées de ses photos, et copies dans le
dossier du projet (`/mnt/project-files/uploads/hearth/`). Les copies jointes
au fil (`/mnt/user-data/uploads`) sont en lecture seule : le lui dire. Pour
les tests de longue durée ou de mémoire, utiliser des pages japonaises
générées, pas ses photos.

### Cadre juridique

Rapport (pas un avis d'avocat) : https://claude.ai/artifact/9afvQ6yEbvYuwtCM3jMify

- Aucun scan ni aucune traduction stockés sur un serveur, pas de partage de
  pages traduites, pas d'entraînement sur les scans.
- Gloses françaises de JMdict et sens français de KANJIDIC2 : ne pas les
  embarquer (garder seulement l'anglais à l'import).
- Codes SKIP de KANJIDIC2 : licence séparée, ne pas les afficher.
- Mettre à jour régulièrement les données EDRDG.
- Si l'app passe un jour sur les stores : politique de confidentialité, accord
  explicite avant tout envoi à un tiers.

### Sécurité : points à corriger (revue du 2026-12-18)

- Fait le 2026-12-19 : `deploy.yml` ne donne `pages: write` et
  `id-token: write` qu'au job deploy.
- Modèles téléchargés depuis Hugging Face sans version figée : figer un
  commit et vérifier une empreinte SHA-256.
- Plus faibles : ajouter une CSP (balise meta) ; garder `ort-setup` importé
  avant ppu-paddle-ocr (sinon repli vers jsdelivr) ; activer secret scanning,
  push protection, Dependabot et la protection de `main`.

### Licences

Afficher un écran « Licences » dans l'app : JMdict et KANJIDIC2 (EDRDG,
CC BY-SA 4.0), KanjiVG (Ulrich Apel, CC BY-SA 3.0), listes JLPT de Jonathan
Waller (CC BY), modèles et bibliothèques utilisés. Les données dérivées de
ces sources restent sous la même licence.
