<script lang="ts" module>
  import { NO_FILTERS, type Filters } from '../lib/CarnetSheet.svelte'
  // Where the list was when it was left.
  let last: { tab: 'words' | 'kanji'; query: string; filters: Filters; top: number } | null = null
</script>

<script lang="ts">
  // Carnet, titled « Mon carnet » (name chosen by the user on 2026-12-21, was
  // « Mes mots »; mockup « Écrans de l'app », validated 2026-12-20): two tabs,
  // Mots and Kanji, a search on the word, its reading (romaji too) or its
  // English meaning, in the Carnet then in the whole dictionary (asked by the
  // user on 2026-12-21: two sections, « Dans ton carnet » / « Dans le
  // dictionnaire »; a kanji typed in the Kanji tab opens its sheet),
  // one button for the order and the filters (CarnetSheet.svelte; mockup
  // « Carnet v1 », option A, 2026-12-22), the list under headings that follow
  // the order. Touching a line opens its sheet; each line shows its mastery.
  // Look validated on 2026-12-22: asanoha behind the title and in the quiz
  // banner, kanji on cream paper, levels in their colours, seal at 100 %.
  import { onDestroy, onMount, untrack } from 'svelte'
  import Icon from '../lib/Icon.svelte'
  import Stamp from '../lib/sheets/Stamp.svelte'
  import Seal from '../lib/sheets/Seal.svelte'
  import CarnetSheet from '../lib/CarnetSheet.svelte'
  import { settings } from '../lib/settings'
  import KanjiTile from '../lib/sheets/KanjiTile.svelte'
  import { openWordSheet, sheets } from '../lib/sheets'
  import { loadMyWords, myKanji, myWords, soloKanji, storeError, wordId, wordsOfKanji, type MyKanji, type MyWord } from '../mywords'
  import { kataToHira } from '../kana'
  import { toKana } from '../romaji'
  import { lookupEntry, searchEnglish, searchJapanese, type Card } from '../dict'
  import { kanjiInfo, type KanjiInfo } from '../kanji'
  import { books, loadBooks } from '../books'
  import { isWeak, mastery, toWorkOn, withWords } from '../quiz'

  let { onsettings, onquiz, resume = false }: { onsettings: () => void; onquiz: () => void; resume?: boolean } = $props()

  // Back from the page of a word (« Voir la page »): the same tab, search,
  // filters and place in the list.
  const was = untrack(() => resume) ? last : null
  let screenEl = $state<HTMLElement>()
  let top = 0
  onMount(() => {
    if (was) screenEl?.scrollTo(0, was.top)
  })
  onDestroy(() => (last = { tab, query, filters, top }))

  const KANJI = /[\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3134f}]/u

  let tab = $state<'words' | 'kanji'>(was?.tab ?? 'words')
  let query = $state(was?.query ?? '')
  // Levels, « à travailler » (quiz mastery under 60 % or never asked) and book
  // (words and kanji saved from a scan of that book).
  let filters = $state.raw<Filters>(was?.filters ?? NO_FILTERS)
  let sorting = $state(false)
  const nFilters = $derived(filters.levels.length + (filters.weak ? 1 : 0) + (filters.book ? 1 : 0))
  void loadMyWords()
  void loadBooks()

  const allWords = $derived([...$myWords.values()].sort((a, b) => b.added - a.added))
  // A one-kanji word whose kanji is in the Carnet is listed with that kanji.
  const words = $derived(allWords.filter((w) => !soloKanji(w, $myKanji)))
  const kanji = $derived([...$myKanji.values()].sort((a, b) => b.added - a.added))
  const mw = (w: MyWord) => mastery({ kind: 'word', w })
  const mk = (k: MyKanji) => mastery({ kind: 'kanji', k: withWords(k, wordsOfKanji(k.ch, $myWords.values())) })
  const toWork = $derived(toWorkOn($myWords, $myKanji))
  const weakWords = $derived(toWork.words.length)
  const weakKanji = $derived(toWork.kanji.length)
  const weakAll = $derived(weakWords + weakKanji)
  const any = $derived(words.length + kanji.length > 0)

  // Search in kana too: katakana typed or read match their hiragana.
  const norm = (s: string) => kataToHira(s.trim().toLowerCase())
  const q = $derived(norm(query))
  const keep = (level: number | null, m: number | null, book?: string) =>
    (!filters.book || book === filters.book) && (!filters.weak || isWeak(m)) && (!filters.levels.length || (level !== null && filters.levels.includes(level)))
  const shownWords = $derived(
    (q ? allWords : words).filter((w) => keep(w.level, mw(w), w.book) && (!q || norm(w.word).includes(q) || norm(w.reading).includes(q) || inReading(w.reading) || w.senses.some((s) => s.toLowerCase().includes(q)))),
  )
  const shownKanji = $derived(
    kanji.filter(
      (k) =>
        keep(k.level, mk(k), k.book) &&
        (!q || k.ch === query.trim() || wordsOfKanji(k.ch, $myWords.values()).some((w) => norm(w.reading).includes(q) || inReading(w.reading)) || [...k.on, ...k.kun].some((r) => { const n = norm(r).replace(/[.-]/g, ''); return n.includes(q) || (!!kana && n.includes(kana)) }) || k.meanings.some((m) => m.toLowerCase().includes(q))),
    ),
  )
  const weak = $derived(tab === 'words' ? weakWords : weakKanji)

  // Headings of the list, in the chosen order; inside each, the newest first
  // (by mastery: the least known first). None while searching.
  type Item = { level: number | null; added: number }
  function grouped<T extends Item>(list: T[], m: (x: T) => number | null): { title: string; items: T[] }[] {
    const sort = $settings.carnetSort
    const day = new Date()
    day.setHours(0, 0, 0, 0)
    const today = day.getTime()
    const week = new Date(day).setDate(day.getDate() - 6)
    const by: [string, (x: T) => boolean][] =
      sort === 'level'
        ? [...[5, 4, 3, 2, 1].map((n): [string, (x: T) => boolean] => [`N${n}`, (x) => x.level === n]), ['Sans niveau JLPT', (x) => x.level === null]]
        : sort === 'mastery'
          ? [['Jamais demandés', (x) => m(x) === null], ['À travailler', (x) => m(x) !== null && isWeak(m(x))], ['En bonne voie', (x) => !isWeak(m(x)) && m(x) !== 1], ['Maîtrisés', (x) => m(x) === 1]]
          : [['Aujourd’hui', (x) => x.added >= today], ['Ces 7 derniers jours', (x) => x.added >= week && x.added < today], ['Plus ancien', (x) => x.added < week]]
    if (q) return list.length ? [{ title: '', items: list }] : []
    const ordered = sort === 'mastery' ? list.map((x) => ({ x, m: m(x) ?? 0 })).sort((a, b) => a.m - b.m).map((o) => o.x) : list
    return by.map(([title, has]) => ({ title, items: ordered.filter(has) })).filter((g) => g.items.length)
  }
  const count = (n: number) => (tab === 'kanji' ? `${n} kanji` : `${n} mot${n > 1 ? 's' : ''}`)

  // Romaji typed: also searched as kana (« gakkou » → がっこう) when every
  // letter turns into kana.
  const kana = $derived.by(() => {
    const t = query.trim()
    if (!/^[a-z' -]+$/i.test(t)) return ''
    const k = toKana(t.replace(/[ -]/g, ''))
    return /[a-z']/i.test(k) ? '' : k
  })
  const inReading = (r: string) => !!kana && norm(r).includes(kana)

  // « Dans le dictionnaire »: words with kanji found by spelling, reading
  // (kana or romaji) or English meaning; those already in the Carnet are
  // left out (they are listed above).
  let dict = $state<Card[]>([])
  let dictState = $state<'idle' | 'busy' | 'error'>('idle')
  let dictError = $state('')
  $effect(() => {
    const t = query.trim()
    const k = kana
    if (tab !== 'words' || !t) {
      dict = []
      dictState = 'idle'
      return
    }
    dictState = 'busy'
    let live = true
    const timer = setTimeout(async () => {
      try {
        const [ja, kn, en] = await Promise.all([searchJapanese(t), k ? searchJapanese(k) : [], /[a-z]/i.test(t) ? searchEnglish(t) : []])
        if (!live) return
        const seen = new Set<string>()
        dict = [...ja, ...kn, ...en].filter((c) => !seen.has(c.word + '|' + c.reading) && seen.add(c.word + '|' + c.reading)).slice(0, 40)
        dictState = 'idle'
      } catch (e) {
        if (!live) return
        dictError = e instanceof Error ? e.message : String(e)
        dictState = 'error'
      }
    }, 180)
    return () => {
      live = false
      clearTimeout(timer)
    }
  })
  const dictShown = $derived(dict.filter((c) => !$myWords.has(wordId(c.word, c.reading))))
  async function openCard(c: Card) {
    const e = await lookupEntry(c.word, c.reading).catch(() => null)
    openWordSheet({ word: c.word, reading: e?.reading ?? c.reading, senses: e?.senses ?? (c.gloss ? [c.gloss] : []) })
  }

  // Kanji tab: kanji typed that are not in the Carnet open their sheet.
  const typedKanji = $derived(tab === 'kanji' ? [...new Set([...query].filter((c) => KANJI.test(c) && !$myKanji.has(c)))].slice(0, 12) : [])
  let kinfo = $state<Record<string, KanjiInfo | null>>({})
  $effect(() => {
    for (const ch of typedKanji) if (!(ch in kinfo)) void kanjiInfo(ch).then((i) => (kinfo = { ...kinfo, [ch]: i }), () => (kinfo = { ...kinfo, [ch]: null }))
  })

  const openWord = (w: MyWord) => openWordSheet({ word: w.word, reading: w.reading, senses: w.senses, context: w.context, book: w.book, scan: w.scan })
  const openKanji = (k: MyKanji) => sheets.set([{ kind: 'kanji', ch: k.ch, from: k.from }])
  const LEVELS = [5, 4, 3, 2, 1] as const
</script>

<section class={['screen', { 'has-banner': any }]} aria-labelledby="words-title" bind:this={screenEl} onscroll={() => (top = screenEl?.scrollTop ?? 0)}>
  <div class="asanoha" aria-hidden="true"></div>
  <div class="screen-head">
    <div>
      <h2 id="words-title">Mon carnet</h2>
      <div class="sub">
        Gardés sur ce téléphone uniquement
      </div>
    </div>
    <button type="button" class="round" aria-label="Réglages" onclick={onsettings}><Icon name="gear" /></button>
  </div>

  <div class="tabs" role="tablist">
    <button type="button" role="tab" aria-selected={tab === 'words'} onclick={() => (tab = 'words')}>Mots · {words.length}</button>
    <button type="button" role="tab" aria-selected={tab === 'kanji'} onclick={() => (tab = 'kanji')}>Kanji · {kanji.length}</button>
  </div>

  <div class="srow">
  <label class="search edge">
    <Icon name="search" size={18} />
    <input type="search" bind:value={query} placeholder={tab === 'words' ? 'Mot, lecture, sens' : 'Kanji, lecture, sens'} autocomplete="off" autocapitalize="off" spellcheck="false" />
  </label>

  {#if any}
    <button type="button" class="label sort" aria-haspopup="dialog" aria-label={nFilters ? `Trier et filtrer, ${nFilters} filtre${nFilters > 1 ? 's' : ''}` : 'Trier et filtrer'} onclick={() => (sorting = true)}>
      <Icon name="sliders" />
      {#if nFilters}<span class="n" aria-hidden="true">{nFilters}</span>{/if}
    </button>
  {/if}
  </div>
  {#if nFilters}
    <div class="active">
      {#if filters.weak}{@render chip('À travailler', { weak: false })}{/if}
      {#each filters.levels as l (l)}{@render chip(`N${l}`, { levels: filters.levels.filter((x) => x !== l) }, l)}{/each}
      {#if filters.book}{@render chip($books.find((b) => b.id === filters.book)?.title ?? 'Livre', { book: '' })}{/if}
    </div>
  {/if}

  {#if $storeError}<p class="small error">{$storeError}</p>{/if}

  {#if tab === 'words'}
    {#if !words.length && !q}
      <div class="card empty">
        <p><b>Aucun mot pour l’instant.</b></p>
        <p>Dans le panneau du bas du Scanner, touche un mot pour ouvrir sa fiche, puis « Ajouter au carnet ». Il garde la phrase où tu l’as trouvé. Tu peux aussi chercher un mot ci-dessus.</p>
      </div>
    {:else}
      {#if q}<div class="sec"><span class="lbl">Dans ton carnet</span><span class="line"></span></div>{/if}
      {#if !shownWords.length}
        {@render nothing(words.length, 'Aucun mot')}
      {:else}
        {#each grouped(shownWords, mw) as g (g.title)}
          {#if g.title}<h3 class="gh">{g.title} <small>{count(g.items.length)}</small></h3>{/if}
          <ul class="card list">
            {#each g.items as w (w.id)}
              <li>
                <button type="button" onclick={() => openWord(w)}>
                  <span class="main">
                    <span class="head"><span class="w" lang="ja">{w.word}</span><span class="r" lang="ja">{w.reading}</span></span>
                    <span class="s" lang="en">{w.senses[0] ?? ''}</span>
                  </span>
                  {@render side(w.level, mw(w))}
                </button>
              </li>
            {/each}
          </ul>
        {/each}
      {/if}
    {/if}
    {#if q}
      <div class="sec"><span class="lbl">Dans le dictionnaire</span><span class="line"></span></div>
      {#if kana && kana !== q}<p class="hint">Lecture cherchée : <span lang="ja">{kana}</span></p>{/if}
      {#if dictState === 'busy' && !dictShown.length}
        <p class="none">Recherche…</p>
      {:else if dictState === 'error'}
        <p class="small error">{dictError}</p>
      {:else if !dictShown.length}
        <p class="none">Aucun autre mot trouvé.</p>
      {:else}
        <ul class="card list dict">
          {#each dictShown as c (c.word + '|' + c.reading)}
            <li>
              <button type="button" onclick={() => openCard(c)}>
                <span class="main">
                  <span class="head"><span class="w" lang="ja">{c.word}</span><span class="r" lang="ja">{c.reading}</span></span>
                  <span class="s" lang="en">{c.gloss}</span>
                </span>
                <Icon name="chevron" size={18} />
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  {:else}
    {#if !kanji.length && !q}
      <div class="card empty">
        <p><b>Aucun kanji pour l’instant.</b></p>
        <p>Sur la fiche d’un mot, chaque kanji a un bouton « Ajouter ». Tu peux aussi taper un kanji ci-dessus.</p>
      </div>
    {:else}
      {#if q}<div class="sec"><span class="lbl">Dans ton carnet</span><span class="line"></span></div>{/if}
      {#if !shownKanji.length}
        {@render nothing(kanji.length, 'Aucun kanji')}
      {:else}
        {#each grouped(shownKanji, mk) as g (g.title)}
          {#if g.title}<h3 class="gh">{g.title} <small>{count(g.items.length)}</small></h3>{/if}
          <ul class="card list">
            {#each g.items as k (k.ch)}
              <li>
                <button type="button" onclick={() => openKanji(k)}>
                  <KanjiTile ch={k.ch} size={56} look="paper" />
                  <span class="main">
                    <span class="r" lang="ja">{[...k.on.slice(0, 2), ...k.kun.slice(0, 2).map((r) => r.replace(/[.-]/g, ''))].join('、')}</span>
                    <span class="s" lang="en">{k.meanings.slice(0, 3).join(', ')}</span>
                    {#each wordsOfKanji(k.ch, $myWords.values()) as w (w.id)}
                      <span class="as-word">mot : <span lang="ja">{w.reading}</span></span>
                    {/each}
                  </span>
                  {@render side(k.level, mk(k))}
                </button>
              </li>
            {/each}
          </ul>
        {/each}
      {/if}
    {/if}
    {#if typedKanji.length}
      <div class="sec"><span class="lbl">Dans le dictionnaire</span><span class="line"></span></div>
      <ul class="card list dict">
        {#each typedKanji as ch (ch)}
          <li>
            <button type="button" onclick={() => sheets.set([{ kind: 'kanji', ch }])}>
              <KanjiTile {ch} size={56} look="paper" />
              <span class="main">
                {#if kinfo[ch]}
                  <span class="r" lang="ja">{[...(kinfo[ch]!.on ?? []).slice(0, 2), ...(kinfo[ch]!.kun ?? []).slice(0, 2).map((r) => r.replace(/[.-]/g, ''))].join('、')}</span>
                  <span class="s" lang="en">{(kinfo[ch]!.m ?? []).slice(0, 3).join(', ')}</span>
                {:else if kinfo[ch] === null}
                  <span class="s">Pas dans les données kanji</span>
                {/if}
              </span>
              <Icon name="chevron" size={18} />
            </button>
          </li>
        {/each}
      </ul>
    {:else if q}
      <p class="hint">Pour un kanji qui n’est pas dans ton carnet, tape-le (ou colle-le) ici.</p>
    {/if}
  {/if}
</section>

{#if any}
  <div class="banner">
    <span><b>{weakAll ? `${weakAll} à travailler` : 'Tout est maîtrisé'}</b><br /><small>Lectures et sens, en quiz</small></span>
    <button type="button" class="label" onclick={onquiz}>Lancer un quiz</button>
  </div>
{/if}

{#if sorting}
  <CarnetSheet {filters} {weak} total={tab === 'words' ? words.length : kanji.length} shown={tab === 'words' ? shownWords.length : shownKanji.length} {count} onchange={(f) => (filters = f)} onclose={() => (sorting = false)} />
{/if}

<!-- A filter in use, taken off with a tap. -->
{#snippet chip(label: string, off: Partial<Filters>, level?: number)}
  <button type="button" class="edge" style:color={level ? `var(--l${level})` : undefined} aria-label="Retirer le filtre {label}" onclick={() => (filters = { ...filters, ...off })}><span>{label}</span><Icon name="close" size={15} /></button>
{/snippet}

{#snippet nothing(total: number, none: string)}
  <p class="none">{!total ? 'Ton carnet est vide.' : q ? `${none} du carnet ne correspond.` : `${none} avec ces filtres.`}</p>
  {#if total && nFilters}<button type="button" class="btn reset" onclick={() => (filters = NO_FILTERS)}>Enlever les filtres</button>{/if}
{/snippet}

<!-- Mastery from the quiz: a small bar and its %, « nouveau » if never asked,
     the seal at 100 %. -->
{#snippet side(level: number | null, m: number | null)}
  <span class={['side', { done: m === 1 }]}>
    {#if m === 1}<Seal />{/if}
    <Stamp {level} size={30} />
    {#if m === null}
      <span class="st">nouveau</span>
    {:else if m < 1}
      <span class="st"><span class="meter"><span style:width="{Math.round(m * 100)}%"></span></span>{Math.round(m * 100)} %</span>
    {/if}
  </span>
{/snippet}

<style>
  .has-banner { padding-bottom: calc(var(--tabbar-h) + 100px); }
  .srow { display: flex; gap: 10px; margin-bottom: 14px; }
  .srow .search { flex: 1; min-width: 0; margin: 0; }
  .srow .search input { min-width: 0; }
  .sort { flex: none; width: 50px; height: 46px; padding: 0; display: grid; place-items: center; }
  .sort .n {
    position: absolute; z-index: 1; top: -7px; right: -6px; min-width: 21px; height: 21px; padding: 0 5px; border-radius: 11px;
    background: var(--seal); color: var(--on-seal); font: 400 15px/21px var(--head); text-align: center;
  }
  .active { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; }
  .active button {
    max-width: 100%; min-height: 40px; display: inline-flex; align-items: center; gap: 7px; padding: 0 12px; color: var(--ink); --edge: currentColor;
    font: 400 18.5px/1.2 var(--head);
  }
  .active span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .active button :global(svg) { flex: none; }
  .gh { display: flex; align-items: baseline; gap: 10px; margin: 18px 2px 8px; font: 400 20px/1.2 var(--head); }
  .gh small { color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .reset { display: block; min-height: 46px; margin: 0 auto; padding: 0 20px; }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li + li { border-top: 1px solid var(--line); }
  .list button {
    width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 0; background: none;
    color: var(--ink); text-align: left;
  }
  .main { flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; }
  .head { display: flex; align-items: center; gap: 8px; }
  .w { font: 800 23px/1.2 var(--jp); }
  .r { font: 700 16px var(--jp); color: var(--shu); }
  .s { font-size: 15px; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .as-word { color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .as-word span { color: var(--shu); }
  .side { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }
  .side.done { flex-direction: row; align-items: center; gap: 8px; }
  .st { display: inline-flex; align-items: center; gap: 6px; color: var(--ink2); font: 400 15.5px/1.38 var(--ui); }
  .meter { width: 38px; height: 6px; border-radius: 3px; background: var(--deep); overflow: hidden; }
  .meter span { display: block; height: 100%; background: var(--ink); }
  .empty { padding: 18px; color: var(--ink2); font: 400 16px/1.46 var(--ui); }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); font: 400 20px/1.3 var(--head); }
  .banner {
    position: fixed; z-index: 11; left: 14px; right: 14px; bottom: calc(var(--tabbar-h) + 10px); display: flex; align-items: center; gap: 12px;
    padding: 14px 18px 14px 22px; background: var(--seal); color: var(--on-seal); isolation: isolate; -webkit-mask-box-image: var(--m-label);
  }
  /* Asanoha on the right half, away from the text. */
  .banner::before {
    content: ''; position: absolute; z-index: -1; inset: 0 0 0 38%; background: linear-gradient(90deg, transparent, currentColor 60%); opacity: 0.34;
    -webkit-mask: url('../assets/patterns/asanoha.svg') center top / 30px; mask: url('../assets/patterns/asanoha.svg') center top / 30px;
  }
  .banner::after { content: ''; position: absolute; z-index: -1; inset: 0; background: #f6efe0; -webkit-mask-box-image: var(--m-lines); }
  .banner .label { flex: none; height: 44px; padding: 0 18px; color: var(--p-shu); --lines: #c98a72; }
  .banner b { font: 400 21px/1.2 var(--head); }
  .banner span { flex: 1; }
  .banner small { opacity: 0.85; font: 400 15.5px/1.38 var(--ui); }
  .none { margin: 18px 0; text-align: center; color: var(--mute); font: 400 16px/1.38 var(--ui); }
  .sec { display: flex; align-items: center; gap: 10px; margin: 18px 0 10px; }
  .sec:first-of-type { margin-top: 4px; }
  .sec .line { flex: 1; height: 1px; background: var(--line); }
  .hint { margin: -2px 0 10px; color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .dict button :global(svg) { flex: none; color: var(--mute); }
</style>
