# CLAUDE.md

This file guides Claude when working in this repo.

## Language

- Everything that touches the code is written in **English**: commit
  messages, code comments, README, this file, any doc in the repo (rule set by
  the user on 2026-12-20). Do not rewrite git history that is already pushed.
- The app's user interface stays in French.
- Replies to the user (chat) are in French, and say « repo », never « dépôt ».

## Nothing added without telling the user first

Rule set by the user on 2026-12-23 (« Si tu rajoutes qqch, préviens-moi avant de
le faire »), after a number of pages under the books of the home screen that she
had not asked for. Anything visible in the app that she did not ask for (a text, a
number, an icon, a button, a setting, an animation): tell her and wait for her
answer **before** adding it, in a mockup as in the app. A mockup she validates
does not count as her asking for a detail nobody pointed out to her.

## Branches

- Each task works on its own branch (`claude/…`), so a fix can be tested
  without touching the live version, which is built from `main`.
- When a version passes the regression tests it is pushed to `main`, and
  `main` is what goes live. Claude may push directly to `main` here.
- Merged work branches delete themselves (asked by the user on 2026-12-24):
  once the site is published, the `cleanup` job of `deploy.yml` runs
  `scripts/delete-merged-branches.sh`, which deletes the `claude/…` branches
  whose every commit is in the version just released. Nothing to delete by
  hand, nor to ask the user. A branch with a commit that is not released
  stays (a rebased or cherry-picked one too: its commits are not the same). A
  thread whose branch went away while it works only has to push it again.
  Test: `sh scripts/test/delete-merged-branches.sh`.
- **Never delete `main`, `prototype` or `v1`** (the user keeps `v1`,
  2026-12-24). A GitHub ruleset protects the three.

### Version 1 (started 2026-12-20)

- v1 was built on branch `v1` and published at
  https://eddyah.github.io/Yomishiori/v1/ for tests on the iPhone. The user
  validated it on 2026-12-21: `v1` was merged into `main` (live at the
  root, https://eddyah.github.io/Yomishiori/) and the prototype (`main` at
  2187e77) copied to branch `prototype`, built at
  https://eddyah.github.io/Yomishiori/prototype/. The Pages workflow builds
  `main` at the root, `v1` at /v1/ while that branch exists, and
  `prototype` at /prototype/ (a failed prototype build only leaves it out,
  with a warning). A push to `main` or `v1` rebuilds them all. The
  `github-pages` environment allows deployments from `main` and `v1`.
- From now on, work goes to `main` (directly or through a `claude/…`
  branch), after the regression tests (see « Regression tests »: all of
  them, 100 reads included, when reading is touched; the interface tests
  otherwise). `prototype` is frozen, and `v1` stays online. The cloud proxy
  refuses tag pushes and branch deletions.
- A home-screen app on iOS has its own storage, apart from Safari's (and,
  as far as we know, from the site's other home-screen apps): the Carnet
  and the history of the /v1/ app may not appear in the root app. To move them:
  Réglages → Mes données → Exporter in the /v1/ app (there, also on Historique),
  Importer in the other one.
- The prototype and v1 share the site's origin: v1 keeps its own storage
  keys (`shiori1.…`, settings in `shiori1.settings`, read once from the
  prototype's `toumei-proto`) and its own offline cache (`shiori-app`); the
  prototype's service worker leaves /v1/ and /prototype/ alone.
- Plan validated on 2026-12-20 (doc https://claude.ai/artifact/JJGbno7qEHGm34hxErLn6y):
  1 shell (Svelte, theme, tabs, settings, logo, scanner moved in),
  2 word and kanji sheets (KANJIDIC2, KanjiVG, JLPT, related words), 3 Mes
  mots and quiz (IndexedDB; the FSRS reviews first built were replaced by a
  quiz on 2026-12-21, the user disliked them), 4 history with export and
  import, 5 onboarding, licences screen, security points, release (haptics
  dropped by the user on 2026-12-20).
- Code layout: `src/App.svelte` (tabs, theme, settings screen), `src/screens/`,
  `src/lib/` (settings store, icons, tab bar), `src/scan/Scanner.svelte`
  (scan screen markup) and `src/scan/scanner.ts` (the prototype's engine:
  camera, auto freeze, reading, bubbles, text mode, furigana, bottom panel;
  plain TypeScript, imported once its markup is in the page; it talks to the
  rest through `src/scan/bridge.ts`). Leaving the Scanner tab parks the
  camera (see below); a frozen image or a photo is full screen without the
  tab bar.
- Parked camera (2026-12-21): in a home-screen app, iOS
  forgets the camera permission as soon as capture stops and asks again at
  the next `getUserMedia` (WebKit bugs 215884, 327237; she got the prompt
  after each frozen image, photo or tab change). So a frozen image, the
  sleep after 90 s, another tab and a scan reopened from the history park
  the stream (`parkCamera`: kept open, nothing read or drawn) and going back
  to the camera takes it again (`unpark` in `openCamera`), without a new
  request. The parked stream stays on the video element, paused and hidden
  (opacity 0), and is never assigned to it again: at first it was detached
  (`srcObject = null`) and attached back, and on her iPhone the camera then
  showed in a 300 pt box in the middle of the screen and struggled to focus
  (2026-12-22; 300 × 150 is a video's default size). `tuneCamera` only
  applies a zoom or focus mode the track does not have already. It really stops after 10 minutes
  parked (`PARK_MS`), before the iOS photo picker opens (the iOS camera
  needs ours stopped, else black screen), and when the lens setting
  changes. Still unavoidable: a prompt after a photo, and at each launch.
  So that this prompt always follows a tap (validated by the user on
  2026-12-21): going back to the camera without tapping it (closing a photo
  or a frozen image, coming back to the tab or to the app) reuses a running
  or parked camera, else shows the home screen and its « Ouvrir la caméra »
  (`toCamera`, mode `off`; a black « La caméra est éteinte » until the home
  screen was redone on 2026-12-22) instead of opening it.
  « Éteindre » (asked by the user on 2026-12-22, to stop the camera whenever
  she wants): a labelled tool at the right of the bottom bar (`#stop-camera`,
  the place « Tourner » takes on a photo), on the live view and on a frozen
  image while the camera is parked behind it. It really stops the camera, not
  parked, so the iPhone's indicator goes out and iOS may ask for the
  permission at the next opening. Live: the home screen shows, and only a
  tap on « Ouvrir la caméra » opens it again (no tab change or return to the app does). Frozen: the
  image stays.
  It goes dark first (`closeCamera`, asked by the user on 2026-12-23, « un peu
  violent »: her recording showed the image cut to black, then the home screen
  at once, its fade lost while iOS stopped the camera): a veil in the home
  screen's colour covers the camera in 0.22 s (`CAMERA_OUT`), the camera stops
  behind it, then the veil goes away in 0.3 s (`HOME_IN`). The two screens are never
  mixed: the camera stops once the fade itself has finished, not after a timer of the
  same length, which ran ahead when frames were late (the test failed at times). Tab or app left meanwhile: stopped at once (`endClosing`), not parked.
  A photo or a frozen image closed onto the home screen (camera off), and a page
  opened from the home screen, go the same way (`goDark`; « ça va trop vite » for
  the user, 2026-12-23: black for two frames, then the home screen).
  Only the latest opening may act (`liveTurn` in `backToLive`; the user's iPhone,
  2026-12-24: « Impossible d'ouvrir la caméra : The operation was aborted » on the
  home screen, the camera running, the last page's panel over it). « Reprendre »
  touched again before the camera was ready froze it and gave that opening up;
  its `play()` then waited on an empty video, and WebKit aborted it when the next
  stream came. A touch before the camera is ready now does nothing (`liveTrack`),
  and going back to the camera closes the panel, that of a touched bubble too.
  Tests: `scripts/test/camera.cjs` (counts the `getUserMedia` calls) and
  `scripts/test/webkit-camera.py` (WebKitGTK and its mock camera: Chromium does not
  abort that `play()`).
- Home screen (`src/scan/Home.svelte`, `#intro`; the user found the logo with two
  explanations « moche d'avoir ça en permanence », 2026-12-22; mockups
  « Accueil v1 » and « v2 » in `/mnt/project-files/design/accueil/vN/`, her
  choice: option B, with the two buttons aligned). Logo and name at the top
  left; the last page scanned (its book's title and ribbon, « Page 12 sur 12 »,
  else its first line; « Reprendre » reopens it, ✕ comes back here); « Tes
  livres », latest first (→ the book's page in Historique, « Tout voir » → « Par
  livre »: `openAt` in `History.svelte`): up to 3, their covers; beyond, a shelf
  that slides sideways with all of them, the latest one as a cover, the others on
  their edge, thicker with more pages (`src/lib/BookSpine.svelte`; mockup
  « Accueil v3 », option B, chosen by the user on 2026-12-22; not chosen: a
  sliding row of covers). No number of pages under the books: Claude had added
  it, the user had it removed (« trop chargé », 2026-12-23). A book touched there opens (`src/lib/BookFlight.svelte`,
  her idea; mockups « Accueil v4 », option A, « v5 » for the speed, « v6 »,
  option A, for the end, 2026-12-23): it leaves the shelf, turns to face her,
  comes to the middle and opens on its last page (`OPEN_BOOK` in `motion.ts`,
  1.2 s: twice as fast was too fast, twice as slow a little too slow), then
  closes while going to its place at the top of its page of Historique
  (`CLOSE_BOOK`, 0.7 s), where it is the cover; the page comes in around it.
  Before, the open book faded while Historique came in over it: both were mixed
  for a moment. The way back was jerky on her iPhone (2026-12-23): it now waits,
  the book open, until Historique is drawn under the veil (0.6 s at most), and
  the veil goes away instead of the whole page fading in. Never two animations on
  one element there, nor `perspective()` within a transform: in WebKit the book
  was drawn in the top left corner (Chromium does not show it; WebKitGTK does,
  `apt-get install webkit2gtk-driver gir1.2-webkit2-4.1`, filmed under Xvfb).
  A tap skips it; no animation, no flight. Not chosen: its page
  growing into the screen, its page landing on its line of the list, the pages sliding into the list; « N à travailler », the Carnet's own
  count (`toWorkOn` in `src/quiz.ts`), → Quiz. Each part only if it has
  something to show; without any scan, a blank page « Ta première page ».
  « Photo » and « Ouvrir la caméra » (`#start`) on one line, same height and
  shape, on the edges of the cards: keep them aligned. Above them, only when
  needed: camera refused, app closed by the iPhone (« Copier le rapport »), and
  at the first launch « Préparation de la lecture : 12 Mo sur 31 »: the OCR
  worker downloads the models itself when they are not in the offline cache
  (`downloadModels`), and puts them there. `syncHome` in `scanner.ts` shows it
  at launch and whenever the camera is off (« Éteindre », closed photo, 10
  minutes parked), and keeps it until the camera asked from it is ready. Not
  chosen: the launch screen kept as the home (A), the camera opened at launch
  (C: iOS asks for the permission at each launch, WebKit bug 327237). Test:
  `scripts/test/home.cjs` (both themes).
- Word and kanji sheets (milestone 2): `src/lib/sheets/` (`Sheets.svelte`
  shows the top of a stack kept in `src/lib/sheets.ts`: word → kanji → word…),
  data from `src/kanji.ts`, `src/jlptWords.ts` and `lookupEntry` in
  `src/dict.ts`, sound from `src/lib/speak.ts` (iPhone Japanese voice, reads
  the kana). The scanner opens them with `openWordSheet`; the prototype's
  small word card is gone (its « Texte de la bulle » is now the panel opened
  underneath).
- Examples on the word sheet (asked by the user on 2026-12-21, plan
  validated): the grey box with the sentence the word came from is gone;
  at the bottom, « Exemples » (`src/lib/sheets/Examples.svelte`): first that
  sentence or bubble, tagged « Vu dans tes pages » (her wording), if it has
  6 Japanese signs or more; then up to 3 Tatoeba sentences with their
  English (`lookupExamples` in `src/dict.ts`, shards
  `public/jmdict/ex/NN.json` written by `build-jmdict.mjs` from
  `JMdict_e_examp`: the sentences of the entry's senses for that spelling,
  those written with it first; the CI build fails under 10,000). Furigana
  always, whatever the reading settings (tokens from the scanner's kuromoji
  through `tokenize` in the bridge), the word highlighted (as written in
  the sentence, or the token whose dictionary form it is). Credit under
  them and on the Licences screen (Tatoeba, CC BY 2.0 FR). If
  ftp.edrdg.org does not answer (seen on 2026-12-21: connection timeouts
  from GitHub), the build falls back on a cached `JMdict_e.gz` with a
  warning: meanings as before, empty example shards (only « Vu dans tes
  pages » shows); the next build tries again. The CI's
  dictionary cache key is `dictionaries-v2-<month>` since this file
  changed. Local tests: the cloud session cannot download it, copy
  `jmdict/ex/0.json` … `127.json` from the live site into
  `public/jmdict/ex/` (ignored by git). Test:
  `scripts/test/examples.cjs` (both themes).
- Carnet (milestone 3, first part, 2026-12-21; called « Mes mots » until the
  user renamed it on 2026-12-21: tab « Carnet », screen « Mon carnet »,
  buttons « Ajouter au carnet » / « Dans le carnet »): `src/mywords.ts` keeps
  saved words (key `word|reading`, senses, JLPT level, the bubble or
  sentence it was found in) and kanji (meanings, on, kun, level, the word it
  came from) in IndexedDB `shiori1` (stores `words`, `kanji`), loaded into
  Svelte stores `myWords` / `myKanji`; persistent storage is requested at the
  first save. Arrays coming from Svelte state are proxies: copy them before
  `put` (IndexedDB refuses them). `quiz` keeps the last quiz results (see
  Quiz below); an old FSRS `card` field is dropped at load. A word written with one kanji
  whose kanji is also saved (今 and 今, asked by the user on 2026-12-22) is
  one entry: listed only in the Kanji tab with « mot : いま » on its row
  (`soloKanji`), counted once in « à travailler », still found by a search
  in Mots; the quiz asks only the kanji, whose mastery takes the word's
  earlier answers where it has none of that kind (`withWords`), and each
  answer on it is also recorded on the word when the kinds match (meaning,
  or the on/kun reading equal to the word's reading: `wordType`). A
  one-kanji word whose kanji is not saved stays in Mots. Test:
  `scripts/test/merge.cjs`. Word sheet: « Ajouter au carnet » / « Dans le carnet »
  (touch again to remove); each kanji tile and the kanji sheet: « Ajouter » /
  « Ajouté ». Panel lines of saved words end with a vermilion bookmark.
  `src/screens/Words.svelte`: tabs Mots / Kanji, search (word, kana,
  English), order and filters (« Trier et filtrer » below); each line shows its mastery (small bar and %, « nouveau » if never
  asked). No quiz banner over the list any more (« un peu chargé » for the user,
  2026-12-23): the count is in the Quiz tab and on the home screen. Not chosen
  (mockups « Carnet v2 » to « v4 », `/mnt/project-files/design/carnet/vN/`): a
  slimmer banner, the quiz's card in its red, its pattern on « Commencer ».
  Test: `scripts/test/mywords.cjs`.
- « Trier et filtrer » (mockup « Carnet v1 », option A, chosen by the user on
  2026-12-22, `/mnt/project-files/design/carnet/v1/`): one button next to the
  search opens `src/lib/CarnetSheet.svelte`: order (Date, Maîtrise, Niveau;
  kept in the settings, `carnetSort`), JLPT levels (several at once),
  « Seulement à travailler », book. The number of filters is on the button and
  each one shows under the search, to take off with one touch. The list is cut
  under headings that follow the order (Aujourd'hui, Ces 7 derniers jours, Plus
  ancien; Jamais demandés to Maîtrisés; N5 to « Sans niveau JLPT »), except
  while searching. The filters are not kept from one launch to the next.
- Touched word (asked by the user on 2026-12-21: nothing showed which word
  had been touched): a light vermilion box on its characters on the page
  (`touched`, `drawTouched`), kept until another tap, a new image or the
  panel closes; its line in the panel highlighted and scrolled into view
  (`markTouched`); in a tight bubble the word is only marked (its words are
  in the panel); a panel line flashes when touched; closing the word sheet
  clears the mark (asked 2026-12-21). Test:
  `scripts/test/touched.cjs`.
- Home-screen app on iOS 26–27 (WebKit bugs 301108, 313800): the page can be
  shorter than the screen by the status bar height, leaving a strip at the
  bottom the page cannot draw into; iOS fills it with the manifest colour
  (#1c1c1c), not the page background (seen on her iPhone on 2026-12-21, on
  an imported photo). It only happens while the document is shorter than the
  screen, so in the home-screen app (class `standalone`) the root is
  `min(100lvh, 100% + top inset)` tall. If the strip is still there,
  `main.ts` sets class `cut-viewport`: the bottom safe area (`--safe-bottom`)
  is then 0, since the home indicator is already in that strip. The journal
  logs « écran … · page … » at launch and on resize, to check on the iPhone.
  User's choice (2026-12-20): the scan screen stays black in both themes,
  buttons as low as possible.
- Quiz (milestone 3, 2026-12-21, replaces the FSRS reviews « Réviser » the
  user disliked; plan validated by her): tab « Quiz »
  (`src/screens/Quiz.svelte`, logic in `src/quiz.ts`). Start screen: how many
  words and how many kanji (0, 5, 10, 20, Tous; the least mastered first,
  then those never asked, then the rest, with a little chance; the screen no longer says
  « Les moins maîtrisés d'abord », the user, 2026-12-23), and how
  readings are answered: « QCM » (4 choices), « À taper » or « Mélange »
  (at random per question); meanings are always 4 choices (a typed English
  meaning cannot be graded). The choices are remembered (`quizWords`,
  `quizKanji`, `quizMode` in settings). A number kept from before that is now
  above what the Carnet has stays in the settings, and « Tous » shows as chosen
  meanwhile (asked by the user on 2026-12-22: `shownSize`). Questions, at random among those the
  item has: word → reading (only if it has kanji) or meaning; kanji → on,
  kun or meaning. Typed readings: hiragana or katakana alike; romaji typed
  turns into kana as you type (`src/romaji.ts`, « kanji » → かんじ, the iOS
  Japanese keyboard's composition left alone); any on (or kun) reading of the
  kanji is right, a kun reading with or without its okurigana (た or たべる).
  Wrong choices: the user's other words and kanji, plausible variants of the
  reading (voiced, long vowel, small つ), the common words of the kanji
  data and kanji of the same data shard (same JLPT level first). After an
  answer: the right choice turns green (`--ok-fill`, a deep wakatake: white text reads on it in both themes), a wrong one
  vermilion, then the card flips (kept from the reviews; 0.6 s, 0.5 was a little
  too fast for the user, 2026-12-22) to the whole word
  or kanji with Écouter and the mastery before → after. The session follows
  `visualViewport` so the keyboard does not hide the field. End: score, each
  item's new mastery, « Refaire mes erreurs » (same kind of question),
  « Nouveau quiz ». Mastery: each item keeps its last 5 results per kind of
  question (`quiz` = { reading, meaning } or { on, kun, meaning }, 1 or 0);
  mastery = mean over the kinds it has, a kind never asked counting 0 (so
  100 % means every kind known); never asked at all = « nouveau ». Under
  60 % = « à travailler ». Saved at each answer. Tests:
  `scripts/test/quiz.cjs` (QCM and typed, results stored, redo, Carnet).
  Short screens (2026-12-22, a small phone or the browser with its bars:
  « Suivant » was under the tab bar and the quiz was stuck): the session
  scrolls when the choices do not fit, « Suivant » stays above the tab bar
  (`.foot`, sticky) and the card comes back in sight after each answer. Where
  everything fits, as on the test iPhone, nothing changes. Test:
  `scripts/test/quizfit.cjs` (10 sizes).
  Leaving a quiz asks first (asked by the user on 2026-12-23): « Quitter le
  quiz ? » (`BottomSheet`) for ✕ and for another tab (`leave` in `Quiz.svelte`,
  called by `goTo` in `App.svelte`: any new way out of the Quiz tab goes through
  it). Not once every question is answered, nor on the start and result screens.
  ✕ then « Quitter » shows the result so far, as before. A new version does not
  reload the app meanwhile (`quizSession` in `src/lib/nav.ts`). Test:
  `scripts/test/quizleave.cjs` (both themes).
- Smooth transitions (asked by the user on 2026-12-21: switching tabs and
  closing a sheet were abrupt), `src/lib/motion.ts`, all shortened to 0
  with « reduce motion »: a tab's screen slides in from its side, in the
  order of the tab bar, opaque, in 0.3 s (`TAB`, `tabIn` / `tabOut`; agreed with
  the user on 2026-12-23, who saw two screens mixed up in the 0.22 s cross-fade
  used before). The previous one moves 30 % aside under it; towards the scanner
  it slides off over the camera, which does not move, and the scanner is hidden
  only once the next screen is in. Pages opened from a list keep their own fade
  (below); Réglages and its pages slide over the previous screen (`push`, below); the tab bar slides down for a
  frozen image or a photo and back; sheets slide up in 0.29 s (the user's
  own figure, 2026-12-22, after trying 0.3, 0.48, 0.4, 0.35 and 0.27 s), and down in 0.21 s;
  moving to another sheet of the stack (word → kanji) slides its content
  sideways in 0.28 s (`SHEET_IN`, `SHEET_OUT`, `SHEET_NEXT`; 0.22 s was
  too fast for the user, then 0.38 and 0.32 s a little too slow, 2026-12-22). In Historique, what used
  to jump takes 0.34 s (`SOFT`, asked the same day): the ticks, bookmarks and
  buttons of « Sélectionner » open and close, erased or moved scans fold up
  (not those a search leaves out). Swipe a
  sheet down to close it (asked 2026-12-21): from its top bar, or from its
  content once scrolled to the top; past 70 pt (like the bottom panel) or
  flicked, it closes from where the finger left it, at the finger's speed
  (`release` in `motion.ts`), in 0.27 s; else it springs back. The scan panel
  closed by the user slides out the same way (class `leaving`; it used to
  vanish at once). 0.11 s was too fast for her, but she does not want it
  jerky either (2026-12-22). Test: `scripts/test/motion.cjs`.
- Réglages, and from it Avancé, Licences and the presentation (« pas naturel »,
  « trop rapide » for the user, 2026-12-23: a 0.24 s cross-fade over 40 pt mixed
  both screens up): the page stays opaque and slides over the whole width in
  `BOOK_IN`, off it in `BOOK_OUT` (`push` in `motion.ts`), the speed she liked for
  a book's page. The screen below (class `pushed`, `under` while covered, in
  `app.css`) moves 70 px aside in step: change both together. The tab bar stays
  under Réglages (`inert`). The first launch's presentation still fades. What opens
  inside these pages (Exporter's choices, mastery thresholds, messages, « Revenir
  aux valeurs conseillées ») used to jump: `fold`, 0.34 s. Test:
  `scripts/test/push.cjs` (both themes, and « Animations » off).
  Swiped to the right, each of these pages goes back one level (asked by the user
  on 2026-12-23, as a book's page in Historique): `swipeOff` in
  `src/lib/swipeBack.ts`, same finger rules, times and curve as there (`swipeTime`,
  `swipeEase`), the screen below in step. On the presentation, only from its first
  screen and when opened from Réglages: elsewhere a swipe turns its screens. A new
  page over Réglages takes it too (`{@attach swipeOff(…)}`, class `swipe-off`). Test:
  `scripts/test/swipeoff.cjs` (both themes, animations off too).
- A page opened from Historique, the Carnet or the home screen (« pas très smooth
  … trop rapide » for the user, 2026-12-23): the list used to fade out in 0.2 s
  while the page was still being decoded and laid out, hence a jerk, and ✕ went
  through black. Now `openScan` in `scanner.ts` prepares the page first, shown under
  the list for two frames (`data-paging='in'` on the stage), and answers; only then
  does App switch: the list fades out in 0.42 s (`PAGE_IN` in `motion.ts`) while
  the page grows from 94 %, then the panel comes up. ✕: a picture of the page
  (`leaveGhost`) stays under the list for 0.34 s (`PAGE_OUT`); back to the home
  screen, it goes dark first (`goDark`, see « Parked camera »). Test: `scripts/test/opening.cjs` (both themes).
- « Animations » setting (asked by the user on 2026-12-21, Réglages →
  Apparence, on by default, `motion`): off, or when the iPhone asks for
  reduced motion, `src/lib/motion.ts` gives 0 to every transition and puts
  class `still` on the root, which cuts every CSS transition and animation
  (`app.css`; the stroke order « Animer » stays). Code that animates by
  hand checks `moving()`.
- Réglages (redesigned with the user on 2026-12-21, mockup version A,
  `/mnt/project-files/design/reglages/`; keys and defaults unchanged):
  `src/screens/Settings.svelte`, in this order: Furigana (« Kanji que je
  connais déjà »: N5–N1 buttons, N3 lights N5 to N3, the same level again
  goes one back, N5 again = none; « Masquer les furigana maîtrisés » and
  « Retirer les mots maîtrisés de la liste » switches, each with its − / +
  stepper by 10, 50 to 100 %), Caméra (« Avec macro » / « Sans macro »),
  Apparence (theme iPhone / Clair / Sombre, « Animations »), Mes données
  (Exporter, Importer: only here since 2026-12-22, `src/lib/backupText.ts`),
  Plus (Réglages avancés, Revoir la présentation, Licences et sources, logo,
  version, copyright; the data credits are on the Licences screen).
  `src/screens/Advanced.svelte`, pushed from the right: model, resolution,
  when to read again, compute (each row opens the native picker, a
  transparent select; values changed from `DEFAULTS` in vermilion, « N
  réglages modifiés »), « Afficher les cadres de lecture », « Revenir aux
  valeurs conseillées » (those 5 only), metrics, « Copier les mesures »,
  last text read. Rejected by the user: example sentences or word lists in
  Réglages, large theme thumbnails, large camera drawings. Test:
  `scripts/test/settings.cjs`.
- Richer look (asked by the user on 2026-12-22: « un peu trop simple / épuré »;
  mockups validated by her the same day, sources in
  `/mnt/project-files/design/enrichi/`). Washi × Sumi kept, plus:
  - one colour per JLPT level (`--b5` to `--b1` as backgrounds, `--l5` to
    `--l1` for text, in `app.css`: asagi, yamabuki, wakatake, fuji, suo) on
    the stamps, the Carnet's level chips and Réglages' N5–N1 buttons. The
    vermilion is left to readings, buttons and the seal;
  - cream washi paper (`.paper`, always dark ink on it, both themes): every kanji
    tile (`KanjiTile.svelte`), stroke frames, card of the kanji sheet, quiz card,
    foot of Réglages; the sheets have faint fibres (`--washi`);
  - asanoha filigree (`.asanoha`) behind the titles of the Carnet, the quiz
    and Réglages;
  - Carnet (« light » version): same lists; the mastery bar is in the text
    colour, and at 100 % the seal 合格 (`Seal.svelte`) replaces it;
  - kanji sheet (« decorated » version): large centred kanji on a paper card,
    seal when mastered, and the JLPT level as a coloured bookmark slipped into
    the card (`Bookmark.svelte`, her idea), with one traditional motif per
    level: yagasuri N5, seigaiha N4, shippo N3, hishi N2, kikko N1. Kanji
    without a level: no bookmark;
  - quiz: the start card is a small deck of paper cards; question and answer
    on a paper card with the bookmark; seal when mastery reaches 100 %; score
    in a brush circle that closes with it (`ScoreRing.svelte`). No added
    animation (she had the quiz's glow and shake removed);
  - Réglages kept sober on purpose (see her « too much » above);
  - tab bar: the current tab's icon is filled for Carnet, Quiz and Historique
    (asked 2026-12-22), not Scanner's, which is only corners.
  - Historique (mockup validated 2026-12-22): asanoha behind the title; each
    scan is mounted on cream paper, laid a little askew; « Par livre » shows the books as
    Japanese-bound covers in two columns (`src/lib/BookCover.svelte`: 6
    colours `--c0` to `--c5`, one motif each, title on a paper slip), and « Sans livre » as a paper
    pocket (below); a book's page has its cover, « Ajouter des pages » as its main button, and
    Renommer / Supprimer le livre behind « … » (the sheet of a held cover, `BookSheet`). A book keeps its cover: `look` (0 to 5) in the database, the
    least used one when it is created, given at load to older books. Local
    screenshots: the fallback font of the cloud machine (WenQuanYi) stacks
    vertical kanji on top of each other; the iPhone's Hiragino does not.
  - Ribbons of Historique (`src/lib/Ribbon.svelte`; mockups « Historique v1 » to
    « v3 », sources in `/mnt/project-files/design/historique/vN/`): the user found
    the bookmarks « trop simples / rustiques », then the plain red one on a cover
    too, and asked for rounder ends and a drawn number. One shape everywhere: two
    soft tails, sewn on the right, a plum blossom. On a scan: its book's colour
    and motif, the first sign of its title, « + » without a book. On every cover
    of « Par livre »: cream paper, the number of pages in the book's colour
    (option D of v3, her mix of A's shape and B's blossom).
  - « Sans livre » (`src/lib/Pocket.svelte`; the dashed tile with two small scans
    looked empty; mockup « Historique v4 », option B, chosen by the user on
    2026-12-23): a raw paper pocket the size of a cover, its last scans sticking
    out (1, 3 or 5 of them; the front one is the kept image, the others
    thumbnails), their number in a vermilion plum blossom (`Blossom.svelte`,
    shared with the ribbons), a colour no book has. Its page has the pocket at the
    top and « Ranger ces pages »: all of them ticked, « Tout décocher », then the
    books; no « Supprimer » there, « Sélectionner » has it. Only one scan: straight
    to the books. Not chosen: a sheaf tied with a cord (A), a book not sewn yet
    (C). Test: `scripts/test/pocket.cjs` (both themes).
  Motifs and fibres are SVG tiles written by `scripts/gen-patterns.py` into
  `src/assets/patterns/` (no bitmap: images are banned from the repo), used as
  CSS masks. The scan screen, the panel and the page are unchanged. Not
  chosen: kanji as cards in two columns, a coloured band instead of the
  bookmark, ribbons on the Carnet's words. Test: `scripts/test/look.cjs`
  (both themes).
- « Étiquette » style (fonts and buttons; the user found the app « simpliste
  même en termes de police… même les boutons », 2026-12-22; mockups « Style v1 »
  and « Style v2 » in `/mnt/project-files/design/style/vN/`, her choice: v2,
  option A; v1's carved seals and brush strokes were « trop marqués »). Shared
  classes in `app.css`, used by every screen: `.btn` (paper label, inward
  corners, double line; `.seal` = vermilion, the main action), `.label` (the same
  shape for other buttons), `.edge` (a single line: fields, filters, light
  buttons; `.on` filled), `.round`, `.link`, `.tabs`, `.seg`, `.duo`, `.search`, `.field`, `.card`
  (nearly square corners, faint fibres; plain in Réglages, which stays sober).
  The shapes are border masks (`-webkit-mask-box-image`, `label*.svg` from
  `scripts/gen-patterns.py`) on `::before` / `::after`: a button that uses them
  cannot have its own. Titles and buttons in IM Fell English (`--head`, one
  weight, never bold), digits from Shippori Mincho (`Shippori Figures`: the old
  type's 1 and 0 read like i and o); numbers, kanji and stamps stay in
  Shippori (`--title`). The app's name is in the title font too (asked by the user on
  2026-12-22): launch screen, home screen and foot of Réglages; the 栞 after it stays in `--title`. The buttons over the camera image keep their own
  dark look.
  Two fonts for the interface. For a few hours on 2026-12-22 every French text
  was in the title font, at the user's request; she then found it « too much »
  and chose a second font for whatever is not a title among the mockups
  « Style v3 » and « Style v4 » (`/mnt/project-files/design/style/v3|v4/`; not
  chosen: Spectral, Alegreya Sans, Klee One, Newsreader, Lora): v4, option B.
  - `--head` (IM Fell English): titles and section headings, buttons, links,
    tabs, tab bar, book titles, the quiz's verdict. Small ones 16.5 to 17.5 px,
    never under 16; tab bar labels 17.5.
  - `--ui` (Literata, `Literata Text` in `app.css`): everything else, English
    meanings included: subtitles, helps, details, row names in Réglages, what is
    typed, messages, licences. The light weight (300) stands for the normal one,
    600 for bold; `size-adjust: 95%`. Small texts 15 to 15.5 px, 14.5 at least
    for French texts apart from the presentation's small mock-ups.
  Stamps and Japanese keep their own fonts. A new text follows this rule. Test:
  `scripts/test/fonts.cjs` (goes through every screen and lists the texts in the
  wrong font; screenshots in `/tmp/shots/f-*.png`).
- Buttons (« Il faut quand même que les boutons soient cohérents », the user,
  2026-12-23; page « Design system v1 », https://claude.ai/artifact/UbJiUkSUHZWdPjUVySGdDY,
  sources in `/mnt/project-files/design/design-system/v1/`: 23 inconsistencies
  listed there, « Corrige tout oui », 2026-12-24). **Same role, same look,
  everywhere**; a new button takes one of these, never a look of its own:
  - main action: `.btn.seal`, plain vermilion (no pattern on it), 50 px high, text
    21 px; one per screen or sheet;
  - other action: `.btn`, cream, 50 px. Two on one line (`.pair`, `.btn.half`):
    19 px, the red one included;
  - small action within a list or a card: `.label`, 44 px (« Sélectionner », « OK »);
  - light action or option (« Nouveau livre », « Animer », − / +, a
    filter): `.edge`, a thin line;
  - leads elsewhere, or « Tout cocher », « Annuler » of the 7 s message: `.link`,
    red text 19 px, 44 px to touch, with an arrow when it opens a page;
  - an icon alone (copy, Écouter, close, back, « … »): `.round`, cream, 44 px;
    `.round.tight`, drawn 36 px, at the top of the scan panel and of the word
    sheets only; the scanner's own dark ones, 48 px. Écouter has its name only on
    the word sheet;
  - a choice between a few: `.seg`; « Manga / Texte », one button that switches:
    `.duo`; two lists: `.tabs`, the search field always under them;
  - ticks: `.check` in a row with class `picked`.
  Deleting is always called « Supprimer », and always asked in a sheet from the
  bottom, « Annuler » then a red « Supprimer » (`src/lib/Confirm.svelte`;
  `BookSheet` for one book). « Effacer » is only left in the correction of a
  character. Headings of a part: `.lbl` (`--f-part`, 20 px). Usual texts:
  `--f-small`, `--f-help`, `--f-text`, `--f-row`. Marks drawn on the page: `RED`
  in `scanner.ts`, the seal's own red.
- Launch screen « Le marque-page » (chosen by the user on 2026-12-21 among
  three filmed mockups, `/mnt/project-files/design/ouverture/`, sumi
  background in both themes; since 2026-12-22 dark washi with visible fibres,
  `washi-launch.svg`, chosen among three videos in `ouverture/washi/`, fading
  in over 0.3 s from the plain sumi iOS shows first): `src/lib/Launch.svelte`,
  over everything. The
  logo (`public/logo.svg` split into book, bookmark strip and tassel) opens,
  the bookmark drops in and its tassel swings, the name fades in (1.6 s);
  0.35 s still; then the logo slides to the home screen's (`#intro .logo`, top
  left, measured then), the name fades out (it comes back beside the logo;
  sliding too, it crossed it) and the screen fades (about 0.7 s). Over the presentation
  or another screen it only fades. Only at a cold launch: a version reload
  keeps the session (`sessionStorage` `shiori1.launched`). Never with
  animations off; a tap skips to the slide. Test scripts (webdriver) skip
  it unless `localStorage` `dev.launch` is set. Test:
  `scripts/test/launch.cjs`.
- Micro-animations (asked by the user on 2026-12-21, each about 0.3 s at
  most, never delaying a read, all off with the setting): after a new read
  of a still image, furigana and marks appear bubble by bubble, numbers
  popping (`startReveal`, redraws of the overlay); the panel slides up
  (no overshoot), follows the finger and slides back, its word lines come in
  one after the other; quiz: the mastery bar fills from before to after.
  Removed at her request after trying them on the iPhone (2026-12-21 and
  22), do not bring them back: the cream flash when the page freezes (held
  frame or « Figer »), a glow sweeping the page while it is read, a pulse
  on the touched bubble, the panel's bounce (opening and spring-back, and
  its upward give), the bookmark dropping into the Carnet tab on « Ajouter »,
  the quiz's glow on the right answer and shake on a wrong one (the colours
  still say it). Not done, on purpose: strokes drawn by themselves when the
  kanji sheet opens (« Animer » does it on demand). Test:
  `scripts/test/anim.cjs`.
- History (milestone 4, 2026-12-21; spec = the plan's « Historique » and the
  validated mockup): `src/history.ts`, IndexedDB store `scans` (database
  version 2, now 3, opened in `src/db.ts`, shared with the Carnet). Each read of a
  photo, a frozen image or a held still moment of the camera
  (`keepScan` in `scanner.ts`, after `draw`) keeps a JPEG of the image
  (1600 px at most, quality 0.72, about 50 to 220 KB on the test pages), a
  240 px thumbnail, the OCR items and their tokens (coordinates of the image
  read, `readW` × `readH`), the text, the kind (« Livre » in text mode,
  « Manga » with several bubbles, else « Texte ») and its count (bubbles or
  words with kanji). Not kept: reads with fewer than 4 Japanese signs. One
  photo read again (Tourner) updates its scan. A page already in the
  history is not added again (asked by the user on 2026-12-21: she got N
  copies of one page): `samePage` compares the pairs of neighbouring
  Japanese characters of the two readings, 60 % in common at least (Dice;
  the OCR never reads a page twice in exactly the same lines), at least 8
  pairs (else only the same text); its scan moves to the top with the new
  reading and image, unless the old reading had clearly more text (15 %),
  then only its date changes. A page and one bubble of it stay two scans.
  Scans are written one at a time (`storeScan`) so two quick reads of one
  page find each other. Note: the generated test pages all reuse the same
  few sentences, so most of them count as one page. 200 scans
  at most, the oldest erased. `src/screens/History.svelte`: search in the
  text, scans by day (thumbnail, first line with
  Japanese, « Manga · 3 bulles · 1 ajouté · 08:06 », « ajouté » = saved
  words whose sentence is in that scan), « Sélectionner »
  (« Modifier » until 2026-12-22) to file or delete some, or all (« Supprimer (2) », « Tout supprimer »: both ask
  first since 2026-12-24, and « Annuler » shows for 7 s after any erasing, asked by the user on
  2026-12-22: `eraseSoftly`, `restoreScans`).
  Touching a scan reopens it on the Scanner (`openScan` through the bridge):
  photo mode, nothing beside ✕ but « Page 3 / 12 » in a book (« Historique » there
  looked like a button and was removed, the user, 2026-12-23), its image and the saved reading laid out
  again, no new read; ✕ goes back to the list (the camera starts again
  only when the Scanner tab is shown).
- Images of the history in Safari (« Image illisible », a « ? » on the home
  screen, the user, 2026-12-23): a Blob read from IndexedDB is only a link to a
  file, which goes away when its record is written again or deleted. So a page
  loaded at launch, then scanned again, filed or corrected, could not be shown until the app was closed and opened again (its record
  was fine), nor written a second time; « Annuler » after erasing lost the scan
  for good. So `src/history.ts` copies the images into memory (`detached`) before
  it writes or erases a scan: **always go through `putScan`, `removeScans`,
  `restoreScans`**, never write a scan another way. An image that cannot be read
  leaves its paper blank (`src/lib/blankPaper.ts`); touched, the list stays with a
  message (`say` in `src/copy.ts`). Neither Chromium nor a mere reload shows the
  bug: test in WebKitGTK, one process per launch, `scripts/test/webkit-images.py`
  (its header says how to run it).
- Export and import (`src/backup.ts`): one JSON file
  `yomishiori-YYYY-MM-DD.json` (`shiori-…` before 2026-12-22, still imported)
  (`app: "shiori"`, `format: 1`, settings, words and kanji with their quiz
  results, scans with their thumbnail and, if chosen, their image as data
  URLs), built piece by piece (one string per scan). Handed over with the
  share sheet when the browser can share files (« Enregistrer dans
  Fichiers »), else downloaded. Import: refuses another file or a newer
  format; adds the words, kanji and scans not here yet (same id), keeps
  those already here, takes the file's settings; a scan exported without
  its image gets its thumbnail as image (blurry, furigana still in place).
  Test: `scripts/test/history.cjs` (both themes).
- Carnet search (asked by the user on 2026-12-21, plan validated): the
  search field of « Mon carnet » finds the Carnet's words (spelling, kana
  or romaji turned into kana, English) under « Dans ton carnet », then the
  whole dictionary under « Dans le dictionnaire » (words not in the Carnet;
  tap → word sheet, with « Ajouter au carnet »). Dictionary search
  (`searchJapanese`, `searchEnglish` in `src/dict.ts`): kanji through the
  main shards (prefix), kana through `public/jmdict/r/N.json` (256 buckets
  by the first 2 hiragana of the reading), English through
  `public/jmdict/en/N.json` (1024 buckets by the first 3 letters of each
  gloss word, 50 entries per word at most). Both indexes list card numbers;
  each card (« word|reading|common|gloss ») is written once in
  `public/jmdict/c/N.json` (1024 cards per file, sorted by reading, about
  263 files, count in `meta.json` `cards`; asked by the user on 2026-12-22
  to lighten the offline download: 45 → 25 MB raw, 14 → 8 MB gzip, same
  results for all 228,334 keys). An index of the old format (cards as
  strings, from an older offline cache) is still read. Both indexes are written by
  `scripts/build-search.mjs` (called by `build-jmdict.mjs`, `FORMAT` 4;
  the build fails under 100,000 readings or 20,000 English words); the
  bucket function is the same in both files. Ranking: JLPT level (N5
  first, `data/jlpt-words.json`), then JMdict priority (`ke_pri`), then
  length; for English, the word in the first gloss first. Kana-only words
  are not found by kanji, only by reading. Kanji tab: a typed kanji lists
  its kanji sheet under « Dans le dictionnaire ». Local tests: generate the
  indexes from the copied shards (`writeSearchIndex`). Test:
  `scripts/test/search.cjs`.
- Books (asked by the user on 2026-12-21, plan validated): `src/books.ts`,
  IndexedDB store `books` (database version 3), a book is only a title. A new
  scan is in no book until she files it (asked by the user on 2026-12-22). Do
  not bring back the « livre en cours », which took every new scan (localStorage
  `shiori1.book`, now erased at launch). A page scanned again keeps its scan
  and so its book. Words and kanji saved from a scan keep that scan and its book
  (`scan` and `book` on the sheets' refs) and follow it when it moves (« Filing
  scans » below). Historique: « Par jour / Par livre »; a book's page (Renommer:
  the field takes the focus within the tap, iOS opens the keyboard only then,
  and stays while empty; Supprimer: its scans and words stay, without a book). Carnet:
  filter by book in « Trier et filtrer ». Books go into the export (`books`) and come
  back with an import. Test: `scripts/test/books.cjs`.
- Filing scans into a book (asked by the user on 2026-12-22: she had not found
  « Modifier » → « Ranger »; mockup validated the same day, sources in
  `/mnt/project-files/design/ranger/`), four ways: in « Par jour » (and « Sans livre ») a ribbon at the
  right of each scan, « + » without a book, else in its book's colour, opens
  the books; « Sélectionner » → tick → « Ranger N pages dans un livre », the
  main button, above Supprimer / Tout supprimer (on a book's page « Retirer N pages
  du livre » and « Ranger dans un autre livre » instead: a page is never erased
  from a book, asked on 2026-12-22; its words stay in the Carnet); on a book's page, « Ajouter des
  pages » (`src/lib/AddPages.svelte`: the scans without a book, by day, « Tout
  cocher » per day); on a photo or a frozen image, just read or reopened from the
  history, a button at the top right (`#scan-book`: « Ranger », or its book with
  a ribbon), as soon as the page is in the history (`onShown` in the bridge;
  not on the live camera). `BookPicker` and `AddPages` sit in
  `src/lib/BottomSheet.svelte`, moved to `<body>` (a screen is a layer under
  the tab bar, which used to cover the bottom of the picker); its swipe down is
  shared with the word sheets (`src/lib/swipeDown.ts`). The words and kanji
  saved from a page follow it (approved by the user on 2026-12-22; before, those
  saved while the page was loose were missing from the Carnet's book filter):
  `itemsFollow` in `src/books.ts`, on every move of a scan. They must come from
  that page (`comesFrom`: the `scan` kept with them since then, else, for older
  ones or an erased scan, `isFrom` in `src/history.ts` on the sentence kept with
  them, `context`; an older kanji goes with the word it was saved from) and be in its old book or in none; words of another book,
  or also found on a page still in the old book, stay. `isFrom` does not expect
  the lines in reading order: a plain search missed most bubbles of several
  columns (it also gives the « ajoutés » counts of Historique). Pages filed
  earlier: `catchUpItems`, once per phone (localStorage `shiori1.itemsfiled`)
  and after each import. Test: `scripts/test/books.cjs`.
- A book's page swiped to the right goes back to the books, as « ‹ Livres »
  (asked by the user on 2026-12-23): `src/lib/swipeBack.ts`, from anywhere on the
  screen, past a third of the width or flicked. The books show under it
  meanwhile, at the place they keep afterwards (`startSwipe` in
  `History.svelte`; with a copy of the title and tabs when the page is scrolled
  past them). « ‹ Livres » and « Par livre » slide the page away the same way
  (`back`). Not while selecting pages or typing a title. The first version did
  not work well on her iPhone (« Ça ne marche pas très bien », the same day, with
  a video): the empty lower half of a book with one page did not answer, a thumb
  starting a little askew was refused, and the books, put in place when the
  finger started, made the page jump to the middle. So they stay under the page
  all along, unseen (`shelved`), always on the same layer and cut by their own
  `overflow`: in WebKit, `overflow: clip` on their parent left the page half
  drawn, and changing their layer at the end blanked them (WebKitGTK shows both,
  Chromium neither; see « Home screen »). A test that looks for a book must
  therefore leave out `.under`. A book of « Par livre » opens the same way, its
  page sliding in from the right over the books (`enterBook`; from further down
  them, they come back up meanwhile). The way in (0.3 s, the books gone at once)
  and out (0.23 to 0.34 s) were « trop rapides » for the user (the same day):
  `BOOK_IN` 0.54 s and `BOOK_OUT` 0.5 s, starting gently, or at the finger's
  speed. Everything is drawn before it moves (`drawn`, 4 frames, a line of the
  page on screen): in WebKit the first half of the way was lost. The page is as
  tall as the screen meanwhile, else the books showed below a short one. Test: `scripts/test/swipeback.cjs` (both themes,
  animations off too).
- « Par jour » ⇄ « Par livre » (the user, 2026-12-23, with a video: « on a le
  bouton sélectionner qui disparaît et la transition n'est pas naturelle »; one
  list replaced the other at once, or after an empty screen): the two lists slide
  side by side, by day on the left, `VIEW_TURN` 0.46 s (`showView` in
  `History.svelte`), and the paper label of the tabs goes with them (`.tabs` in
  `app.css`: one label for both tabs, so the Carnet's Mots / Kanji too; the tab not selected has
  a thin frame of the same shape, paler than the search field's, asked the same day).
  « Sélectionner » left the title: it is at the right of the first day, with the
  list it selects from (by day, and on a book's page), and comes and goes with
  it. While they move, the lists are cut to what the screen shows: whole, WebKitGTK
  drew only a few frames a second. Test: `scripts/test/viewturn.cjs` (both themes,
  animations off too).
- Deleting books from « Par livre » (asked by the user on 2026-12-23: « Il manque
  un bouton pour supprimer un livre », it was only behind « … » on the book's
  page, which stays): a finger held 0.45 s on a cover (`src/lib/longPress.ts`)
  opens a sheet, Renommer / Supprimer le livre (`src/lib/BookSheet.svelte`; « … »
  opens the same one since 2026-12-24);
  « Sélectionner », beside « Nouveau livre », ticks several books, « Supprimer N
  livres » asks, then deletes them at once. « Sans livre » has neither. Always
  only the books: their scans and words stay, without a book. The three ways then
  show « Annuler » for 7 s (`removeBooks`, `restoreBooks` in `src/books.ts`):
  the books come back with their scans, words and kanji, except what was filed
  elsewhere meanwhile. Historique has one « Annuler » at a time, for the last
  thing erased (`canUndo`). The covers left slide to their places (`flip`). Test:
  `scripts/test/delbooks.cjs` (both themes, animations off, small screens).
- Going back to one's pages (asked by the user on 2026-12-22, built without a
  mockup at her request):
  - « Voir la page » / « Vu dans 3 pages » (`src/lib/sheets/SeePage.svelte`) on
    the sheet of a word or kanji of the Carnet (mockup « Pages d'un mot v1 »,
    `/mnt/project-files/design/pages-mot/v1/`, option A chosen by the user on
    2026-12-22; not chosen: the sentences on the sheet, arrows from page to page).
    On one page of the history: it opens at once. On several: their list
    (`PagesSheet.svelte`, a sheet of the stack), the page it was added from first
    (« Ajouté ici », `pageOf` in `src/books.ts`: the `scan` kept with it, else its
    sentence), then in the order they were first scanned; beyond 6, by book. Found
    by `pagesWith` (`src/pages.ts`) in the words kept with each scan
    (`src/occurrences.ts`): older scans count, offline; a conjugated word too; a
    word written the same with another reading does not; a word cut by the end of a
    column does if both pieces are words of their own (a conjugated verb cut there
    is missed); a kanji counts in any word. Each page is laid out as on the
    screen without being shown (`passages` in `scanner.ts`, about 0.1 s for 200
    pages here, then kept). The page opens on its bubble or sentence, panel
    open, the word marked wherever it is (`markWord`). No button when the word is
    on no page, nor on the scanner (a page is already there). ✕ goes back to the
    same sheet or list, at the same place, over the same tab, search, filters and
    place in the list (`resumed` in `App.svelte`, `last` in `Words.svelte`). The
    same for Historique: ✕ goes back to the open book.
  - Pages of a book: a scan reopened from the history or the Carnet that is in a
    book shows « Page 3 / 12 » and is swiped sideways to the others (`startTurn` to
    `endTurn` in `scanner.ts`, canvas `#turn`). Order: when each page was first
    scanned (the time in its id, since `at` changes when a page is scanned
    again). Mostly vertical text: the next page is on the left, as in the
    printed book, else on the right (`rightToLeft`, Claude's choice). Only on
    the whole image: zoomed in, one finger moves it as before.
  - Taking a word or kanji out of the Carnet: « Annuler » for 7 s
    (`src/removed.ts`, `src/lib/Undo.svelte`, shared with Historique) brings it
    back as it was, mastery included; « Ajouter » touched meanwhile does too.
  Tests: `scripts/test/pages.cjs`, `scripts/test/seen.cjs` (both themes).
- Correcting a misread character (asked by the user on 2026-12-22; mockups
  « Correction v1 » and « v2 », sources in `/mnt/project-files/design/correction/vN/`,
  her choice: v2, option A). One pencil in the panel's header (`#sheet-fix`)
  corrects the active bubble or sentence. **Add nothing to the panel's list**:
  a button under each bubble (v1) was « lourd, vite illisible ». Hidden while the
  panel is collapsed and on a moving image; on a held image it freezes it.
  - The sheet (`src/scan/FixSheet.svelte`): the page cut out beside the
    characters; for the one touched, 6 other signs, typing, « Effacer », or
    « Sa lecture » (the readings JMdict has for the word); « Retaper la bulle »
    when the reader skipped a character; arrows to the other bubbles. Then
    « Annuler » for 7 s. The app never corrects by itself, and the reader learns
    nothing from it.
  - The other signs are the reader's own: at each character, the 16 next
    Japanese signs of the recogniser (`keepRunnersUp` in `vite.config.ts` patches
    ppu-paddle-ocr, the build fails if it changes; `alts` on `OcrItem`). Those
    KANJIDIC2 lacks are dropped, those out of use step back (`stepBack`). A scan
    from before has none: its line is cut out of the kept image and read again
    (`line` request of the OCR worker), except a slanted one.
  - Rules in `src/scan/fix.ts` (pure): a correction is a `Fix`, what was read,
    what is printed and a few characters around. `fixes` stay with the scan
    (`ScanEntry`, exported too); its items, tokens and text are the corrected
    ones, so the search of Historique finds them. When the page is scanned again
    or turned, `storeScan` puts them back on the new reading (`refix`), on screen
    too. A chosen reading (`Token.said`) also picks the dictionary entry.
  - Carnet: words and kanji saved from that text get its new wording (`context`).
    Those that were only a misreading are asked about (« Et dans ton carnet ? »):
    replaced (same date, book and page, quiz back to « nouveau ») or kept.
    « Annuler » also puts the Carnet back.
  Test: `scripts/test/correct.cjs` (both themes, and `live` for the camera).
- Copying (asked by the user on 2026-12-22; mockup « Copier v1 », sources in
  `/mnt/project-files/design/copier/v1/`, her choice: option A). One icon, the
  same everywhere: in the panel's header left of the pencil (`#sheet-copy`: the
  active bubble or sentence), next to the word on its sheet, on the paper card of
  the kanji sheet. Plain text as shown, corrections included, without furigana;
  the sheet's word in its dictionary form. **One sentence at a time, never a
  whole page** (her rule). `src/copy.ts`, icon `CopyIcon.svelte` (a tick once
  copied), message « Copié : … » for 2.6 s (`Copied.svelte`, in `App.svelte`). The
  open panel's title is short (« Bulles », « Bulle », « Texte ») to leave room for
  the three round buttons, and hidden up to 400 pt wide. Not chosen: touching the
  text (B), a « … » menu instead of the pencil (C). Test: `scripts/test/copy.cjs`
  (both themes).
- Search in Historique that opens on the text (asked by the user on
  2026-12-22): a page opened from a search opens its panel on the first bubble
  or sentence with that text, in reading order (`showFound` in `scanner.ts`);
  the text is marked there and wherever it is on the page (`searched`), and its
  word in the list, until the panel is closed. Matching is in `src/find.ts`,
  shared by the list and the page: hiragana = katakana, blanks ignored, and a
  text going on from one line to the next (`inLines`: the scan keeps its lines
  as the OCR listed them, so only lines beside each other are joined; before,
  a word over two columns was missed and unrelated lines matched). Test:
  `scripts/test/find.cjs` (both themes).
- Cross in the search fields (asked by the user on 2026-12-22): Historique and
  the Carnet share `src/lib/SearchField.svelte`; the cross shows only when there
  is text, erases it and leaves the keyboard as it was (open or closed). Text a
  Japanese keyboard has not validated yet: the field is left and taken again
  within the tap, so that the keyboard forgets it. Test: `scripts/test/clear.cjs`
  (both themes).
- First-launch presentation (milestone 5, 2026-12-21; content agreed with
  the user): `src/screens/Onboarding.svelte`, three screens over everything,
  « Scanner » (aim, keep still, furigana appear; photo too), « Toucher »
  (tap a word or bubble, panel, word sheet, kanji sheet), « Garder »
  (Carnet, quiz, mastery, all on the phone), each with a small mock-up in
  the app's own look, redrawn on 2026-12-24 (pages drawn character by character, not with vertical
  `<ruby>`, which browsers draw differently). « Suivant », swipe or dots
  between screens, « Passer » (not on the last one), « Commencer ». Shown
  once: localStorage `shiori1.onboarded` (not in the settings, so a
  backup does not carry it); « Revoir la présentation » in Réglages, Plus
  (formerly À propos). The camera is not asked while it shows: the home screen and its
  « Ouvrir la caméra » come after. Every test script sets
  `shiori1.onboarded` so the presentation does not cover the app. Test:
  `scripts/test/onboarding.cjs` (both themes, a 375×667 screen too).
- Hiding what is mastered (asked by the user on 2026-12-21, both off by
  default, each with its own threshold, 50 to 100 %, default 80 %):
  « Masquer les furigana maîtrisés » (formerly « Pas de furigana pour ce
  que je maîtrise », `hideMasteredRuby`,
  `hideMasteredRubyAt`): no furigana, on the image and in the panel text,
  for a Carnet word mastered at the threshold (found as written, its
  reading checked when the tokens give one, or as the dictionary form of a
  conjugated token) or for a kanji group whose kanji are all mastered
  Carnet kanji; the word stays in the panel's list and can still be tapped.
  « Retirer les mots maîtrisés de la liste » (`hideMasteredWords`,
  `hideMasteredWordsAt`): those words leave the panel's word list. Logic in
  `src/scan/mastered.ts` (mastery from `src/quiz.ts`); the page is redrawn
  only when what is hidden changes (`masterySig`). Test:
  `scripts/test/mastered.cjs`.
- Offline dictionary (asked by the user on 2026-12-21: offline, the panel
  showed furigana but no word meanings, because one shard not cached made
  the whole lookup fail): `src/offline.ts` downloads every data file
  (`jmdict/` 128, `jmdict/ex/` 128, `jmdict/r/` 256, `jmdict/en/` 1024,
  `jmdict/c/` about 263, `kanji/` 64; about 21 MB gzip, about 62 MB
  unpacked on the phone; 28 and 83 before the card table) in the
  background, 4 s after launch, 4 at a time, paused while a page is read
  (`pauseDownload` in `processOnce`), skipping what is already there (so it
  resumes), again when the network comes back. One Cache Storage cache per
  data version, `shiori-data-<jmdict|kanji>-<version>` (`dataVersion`:
  JMdict date plus `.format`, so a new file format gets new caches), shared with
  `public/sw.js` (cache-first there, keyed without `?v=`); offline, a file the
  current version lacks comes from an older version's cache (header
  `x-shiori-stale`, never filed under the new version); the older version and
  old copies in `shiori-app` are deleted only once the new one is complete.
  `lookupWords` uses `allSettled`: a missing shard loses only its words, and
  the panel says « Sens indisponibles hors ligne pour certains mots ».
  Réglages → Mes données, last row « Dictionnaire hors ligne » (plain status
  line: « Téléchargement : X Mo sur 21 Mo », %, bar; « En pause, reprendra
  avec internet »; « Prêt »); the journal logs when it is ready. Test:
  `scripts/test/offline.cjs`.
- Journal: steps logged before `startJournal` (main.ts logs the viewport on
  resize, which iOS fires early in the home-screen app) are kept aside until
  it starts; written directly, they were taken for an unfinished previous
  launch and showed a false crash report (2026-12-21).
- Defaults stated in the plan: Japanese text in the iPhone's Hiragino fonts
  (only the Latin letters of IM Fell English, Shippori Mincho and
  Literata are served, OFL-1.1); history keeps a reduced image (about 200 KB) and the
  reading, 200 scans at most; tapping a kanji with furigana on the page
  opens the word sheet.

## The project

The app is called **Yomishiori** (読み栞, "reading bookmark"). It is an app
for reading Japanese: you scan a text with the phone camera and the app adds
furigana above the kanji, a bit like Google Lens. Built from scratch.

The name was chosen by the user on 2026-12-22; before that the app was called
Shiori, a name several App Store apps already use. The displayed name changed
(screens, home-screen name, name of the exported file, docs), and the user
renamed the repo the same day: `Eddyah/Yomishiori` (Toumei until 2026-12-20,
then Shiori). Kept as they were, on purpose:

- the logo and the 栞 shown after the name;
- every internal name: storage keys (`shiori1.…`), the IndexedDB database
  `shiori1`, the caches (`shiori-app`, `shiori-data-…`), `app: "shiori"` in
  the exported file, `package.json`. **Never rename these**: the user would
  lose her Carnet, books and history, or could not import earlier exports.

An app already on an iPhone home screen keeps the name and the address it was
added with. After a repo rename it has to be added again from the new address,
and the new one starts empty: export before renaming, import after.

### Wanted features

- Live camera scan (no photo needed), furigana over the text. A photo mode
  (take or import a photo) comes on top.
- Tap a word: reading, meaning, JLPT level, pronunciation, add to the
  personal dictionary.
- Sheet for each kanji of the word: meaning, on'yomi, kun'yomi, stroke
  order. Base: the existing page "Kanji du JLPT, N5 à N1" (KANJIDIC2,
  KanjiVG, JLPT lists by Jonathan Waller).
- Meanings of the words that get furigana (JMdict, English). Translating the
  whole text in context is postponed until after the first version.
- Personal dictionary and a quiz with a mastery % per word and kanji
  (Anki-style reviews built first, replaced on 2026-12-21 at the user's
  request).
- Scan history on the phone, with export and import.

### First version ergonomics (chosen 2026-12-18)

- Freeze automatically when the phone stays still for half a second.
- Tap anywhere on the screen to freeze, besides the button.
- Pinch zoom on the frozen image, for small text.
- Manga or book mode detected automatically (vertical or horizontal text).
- No haptic feedback (dropped by the user on 2026-12-20).
- Add a word to the dictionary: tap its line in the bottom panel, then
  « Ajouter au carnet » on its sheet (long press dropped on 2026-12-20).
- Guided first launch in three screens (built 2026-12-21: Scanner,
  Toucher, Garder).
- Technical settings (resolution, model) in an advanced menu.
- Do not heat the phone (asked 2026-12-19): read the text again only after
  the camera moved and then settled, nothing while the image is frozen,
  automatic sleep when nothing moves.
- No torch (dropped).

### Measurement prototype: results (test iPhone, 2026-12-18)

Live: https://eddyah.github.io/Yomishiori/ (capital Y, `/yomishiori/` returns
404). The repo was renamed from Toumei to Shiori on 2026-12-20, then to
Yomishiori on 2026-12-22: GitHub Pages does not redirect the old addresses
(`/Toumei/`, `/Shiori/`), so the app had to be added to the home screen
again. The `toumei-proto` localStorage key keeps its old name (changing it
would reset the user's settings).

- OCR PP-OCRv6 small: about 600 ms per read in WebAssembly (single core),
  **270 ms with WebGPU** (300 ms in total with furigana). PP-OCRv6 tiny is
  faster but misreads kana.
- WebGPU needs the `.onnx` models: the `.ort` ones (CPU-optimised) fail
  (`com.ms.internal.nhwc:Conv`). The build downloads both.
- ppu-paddle-ocr detection downscaled the image to 960 px: we set
  `detection.maxSideLength` to 1920. Recommended resolution 1280 px; frozen
  image and photo are read at 1920 px.
- GitHub Pages caches the page for 10 minutes: the app shows its version
  (commit) and reloads when `version.json` changes.
- Manga (chosen by the user): discreet furigana to the right of the columns,
  in the free space; tapping a bubble opens its text horizontally, large,
  with furigana.
- Small bubbles (chosen 2026-12-19, options 1, 3 and 5): furigana take the
  largest size that fits between the columns without sliding over another
  kanji (`src/ruby.ts`, at least 7 pt). A bubble where they do not fit is
  "tight": underlined with vermilion dashes and a number, and listed in the
  bottom panel, which opens by itself (text set horizontally with furigana,
  a third of the screen, the image scrolls up if the bubble being read is
  underneath, swipe down to close; once closed by hand it only reopens for
  new bubbles). Setting "Kanji que je connais" (N5, N5 and N4…): no furigana
  for those kanji, which frees room (Jonathan Waller's lists in
  `src/jlpt.ts`). The panel is also used for dense horizontal text (choice of
  2026-12-19, Instagram screenshot); it keeps the line breaks of horizontal
  blocks. Order of tight bubbles: manga by bands from top to bottom, right to
  left; horizontal text by cuts (`readingOrder`): a vertical gutter
  separates columns read one after the other, even when their paragraphs
  sit at the same height (2026-12-20).
- Placement: the OCR worker measures the ink of each line in the image
  (`src/ink.ts`); furigana snap to that box, more accurate than the OCR box
  (which overflows, not always evenly). A lone character read below 0.7
  confidence is ignored (patterns taken for kanji). Also dropped
  (`keepText`, 2026-12-20): reads with no kana or kanji, bits of 1 or 2
  signs half the size of the text, printed furigana (kana only, 2 to 4
  signs, tighter than the text; or longer, groups separated by blanks like
  「ちちおや ははおや」, less than 0.72 times the size of the kanji line they
  sit on or beside; without blanks, a pitch along the line under 0.65 times
  that of the kanji line; on a slanted line reread straight, measured in its
  straightened frame), bits of 3 signs or fewer
  with low confidence (< 0.65) or touching the image edge. A bubble is only
  "tight" with at least 2 Japanese signs (the fake bubble 「あ器」).
- Text detection (2026-12-20): ppu-paddle-ocr keeps every pixel of the
  probability map above 0, which swells the lines and glues neighbouring
  columns. The worker applies a threshold of 50/255 first
  (`patchDetectionThreshold`): all columns of the test page are found and
  small bubbles read better. Tried and dropped: detection on 2 megapixels
  (glued columns on other images, and memory), two merged detections, light
  areas of the image as bubble interiors (they leak into the panel
  background). For local tests, `localStorage` `dev.detThresh` and
  `dev.detPixels` change these settings.
- Bubbles: grouping columns uses the boxes from before the ink measurement
  (with the ink, neighbouring bubbles stuck together, 2026-12-19), and two
  lines separated by a stroke (bubble edge, panel edge, page fold) never go
  into the same bubble (`wallBetween`, `src/ink.ts`). Two columns belong to
  the same bubble only if they overlap over at least half of the shorter one
  (rows: 30 % of the shorter one): two bubbles one above the other only touch
  at a corner (2026-12-20). The gap between two columns of a bubble is at
  most 0.55 column width (`VGAP`). A column split into two pieces one above
  the other stays one column (read top to bottom, `sortColumns`), unless the edge
  of a bubble passes between them (`cutColumn` in the worker, `strokeThrough` in
  `src/ink.ts`; the user, 2026-12-24: « ça a pris le décor derrière mixé à la
  bulle », a menu on a wall going down behind a bubble). The scenery is still
  read, as a bubble of its own. Bubble
  order on a manga page (`readingOrder`): bands separated by a gap across
  the whole width, top to bottom; otherwise a gutter (right part first);
  otherwise right to left. A bubble's number stays on screen even if the
  bubble overflows.
- Tilted page (2026-12-20, `src/deskew.ts`): the angle of the columns (or
  rows) is measured on a small image; if the whole page leans by the same
  angle (between 1 and 6°, the three thirds of the page agreeing), the image
  is rotated before reading and the rotated image is displayed. A curved
  page or one shot in perspective (columns fanning out) is not rotated:
  rotating the whole thing hurt the reading. For local tests,
  `localStorage` `dev.noDeskew` turns straightening off.
- Slanted or curved lines (2026-12-20, `rereadSlanted` in the worker, page
  of exercises shot at an angle): the detection map separates each line
  well, but ppu-paddle-ocr crops each line in an upright box; a long line
  slanted or bent by 3 to 10° then gets a box 2 or 3 lines high (furigana
  included), read as gibberish and dropped below 0.5 confidence. The worker
  keeps the thresholded map of the main detection; for each elongated blob
  it fits an axis and a 2nd-degree curve; if its upright box is more than
  1.5 times its thickness, the line is straightened slice by slice, stacked
  in a strip and read again (`service.recognizeBoxes`). It replaces the
  boxes of its strip if it reads more confident text. Excluded: blobs under
  0.7 × the median thickness (printed furigana) or over 2.2 × (glued
  columns, left to `rereadTilted`, which skips lines already reread). The
  item gets an upright box (the straight line, same centre) plus `path`,
  its real centre line: in `main.ts` only furigana, bubble outline
  (`bentOutline`) and taps (`charAt`) use it, through `src/bend.ts`. No
  `findWalls` for these lines (`bentWall` instead). Costs about 4 s more per read in WASM on such
  photos.
  Fixed on 2026-12-24 (the user: « Le panneau prend un peu plus de temps à
  s'afficher », a novel page shot askew): slanted **columns** were stacked one
  above the other in a strip up to 30,000 px tall, which ppu-paddle-ocr shrinks to
  2000 px a side: every column came back as « … », for nothing, and the fat boxes
  left were then read again by `rereadTilted`, the slowest part. Since then a strip
  has one orientation, rows one above the other, columns side by side, never over
  2000 px a side (`MAX_STRIP_SIDE`). On five generated pages, in WASM: 2 times
  faster, and 99 % of the text instead of 35 to 97 % (whole sentences were
  missing). A column already well read by the main pass keeps its text and only
  takes the straightened geometry (`good`), so it no longer looks like a fat box.
  A bent column has no upright side to look for the binding along: `bentWall`
  looks for a stroke following the two columns, and `parted` (`proseBlocks` in
  `scanner.ts`) does not join two bent columns over it, else the facing page came
  in. Test: `scripts/test/slanted.cjs`.
- Tilted zones (2026-12-20, `rereadTilted` in the worker): on a page in
  perspective, detection glued 4 slanted columns of a corner into one box
  (read as gibberish, the others lost). A box thicker than 1.6 characters
  signals this case: its zone (extended to the full height of the text,
  widened according to the angle) is rotated by the angle measured on it
  (`localSkew`, from 1.5°) and read again; the reread replaces the fat boxes
  if it reads more confident text, thin lines already read well are kept
  (compared by their narrow core box, not by the large box that touches the
  neighbours). The box of a reread line is the one that contains the slanted
  column (its four corners rotated back): it joins the text like the others.
  At most 4 zones.
- Text mode (2026-12-20, novels and running horizontal text): a block of at
  least 4 parallel columns (or rows), with the same character pitch,
  starting from the same edge, at most 3 characters apart, with 3 lines of 8
  signs and a median of 10 (`proseBlocks`), is read in one go: columns right
  to left, rows top to bottom (`proseColumns`), then split into sentences at
  。！？ with the closing marks that follow (」…), and at each paragraph end
  (a line that stops 2.5 characters before its neighbours)
  (`splitSentences`); paragraph-end threshold: 1.5 characters (the OCR often
  drops the 「——。」 at the end of a paragraph), and a line ending in a long
  dash ends the sentence. Exercise page (at least 3 lines starting with ①,
  1., (1), 例, or with boxes □, （　）, 「はい・いいえ」, 「・分からない」): no text
  mode, read in blocks like a manga (asked 2026-12-20; also counted: a digit
  at the start of a line, "a"/"b" between two Japanese characters). Bits
  dropped in text mode (2026-12-20, "sentences" 13 and 14 that came from
  nowhere): a line outside the text lying 40 % or more over a text line (a
  duplicate of a reread slanted column), or a short bit (8 signs at most)
  with low confidence (< 0.8) inside the text area; a lone 「こ」, 「J」 or 「」」
  at the bottom of a column right after ？！ is the 」 of the previous
  sentence.
- Open book: the facing page is never read. Vertical text (`otherPage`):
  columns separated from the vertical text block by a stroke (the binding),
  and those beyond, are the facing page, in text mode as in manga mode.
  Horizontal text (`otherPageH`, 2026-12-20, exercise book): on each side,
  at least 2 lines cut by the photo edge, a binding line fitted on their
  start points (x = a + b·y, the binding is not always straight in the
  photo) that no main line crosses, a strip under 35 % of the width, and at
  least 4 long lines (8 signs) on the main side: everything in the strip is
  dropped. Known limit: near the binding, bent columns stick together in
  detection and are misread or lost, even reread at full resolution.
  Manga (the user, 2026-12-24: « la bulle 1 est celle de l'autre page c'est
  confusant »): no block of text to start from, so the worker looks for the
  binding itself (`markFacing`, `src/binding.ts`, on an image 480 px wide). The
  pages sink into it: the printed lines (panel edges) go down to it on its left
  and up again on its right. The text beyond is marked `facing` and `otherPage`
  leaves it out; it stays in the scan. Nothing is left out when both pages are
  meant (the facing one is a strip, 35 % of the width at most, with less than half
  of the signs), nor when the binding is not sure: seen from right above, the lines
  do not bend and the facing page is still read (Claude's choice, rather than
  lose a bubble of the page aimed at: 2 of about 3000 in simulated photos). Scans
  kept before that still have it. Test: `scripts/test/facing.cjs`.
- Text mode panel: one card per sentence. On the photo: no frame, a small
  number per sentence: above the first character of a column; for a row, in
  the left margin at the height of the line where the sentence starts, with
  a small vermilion tick at the exact start of the sentence (user's choice,
  2026-12-20), or in the line spacing if there is no margin; shifted if it
  touches another one, always fully on screen, and the sentence being read
  highlighted piece by piece. Tapping the text opens the nearest sentence.
  The rest of the page (price, publisher, bubbles) keeps manga mode.
  "Manga / Texte" button in the panel: forces one or the other for the
  current image (back to "auto" at the next read). Small manga bubbles do
  not have columns long enough to switch to text mode.
- Auto freeze (2026-12-20, user's choice, replaces furigana on moving
  video): while moving, nothing is shown. As soon as the phone stays still
  for 0.5 s, the current frame is "held" (laid over the video) and read at
  1920 px; furigana settle on it. The camera keeps running behind (no blur
  or zoom jump when resuming): when the image moves more than 30 points or
  8 % zoom from the held frame, it fades out and we wait for the next still
  moment (`holdWatch`, `holdFrame`, `releaseHold`). One read per still
  moment. "Figer" keeps the held frame (without reading it again) and parks
  the camera (v1: see « Parked camera »). Pinching always changes the camera zoom. A plain image (blank
  page) counts as still (`flat` in `src/track.ts`). Sleep (image frozen,
  camera off) after 90 s without motion. Tracking furigana on the video
  (`trackStep`) is only used with continuous reading (advanced setting
  "intervalle").
- Memory (photo that crashed, 2026-12-19): text is detected on at most
  1 megapixel (a 1920 px photo of a block asked the GPU for three times more
  and iOS closed the page), but characters are read on the full image.
  Detecting in tiles was tried: worse (the model sees thicker lines and
  glues neighbouring columns). ONNX Runtime's WebGPU buffer cache is capped
  at 2 buffers per size from 16 MB (plugin in `vite.config.ts`). Crash of
  2026-12-20 (photos and frozen images in a row): each image size filled
  other slots of that pool, up to 1.5 GB. So the pool is also capped in
  total (128 MB, `GPU_CACHE_BUDGET`; the build fails if another ONNX Runtime
  version no longer contains the patterns to patch), and the OCR worker is
  replaced every 10 reads (`recycleOcrWorker`): the old one destroys its
  sessions and its WebGPU device before the new one loads the models (about
  1 s, invisible). The journal logs the GPU pool at each read
  ("réserve GPU … Mo"). User's goal: read 100 pages in a row without a
  crash. WebGPU cannot be measured here (Chromium without a real GPU never
  finishes a read): endurance is tested in WebAssembly. Crash on an A4 page
  (2026-12-20): character recognition batches lines by the width of the
  longest; an A4 line is over 2000 px at 48 px high, and each new width
  created more buffers. A batch is now at most 2560 px wide in total
  (`LOT_WIDTH`, 4 lines at most) and its width is rounded to one of 41 fixed
  sizes (plugin `boundRecognitionBatches` in `vite.config.ts`, the build
  fails if ppu-paddle-ocr changes). Read timeout: 20 s on WebGPU, 120 s on
  WebAssembly (dense pages). If iOS still closes the page while reading a
  photo, the next ones are read at 1280 px until the next version.
- Photo mode: the live camera is stopped before opening the iOS camera
  (otherwise black screen); photo downscaled to 1920 px, without
  `img.decode()` (full-size decode). Do not restart the OCR worker for each
  photo (WebGPU memory climbs, the page crashes). If the iPhone closes the
  page during a photo, the home screen says so. The iOS picker (take a
  photo) also saves the photo to Photos and gives no orientation: nothing to
  do about it from a web page. "Tourner" button (quarter turn, then a new
  read); "Figer" remains the in-app capture, saving nothing.
- Focus: on iPhone Pro, the main lens does not focus up close. We pick the
  "triple" or "dual wide" virtual camera (automatic macro). Zoom is set
  after the first frame arrives: set before, iOS reported it without
  applying it on the first start (wider view than after "Reprendre"). The
  virtual camera id is kept (`shiori.camera`) to open it directly. Setting
  "Objectif de la caméra" (2026-12-20): "Auto, avec macro" (virtual camera,
  default) or "Principal, sans macro" ("Back Camera" alone): on a large page
  held further away, the virtual camera hesitated between lenses and the
  image stayed blurry.
- Scan screen: `touch-action: manipulation` and `gesturestart` blocked (no
  page zoom on double tap or pinch). On the photo or the frozen image,
  pinching zooms (up to ×6) and one finger pans; double tap to reset. The
  page itself does not zoom (`touch-action: none` on the image) and the live
  camera zoom does not change. Live, the tight-bubble panel stays collapsed
  (one line); tapping it opens it.
- Word meanings (2026-12-20, instead of translation): for each word with
  furigana, its dictionary form (kuromoji `basic_form`) is looked up in
  JMdict (English only, `src/dict.ts`). Compound words of 2 or 3 pieces are
  tried first (同い + 年, 仲 + 良く → 仲良い), and the reading in the text
  separates homographs (今日: きょう). Bottom panel: under each bubble,
  「食べる (たべる) : to eat」 (first sense). Tapping a kanji with furigana (or
  its furigana) on the page opens a small card (reading, up to 3 senses,
  "Texte de la bulle" button); elsewhere in a bubble, tapping opens the
  panel as before. Data: `scripts/build-jmdict.mjs` downloads
  `JMdict_e_examp.gz` (`JMdict_e.gz` until 2026-12-21; same entries plus the
  Tatoeba example sentences linked to each sense) from the EDRDG (ftp.edrdg.org, kept in `.cache/`, renewed monthly by the
  CI) and writes `public/jmdict/NN.json` (128 shards by the first character
  of the word) and `meta.json` (date). The app only loads the shards it
  needs, URL `?v=<date>` so the service worker picks up new ones. The CI
  build fails if JMdict is missing. EDRDG credit in "Mesures".
- Whole-text translation: removed on 2026-12-20 (user's decision).
  opus-mt-ja-en translated poorly, and loading it (about +700 MB at peak,
  measured in Chromium, for a 108 MB model) made the iPhone close the page
  from the second translation on, even with reading and translation never in
  memory together. A model already stored on the phone is erased at launch.
- Crash report (`src/journal.ts`): each step is written to local storage,
  with an "in progress" mark removed when the page goes to the background.
  If the mark stayed, the page was killed: the home screen says so, with the
  last step and a "Copier le rapport" button (the full report is also in
  "Copier les mesures", only at the launch after the crash: it is erased
  afterwards). Nothing is sent.
- Zoom: ×1.5 by default (Safari counts zoom from the main lens: ×2 too
  tight, ×1 characters too small, some bubbles were no longer read);
  pinching the live image changes the zoom, remembered (`shiori.zoom`). The
  video stays hidden, and the frozen image shown, until the camera is at the
  right zoom and sharp (`settleCamera`, 2026-12-20): the iPhone still
  changes zoom a few frames after the setting and focuses, so we wait until
  the sharpness of the image centre stops changing (0.35 s at least, 1.5 s
  at most; duration logged in the journal "nette en … ms"). The OCR waits
  too. Then a 0.25 s fade from the frozen image to the video.
- CI: models are cached (`actions/cache`) and downloads retried: Hugging
  Face sometimes answers 429.
- Bug review of 2026-12-19 fixed (report
  `/mnt/project-files/prototype/revue-bugs-cd5c4c1.md`): model or worker
  failure reported instead of looping, OCR timeouts, one camera at a time,
  new read after a large motion, rare kanji (extended planes), screen
  rotation, service worker for offline use (`public/sw.js`), the CI build
  fails if models are missing.
- Still fragile: small marks (す/ず, が/か), isolated words.
- Known limit accepted by the user (2026-12-20): light text on a dark
  background (white title on a black banner) is not read. No second pass on
  the inverted image for now.

### Decisions made

- **Platform**: web app (PWA) for iPhone, opened in Safari and added to the
  home screen. Reason: test on iPhone without a Mac, without a PC and
  without a paid Apple developer account.
- **Nothing paid**: no service, API or hosting.
- **Nothing on a server**: no scan and no translation leaves the phone. All
  processing (OCR, readings, translation) happens on the device. Hosting
  only serves static files. Do not use free DeepL or any service that keeps
  the texts.
- **Source language**: Japanese.
- **Definitions**: English only for now (English JMdict, CC BY-SA 4.0).
  JMdict's French glosses are not under a free licence: do not ship them
  without their authors' agreement.
- **Input**: live camera, plus a photo mode.
- **Translation**: no whole-text translation in the first version
  (2026-12-20); instead, the English meaning (JMdict) of the words with
  furigana. opus-mt-ja-en was tried and removed (quality, memory).
- **Kanji covered**: all of KANJIDIC2, not only the JLPT ones.
- **First milestone**: a measurement prototype (camera, OCR, furigana) to
  measure speed on the test iPhone, before building the rest.
- **Hosting**: public repo and GitHub Pages (free). HTTPS hosting is
  mandatory: Safari only opens the camera on a secure page. GitHub Pages
  does not allow custom HTTP headers (COOP/COEP).
- **Test phone**: iPhone 16 Pro Max, iOS 27.3 (WebGPU available).
- **Push**: Claude may push directly to `main` in this repo.
- **UI framework** (2026-12-20): Svelte 5 + TypeScript, still a PWA. The
  camera and the furigana drawing stay in plain TypeScript.
- **Visual design** (2026-12-20): direction "Washi × Sumi", dark by default
  (sumi #1C1C1C, cards #2A2927, kinari text #EDE6D6, seal #B83A2A, light
  vermilion #E5715F for readings and links), light theme = original Washi
  colours (cream #F4EEE1, ink #1E1B18), setting « Suivre l'iPhone / Clair /
  Sombre ». The scanned page and the bubbles are never darkened. Screens:
  mobile mockup https://claude.ai/artifact/NM6Q41deH5QkuZwkZAjpg2 (tab
  « Écrans de l'app », validated). Logo: asanoha shiori in a book, plain
  pages (`public/logo.svg`, 栞 drawn as a path from Shippori Mincho).
- **Adding words** (2026-12-20): no long press and no « + » button. Bottom
  panel (bubble or sentence with furigana, then « mot (lecture) : sens »
  lines, a small vermilion bookmark when the word is saved) → tap a line:
  word sheet over the page (reading, meaning, JLPT, Écouter, « Ajouter à mes
  mots », its kanji as tiles with « Ajouter ») → tap a kanji: full kanji
  sheet (stroke order, related words). The Carnet has two tabs, Mots and
  Kanji, both reviewed. A photo opens exactly like a frozen image.

### Recommendations, to validate before coding

See the architecture document:
https://claude.ai/artifact/Jmm863hcitvJDkAHX8nrVM

- Stack: TypeScript, Vite, a light framework (Svelte recommended).
- OCR: PaddleOCR in the browser (ppu-paddle-ocr), Tesseract.js as a
  fallback, in a Web Worker. WebGPU when available (iOS 26), otherwise
  WebAssembly.
- Word segmentation and readings: kuromoji.js (IPADIC), behind an interface
  so it can move to Lindera or UniDic.
- Pronunciation: iOS Japanese voice (Web Speech API).
- Reviews: FSRS (ts-fsrs). Built, then replaced by a quiz (2026-12-21).
- Storage: IndexedDB, persistent storage requested, export and import.

### Not decided yet

Do not invent or assume it: ask before deciding.

- Nothing pending at the moment.

Update this section when a decision is made.

### Regression tests (before every release)

Which tests before a release (asked by the user on 2026-12-20, clarified on
2026-12-21):

- A change that touches reading (OCR, bubbles, text mode, furigana drawing,
  memory), and `v1` before it goes to `main`: **all** the tests below, the
  100-read run included, on `main` as on `v1`. Release only if they pass.
- A change that only touches the interface (screens, sheets, settings,
  transitions): the 100 reads may be skipped (her choice), but the interface
  tests still run: 9 (controls, new photo, again), 10 (sheets, Carnet,
  touched word, quiz, transitions, history) and 11 (layout, **imported
  photo** included). Anything that adds work or memory to each read (the
  history keeps an image of every read) counts as touching reading.

Say in the release message which tests ran.

Run them on the build
(`npm run build`, then `npx vite preview --port 5200`, URL
`http://localhost:5200/`): some fixes do not apply to the dev server. Tests
that read the displayed text (expected lines) need a test build,
`VITE_TEST=1 npm run build`, which exposes `__bubbles`, `__sentences`,
`__raw`; the rest of the build is identical (the CI builds without the flag).
Generated pages: `python3 scripts/test/gen-pages.py /tmp/synth` (vertical
novels, horizontal text, dense A4, tilted pages, manga). Checks on the
user's photos happen outside the repo (`/tmp`), then the photos are deleted
(see below).

1. **Endurance and memory**: 100 reads in a row
   (`scripts/test/endurance.cjs`, `N=100`), mixing dense A4 pages, novels,
   manga and tilted pages. No crash, no "timeout", the same number of zones
   on every pass of the same file, memory in a sawtooth with no upward
   trend, worker restarted every 10 reads. (WebGPU never finishes a read in
   Chromium without a GPU: this test runs in WebAssembly.)
2. **Dense A4 pages**: read without a crash or a giant recognition batch
   (the `boundRecognitionBatches` plugin must apply to the build).
3. **Manga**: all bubbles found, reading order (bands top to bottom, right
   to left), exact text of printed bubbles, neighbouring columns never
   mixed, printed furigana dropped, tight bubbles numbered and listed in the
   panel, word meanings under each bubble. Text mode must not trigger there
   (small bubbles).
   Open book: the facing page left out, both pages kept when both are meant, a
   bubble never mixed with the scenery behind it: `scripts/test/facing.cjs`.
4. **Novel (vertical text)**: the columns of a block read as one text, right
   to left; one card per sentence; a sentence spanning two columns joined;
   paragraph ends respected; printed furigana do not scramble the reading;
   no frame per column; the "Manga / Texte" button switches.
5. **Running horizontal text** (summary, back cover): lines read top to
   bottom, sentences joined from one line to the next, separate blocks
   (price, publisher) kept apart.
6. **Tilted pages**: a page tilted by a single angle (1 to 6°) is
   straightened and reads better; a straight, curved or perspective page is
   not rotated (`page redressée de …°` in the journal only when needed).
   Compare with `dev.noDeskew`. Pages in perspective, columns fanning out:
   `scripts/test/slanted.cjs` (nearly all the text in order, nothing from the
   facing page, no zone read a second time).
7. **Sentence and bubble numbers**: hide no character, do not overlap, stay
   on screen (look at enlarged screenshots). Bubble numbers (chosen with the
   user on 2026-12-20, after numbers hid characters of neighbouring bubbles
   on a real manga page): top right corner of the bubble, just outside its
   text, nudged up or right until they cover no text, furigana or other
   number; else smaller and half transparent; hidden once the bubble is
   touched (`badgeSpot`). `scripts/test/badges.cjs` on `packed.jpg` (staggered
   bubbles close together) and the manga pages: 0 numbers on text.
8. **Auto freeze and camera**: nothing while moving, frame held and read
   after 0.5 s still, released on motion, camera sharp before the fade, zoom
   ×1.5 by default, pinch remembered, sleep after 90 s.
9. **Photo in the PWA**: no black screen after "Utiliser la photo",
   "Tourner" button, pinch zoom on the photo, several photos in a row
   without a crash. From a photo and from a frozen image, the bottom bar
   stays: a new photo (camera or library) and « Caméra » / « Reprendre »
   work several times in a row (`scripts/test/again.cjs`; v1 had lost these
   buttons, reported by the user on 2026-12-20). Going back to the camera
   reuses the parked stream, no new permission request
   (`scripts/test/camera.cjs`, and in WebKit `scripts/test/webkit-camera.py`). Every control of the
   prototype is still there and labelled (`scripts/test/controls.cjs`, which
   lists them): v1 had also hidden « Tourner » behind an unlabelled icon.
10. **Word and kanji sheets**: tapping a kanji with furigana opens the word
    sheet (reading, English meanings from JMdict, JLPT, Écouter, its kanji)
    and the bubble's text in the panel underneath; homographs separated by
    the reading; a line of the panel opens the same sheet; a kanji tile
    opens the kanji sheet (meanings, readings, stroke order, « Animer »,
    words with it, previous/next kanji of the word, back, close).
    Carnet: `scripts/test/mywords.cjs` (add, bookmark in the panel, kept
    after a reload, search, filters, remove). Touched word:
    `scripts/test/touched.cjs`. Quiz: `scripts/test/quiz.cjs` (both
    themes). Quiz on short screens: `scripts/test/quizfit.cjs`. Leaving a quiz:
    `scripts/test/quizleave.cjs` (both themes). Transitions and swipe down: `scripts/test/motion.cjs`. A page that
    opens and goes back: `scripts/test/opening.cjs` (both themes).
    History, reopening, export and import: `scripts/test/history.cjs`
    (both themes). Its images in Safari's engine: `scripts/test/webkit-images.py`. Licences screen: `scripts/test/licences.cjs` (both
    themes). Home screen: `scripts/test/home.cjs` (both themes). First-launch
    presentation: `scripts/test/onboarding.cjs`. Hiding
    what is mastered: `scripts/test/mastered.cjs`. Examples on the word
    sheet: `scripts/test/examples.cjs` (both themes). Carnet and
    dictionary search: `scripts/test/search.cjs`. Books:
    `scripts/test/books.cjs`. Deleting books: `scripts/test/delbooks.cjs` (both themes). « Sans livre » and its page: `scripts/test/pocket.cjs` (both themes). « Voir la page », pages of a book swiped, « Annuler »
    in the Carnet: `scripts/test/pages.cjs`; « Vu dans 3 pages »: `scripts/test/seen.cjs` (both themes).
    Correcting a misread character: `scripts/test/correct.cjs` (both themes, and `live`).
    Copying: `scripts/test/copy.cjs` (both themes). Search in Historique
    opening on the text: `scripts/test/find.cjs` (both themes). Cross of the search
    fields: `scripts/test/clear.cjs` (both themes). A book's page swiped back to the
    books: `scripts/test/swipeback.cjs` (both themes). « Par jour » / « Par livre »:
    `scripts/test/viewturn.cjs` (both themes). Word and kanji merged in the Carnet:
    `scripts/test/merge.cjs`. Launch screen and « Animations »:
    `scripts/test/launch.cjs`. Réglages: `scripts/test/settings.cjs`, its transitions: `scripts/test/push.cjs`, swiped back: `scripts/test/swipeoff.cjs`. Micro-animations: `scripts/test/anim.cjs`.
    Offline dictionary: `scripts/test/offline.cjs`. Look (JLPT colours,
    paper, seal, bookmark, filled tab icon): `scripts/test/look.cjs`. Title font and
    text font each in their place: `scripts/test/fonts.cjs` (both themes).
11. **Layout of every scan screen** (asked by the user on 2026-12-21, after
    the bottom strip was fixed for the camera but still there on an imported
    photo): check the bottom bar, the panel and the edges of the screen on an
    **imported photo (library)** as well as on a photo taken, the frozen image
    and the live camera, in both themes, with a normal and a short
    home-screen viewport (`screen` 430×932, `innerHeight` 870,
    `navigator.standalone`): `scripts/test/layout.cjs`, then look at its
    screenshots. The strip itself only shows on the iPhone: ask her.
12. **Expected lines on the user's photos** (asked 2026-12-20: stability
    alone had missed "sentences" 13 and 14 coming from nowhere, and the top
    of an exercise page never read): for each photo sent by the user, a list
    of the expected lines, written by hand while looking at the photo, kept
    **outside the repo** (project folder `/mnt/project-files/tests/attendu/`,
    one file per photo named `<name>-<first 8 of the md5 of the file read>.txt`;
    prefixes `?` optional, `!` facing page / must not be read, `~` printed
    furigana; `LISEZMOI.md`, `attendu.py`, `collect.cjs` in the same folder).
    Each test compares the reading with that list: no line missed, nothing
    extra (patterns, duplicate pieces of lines, printed furigana), nothing
    from the facing page. A gap blocks the release, or is recorded as a known
    limit with the user's agreement.

After the release: wait for the CI, check that the live site shows the new
version (`version.json`), then tell the user what was tested and what still
needs checking on her iPhone (WebGPU). The merged work branches are deleted by
the workflow (see « Branches »).

### Photos and screenshots: never in the repo

The repo is public. Photos, screenshots and scans of manga, books or any
other text, sent by the user or used for testing, must **never be in a
commit**: on no branch (`main`, `v1`, `claude/…` or any other), not even
for a moment, not even as test images or fixtures, not even in a commit
undone afterwards (a pushed commit stays readable in the history). Rule
restated by the user on 2026-12-21. Keep them outside the repo (`/tmp`,
project folder). Only the app icons (`public/icon-*.png`) are in the repo;
the test pages are generated (`scripts/test/gen-pages.py`), never committed.

Three guards:
- `.gitignore` ignores every image and video file except the icons (never
  use `git add -f` on one).
- `scripts/check-images.sh` lists any image or video other than the icons.
  At the start of each session, install the pre-commit hook that runs it on
  what is about to be committed: `git config core.hooksPath scripts/hooks`.
- The Pages workflow runs it on each branch it builds and fails (nothing
  is published) if an image got in.

Before each commit, still check `git status` and `git diff --cached --stat`.
If an image ever got into a pushed commit, stop and tell the user at once:
removing it means rewriting history, which only she can decide.

Delete the user's photos and screenshots at the end of each test (asked by
the user on 2026-12-20): working copies (`/tmp`…), test screenshots, test
videos made from her photos, and copies in the project folder
(`/mnt/project-files/uploads/hearth/`). The copies attached to the thread
(`/mnt/user-data/uploads`) are read-only: tell her. For long-running or
memory tests, prefer generated Japanese pages over her photos.

### Legal framework

Report (not legal advice): https://claude.ai/artifact/9afvQ6yEbvYuwtCM3jMify

- No scan or translation stored on a server, no sharing of translated pages,
  no training on scans.
- French glosses of JMdict and French meanings of KANJIDIC2: do not ship
  them (keep only English at import).
- KANJIDIC2 SKIP codes: separate licence, do not display them.
- Update the EDRDG data regularly.
- If the app ever goes to the stores: privacy policy, explicit consent
  before anything is sent to a third party.

### Security (review of 2026-12-18, points fixed on 2026-12-21)

- `deploy.yml` only gives `pages: write` and `id-token: write` to the
  deploy job (2026-12-19).
- PaddleOCR models: a fixed list in `scripts/copy-assets.mjs`, each file
  pinned by its SHA-256 (`MODELS`). A cached or downloaded file that does
  not match is never served and the CI build stops. The app always loads
  the models served with it (`modelUrls` in `ocr.worker.ts`), never Hugging
  Face. KanjiVG is pinned the same way (`build-kanji.mjs`).
- Content Security Policy, as a meta tag added at build (`CSP` in
  `vite.config.ts`; GitHub Pages cannot send headers): only the app's own
  files load and run, WebAssembly allowed, no third-party connection.
  Anything it blocks is logged in the journal (« CSP bloque … », `main.ts`),
  and every test script fails on a CSP message in the console. When adding
  a resource from elsewhere, change the policy on purpose.
- `ort-setup` stays imported before ppu-paddle-ocr (ONNX Runtime files from
  the app, not from jsdelivr); the CSP would block jsdelivr anyway.
- GitHub: Dependabot alerts on; `main` protected by a ruleset (no deletion,
  no force push). Secret scanning and push protection left off by the user
  (no secrets in the project). `npm audit`: 0 vulnerabilities (2026-12-21).
- Known, accepted: the origin eddyah.github.io is shared with any other
  Pages site of the user (camera permission, storage).

### Licences

- Yomishiori's own code is **all rights reserved**: `LICENSE` says
  "Copyright (c) 2026 Eddyah. All rights reserved." (the user's pseudonym,
  never her real name), `package.json` has `"license": "UNLICENSED"`. Third-
  party data, models and libraries keep their own licences.
- `THIRD_PARTY_NOTICES.txt` (repo root, also served by the site and linked
  from the "Mesures" screen) lists every npm package that ends up in the
  build, the models and the data, with their licence texts. It is generated
  by `scripts/third-party-notices.ts` (Vite plugin) at each build: packages
  are found from the bundles (page and workers) plus the packages copied as
  assets; models and data are described in `DATA` in that script. Locally
  the build rewrites the root file; in CI the build fails if the committed
  file is out of date, if a package has no licence text, or if its licence
  is not in `ALLOWED`. **Each time a dependency, a model or a data file is
  added, removed or changed**: update `DATA` or `LICENSE_OVERRIDES` if
  needed, run `npm run build`, read the diff of `THIRD_PARTY_NOTICES.txt`
  (check any new licence: copyleft, attribution) and commit it with the
  change. Licence texts missing from packages are in `licenses/`.
- Licences screen (v1 milestone 5, 2026-12-21): Réglages → « Licences et
  sources » (`src/screens/Licences.svelte`). One card per data source or
  model (JMdict, Tatoeba, KANJIDIC2, KanjiVG, JLPT lists, IPADIC, PaddleOCR
  models):
  what Yomishiori uses it for, its owner, its licence (linked), the version in
  use (dates from `jmdict/meta.json` and `kanji/meta.json`) and what was
  changed for Yomishiori (CC BY-SA asks for it), plus a link to the source.
  Libraries and fonts are read at run time from the served
  `THIRD_PARTY_NOTICES.txt` (the « npm packages included in the app »
  section), so the list follows the dependencies; `LIBS_FR` only adds a
  French description. When a data source or model is added, add its card
  to `data` in that screen as well as to `DATA`. The « À propos » card of
  Réglages no longer carries a credit (redesign of 2026-12-21). Data derived from these sources stays
  under the same licence.

### Kanji data (v1, milestone 2)

- `scripts/build-kanji.mjs` (run by `copy-assets.mjs` after JMdict):
  KANJIDIC2 from the EDRDG (`.cache/kanjidic2.xml.gz`, English meanings
  only, no SKIP codes), KanjiVG from a pinned GitHub release checked by
  SHA-256 (bump `KANJIVG` to update), and up to 8 common JMdict words per
  kanji (ranked by `nfXX`, then the other priority lists, then length).
  Output: `public/kanji/NN.json` (64 shards by code point) and `meta.json`.
  The CI build fails if it is missing or looks wrong (fewer than 10,000
  kanji or 6,000 with strokes). Bump `FORMAT` when the output changes.
- `data/jlpt-words.json`: JLPT level of words by reading, regenerated by
  hand with `node scripts/build-jlpt-words.mjs` and committed; copied to
  `public/` at build.
- The cloud sessions cannot reach ftp.edrdg.org nor GitHub release
  downloads: copy `kanji/` and `jmdict/` from the deployed /Yomishiori/ site
  for local tests.
