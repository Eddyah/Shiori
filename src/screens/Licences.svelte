<script lang="ts">
  // Licences screen (v1 milestone 5): what Yomishiori uses, from whom, under which
  // licence. The data licences (EDRDG for JMdict and KANJIDIC2, KanjiVG, the
  // JLPT lists) ask for this credit in the app; derived data stays under the
  // same licence. The libraries are read from THIRD_PARTY_NOTICES.txt (built
  // with the app), which also holds every full licence text.
  import { onMount } from 'svelte'
  import Icon from '../lib/Icon.svelte'
  import { push } from '../lib/motion'
  import { swipeOff } from '../lib/swipeBack'
  import { scanner } from '../scan/bridge'
  import { kanjiDate, kanjiVgVersion } from '../kanji'

  let { onclose }: { onclose: () => void } = $props()

  const NOTICES = 'THIRD_PARTY_NOTICES.txt'
  const CC_BY_SA_4 = 'https://creativecommons.org/licenses/by-sa/4.0/deed.fr'
  const CC_BY_SA_3 = 'https://creativecommons.org/licenses/by-sa/3.0/deed.fr'
  const CC_BY = 'https://creativecommons.org/licenses/by/4.0/deed.fr'

  let jmdict = $state('')
  let kanjidic = $state('')
  let kanjivg = $state('')
  let libs = $state<{ name: string; version: string; licence: string; by: string }[]>([])

  onMount(() => {
    // Dates come as 2026-12-20 (JMdict, KANJIDIC2) or 20250816 (KanjiVG).
    const fr = (d: string) => d.replace(/^(\d{4})-?(\d\d)-?(\d\d)$/, '$3/$2/$1')
    void scanner.then((api) => api.jmdictDate()).then((d) => (jmdict = fr(d)))
    void kanjiDate().then((d) => (kanjidic = fr(d)))
    void kanjiVgVersion().then((v) => (kanjivg = fr(v)))
    // « name version (licence), by author » lines of the npm section.
    void fetch(NOTICES)
      .then((r) => (r.ok ? r.text() : ''))
      .then((t) => {
        const npm = t.split(/^npm packages included in the app$/m)[1] ?? ''
        libs = [...npm.matchAll(/^(\S+) (\d\S*) \(([^)]+)\)(?:, by (.+))?$/gm)].map((m) => ({ name: m[1], version: m[2], licence: m[3], by: m[4] ?? '' }))
      })
      .catch(() => {})
  })

  type Source = { name: string; use: string; owner: string; licence: string; licenceUrl: string; site: string; note?: string }
  const data: Source[] = $derived([
    {
      name: 'JMdict',
      use: 'Sens des mots (en anglais)',
      owner: 'Electronic Dictionary Research and Development Group (EDRDG)',
      licence: 'CC BY-SA 4.0',
      licenceUrl: 'https://www.edrdg.org/edrdg/licence.html',
      site: 'https://www.edrdg.org/jmdict/j_jmdict.html',
      note: `${jmdict ? `Version du ${jmdict}. ` : ''}Converti pour Yomishiori : sens en anglais seulement, avec les liens vers les phrases d’exemple, découpé en fichiers. Ces fichiers restent sous la même licence.`,
    },
    {
      name: 'KANJIDIC2',
      use: 'Fiches kanji : sens, lectures on et kun, nombre de traits, clé',
      owner: 'Electronic Dictionary Research and Development Group (EDRDG)',
      licence: 'CC BY-SA 4.0',
      licenceUrl: 'https://www.edrdg.org/edrdg/licence.html',
      site: 'https://www.edrdg.org/wiki/index.php/KANJIDIC_Project',
      note: `${kanjidic ? `Version du ${kanjidic}. ` : ''}Converti pour Yomishiori avec KanjiVG et les mots courants de JMdict : sens en anglais seulement, sans les codes SKIP. Ces fichiers restent sous les mêmes licences.`,
    },
    {
      name: 'Tatoeba',
      use: 'Phrases d’exemple de la fiche d’un mot, avec leur traduction anglaise',
      owner: 'Les contributeurs de Tatoeba ; liens avec JMdict tenus par l’EDRDG',
      licence: 'CC BY 2.0 FR',
      licenceUrl: 'https://creativecommons.org/licenses/by/2.0/fr/',
      site: 'https://tatoeba.org/',
      note: 'Trois phrases au plus par mot, telles quelles.',
    },
    {
      name: 'KanjiVG',
      use: 'Ordre des traits des kanji',
      owner: 'Ulrich Apel et les contributeurs de KanjiVG',
      licence: 'CC BY-SA 3.0',
      licenceUrl: CC_BY_SA_3,
      site: 'https://kanjivg.tagaini.net/',
      note: kanjivg ? `Version du ${kanjivg}.` : undefined,
    },
    {
      name: 'Listes du JLPT',
      use: 'Niveau JLPT des kanji et des mots, kanji que tu connais',
      owner: 'Jonathan Waller (tanos.co.uk) ; vocabulaire tenu à jour par Open Anki JLPT Decks (Jamie Sinclair, licence MIT)',
      licence: 'CC BY',
      licenceUrl: CC_BY,
      site: 'https://www.tanos.co.uk/jlpt/',
    },
    {
      name: 'IPADIC',
      use: 'Découpage du texte en mots et lectures (dans kuromoji.js)',
      owner: 'Nara Institute of Science and Technology (NAIST), ICOT',
      licence: 'licence IPADIC',
      licenceUrl: NOTICES,
      site: 'https://github.com/taku910/mecab',
    },
    {
      name: 'Modèles PaddleOCR',
      use: 'Lecture du texte (PP-OCRv6, PP-OCRv5), convertis par ppu-paddle-ocr-models',
      owner: 'PaddlePaddle Authors',
      licence: 'Apache 2.0',
      licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
      site: 'https://github.com/PaddlePaddle/PaddleOCR',
    },
  ])

  const LIBS_FR: Record<string, string> = {
    '@fontsource/shippori-mincho': 'Police Shippori Mincho (nom de l’app, chiffres)',
    '@fontsource/im-fell-english': 'Police IM Fell English (titres et boutons)',
    '@fontsource/literata': 'Police Literata (textes)',
    '@patdx/kuromoji': 'Découpage en mots et lectures (kuromoji.js)',
    'onnxruntime-web': 'Exécution des modèles de lecture (ONNX Runtime)',
    'ppu-ocv': 'Traitement des images pour la lecture',
    'ppu-paddle-ocr': 'Lecture du texte avec PaddleOCR',
    svelte: 'Interface de l’app',
  }
</script>

<section class="screen licences swipe-off" aria-labelledby="licences-title" transition:push|global {@attach swipeOff({ below: '.settings', onback: () => onclose() })}>
  <div class="top">
    <button type="button" class="round" aria-label="Retour aux réglages" onclick={onclose}><Icon name="back" /></button>
    <h2 id="licences-title">Licences</h2>
  </div>

  <p class="intro">Yomishiori fonctionne grâce à des dictionnaires, des données et des logiciels libres. Merci à leurs auteurs.</p>

  <h3 class="lbl">Dictionnaires, données et modèles</h3>
  {#each data as d (d.name)}
    <article class="card src">
      <div class="head">
        <h4>{d.name}</h4>
        <a class="tag" href={d.licenceUrl}>{d.licence}</a>
      </div>
      <p class="use">{d.use}</p>
      <p class="owner">© {d.owner}</p>
      {#if d.note}<p class="note">{d.note}</p>{/if}
      <a class="site" href={d.site}>Site de la source <Icon name="chevron" size={14} /></a>
    </article>
  {/each}

  <h3 class="lbl">Bibliothèques et polices</h3>
  <div class="card group">
    {#if libs.length}
      {#each libs as l (l.name)}
        <div class="lib">
          <div>
            <div class="lib-name">{l.name} <span class="ver">{l.version}</span></div>
            <div class="lib-use">{LIBS_FR[l.name] ?? ''}{LIBS_FR[l.name] && l.by ? ' · ' : ''}{l.by}</div>
          </div>
          <span class="tag">{l.licence}</span>
        </div>
      {/each}
    {:else}
      <p class="note">Liste dans le fichier des licences ci-dessous.</p>
    {/if}
  </div>

  <h3 class="lbl">Textes complets</h3>
  <div class="card group">
    <p class="note">Tous les textes des licences, et ce qui a été modifié pour Yomishiori, sont dans <a href={NOTICES}>THIRD_PARTY_NOTICES.txt</a>. Licences Creative Commons : <a href={CC_BY_SA_4}>BY-SA 4.0</a>, <a href={CC_BY_SA_3}>BY-SA 3.0</a>, <a href={CC_BY}>BY</a>.</p>
    <p class="note">Yomishiori © 2026 Eddyah, tous droits réservés. Les données et logiciels ci-dessus gardent leurs propres licences.</p>
  </div>
</section>

<style>
  .licences { z-index: 26; padding-bottom: max(32px, var(--safe-bottom)); }
  .top { display: flex; align-items: center; gap: 14px; margin: 4px 0 14px; }
  .top h2 { margin: 0; font: 400 34px/1.05 var(--head); }
  .intro { margin: 0 2px 6px; color: var(--ink2); font: 400 16px/1.43 var(--ui); }
  h3.lbl { margin: 22px 2px 8px; }
  .src { padding: 14px 16px; margin-bottom: 10px; }
  .head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
  h4 { margin: 0; font: 400 20px/1.3 var(--head); }
  .tag {
    flex: none; font-size: 13.5px; font-weight: 700; padding: 3px 8px; border-radius: 8px; background: var(--deep);
    color: var(--ink2); text-decoration: none; white-space: nowrap;
  }
  a.tag { color: var(--shu); }
  .use { margin: 4px 0 0; color: var(--ink); font: 400 16px/1.38 var(--ui); }
  .owner { margin: 4px 0 0; color: var(--ink2); font-size: 14px; }
  .note { margin: 6px 0 0; font-size: 14px; color: var(--mute); }
  .site { display: inline-flex; align-items: center; gap: 2px; margin-top: 8px; color: var(--shu); text-decoration: none; min-height: 28px; font: 400 18px/1.3 var(--head); }
  .group { padding: 4px 16px 12px; }
  .lib { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-top: 1px solid var(--line); }
  .lib:first-child { border-top: 0; }
  .lib-name { font-size: 14px; font-weight: 700; word-break: break-word; }
  .ver { font-weight: 400; color: var(--mute); font-size: 13.5px; }
  .lib-use { font-size: 13.5px; color: var(--mute); margin-top: 2px; }
  .group .note a { color: var(--shu); }
</style>
