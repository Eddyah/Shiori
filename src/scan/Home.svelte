<script lang="ts">
  // Home screen (mockup « Accueil v2 », option B, chosen by the user on
  // 2026-12-22: the screen with the logo and two explanations was « moche
  // d'avoir ça en permanence »). The last page scanned, the latest books and
  // what is left to work on, each only if there is something to show; « Photo »
  // and « Ouvrir la caméra » on one line, same height and shape, on the edges of
  // the cards above. scanner.ts shows and hides it (syncHome), and fills in the
  // messages above the buttons.
  import { onDestroy, onMount } from 'svelte'
  import BookCover from '../lib/BookCover.svelte'
  import BookSpine from '../lib/BookSpine.svelte'
  import Icon from '../lib/Icon.svelte'
  import Ribbon from '../lib/Ribbon.svelte'
  import { blankPaper } from '../lib/blankPaper'
  import { plural } from '../lib/backupText'
  import { dayLabel } from '../lib/days'
  import { bookPages, books, loadBooks } from '../books'
  import { firstLine, jpeg, loadScans, scans, type ScanEntry } from '../history'
  import { hasKanji } from '../kana'
  import { loadMyWords, myKanji, myWords } from '../mywords'
  import { toWorkOn } from '../quiz'
  import type { ModelLoad } from './bridge'

  // onbook: a book's page (from the cover or edge touched), or all the books (null).
  let { shown, loading, onpage, onbook, onquiz }: {
    shown: boolean
    loading: ModelLoad | null
    onpage: (e: ScanEntry) => void
    onbook: (id: string | null, el?: HTMLElement) => void
    onquiz: () => void
  } = $props()
  const logo = `${import.meta.env.BASE_URL}logo.svg`

  let ready = $state(false)
  void Promise.allSettled([loadScans(), loadMyWords(), loadBooks()]).then(() => (ready = true))

  // The history as it was when the home screen last showed: nothing is worked
  // out here while pages are being read.
  let list = $state.raw<ScanEntry[]>([])
  let now = $state(new Date())
  $effect(() => {
    if (!shown) return
    list = $scans
    now = new Date()
  })
  onMount(() => {
    const back = () => document.visibilityState === 'visible' && (now = new Date())
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  })

  // The last page scanned.
  const last = $derived<ScanEntry | undefined>(list[0])
  const book = $derived(last?.book ? $books.find((b) => b.id === last.book) : undefined)
  const pages = $derived(book ? bookPages(last, list, $books) : [])
  const what = $derived(
    !last ? '' : book ? `Page ${pages.indexOf(last) + 1} sur ${pages.length}` : last.kind === 'manga' ? plural(last.count, 'bulle') : plural(last.count, 'mot'),
  )
  const when = $derived.by(() => {
    void now // « Hier » the next day, the app left open
    if (!last) return ''
    const day = dayLabel(last.at)
    return `${/^\d/.test(day) ? 'Le ' : ''}${day} à ${new Date(last.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
  })

  // Its image: the thumbnail at once, then a sharper one (the thumbnail is too
  // small for this size on a phone).
  let pic = $state('')
  let made: { of: Blob; url: string }[] = []
  const urlOf = (of: Blob, blob = of) => {
    const url = URL.createObjectURL(blob)
    made.push({ of, url })
    return url
  }
  const drop = (keep?: Blob) => {
    for (const m of made) if (m.of !== keep) URL.revokeObjectURL(m.url)
    made = made.filter((m) => m.of === keep)
  }
  $effect(() => {
    const e = last
    if (!e || made.some((m) => m.of === e.image)) return
    let gone = false
    pic = urlOf(e.thumb)
    void (async () => {
      const full = await createImageBitmap(e.image)
      const sharp = await jpeg(full, full.width, full.height, 640, 0.85)
      full.close()
      if (gone) return
      pic = urlOf(e.image, sharp.blob)
      drop(e.image)
    })().catch(() => {})
    return () => (gone = true)
  })
  onDestroy(() => drop())

  // The books, latest first: by their last page, or when they were created. Up
  // to 3, their covers. Beyond, a shelf that slides sideways (mockup « Accueil
  // v3 », option B, chosen by the user on 2026-12-22): the latest one shows its
  // cover, the others stand on their edge.
  const shelf = $derived(
    $books
      .map((b) => {
        const own = list.filter((e) => e.book === b.id)
        return { b, n: own.length, at: own[0]?.at ?? b.created }
      })
      .sort((a, b) => b.at - a.at),
  )
  // It stays where she left it, until another book comes first.
  let rail = $state<HTMLElement>()
  const front = $derived(shelf[0]?.b.id)
  $effect(() => {
    void front
    if (rail) rail.scrollLeft = 0
  })

  // « à travailler », as counted in the Carnet, with a few of its kanji.
  const work = $derived(toWorkOn($myWords, $myKanji))
  const left = $derived(work.words.length + work.kanji.length)
  const tiles = $derived([...new Set([...work.kanji.map((k) => k.ch), ...work.words.flatMap((w) => [...w.word].find((c) => hasKanji(c)) ?? [])])].slice(0, 3))

  const mb = (n: number) => Math.round(n / 1e6)
</script>

<section id="intro" aria-label="Accueil">
  <div class="page">
    <div class="asanoha" aria-hidden="true"></div>
    <div class="hd">
      <img class="logo" src={logo} alt="" width="46" height="46" />
      <h1>Yomishiori <span lang="ja">栞</span></h1>
    </div>

    {#if ready}
      {#if last}
        <button type="button" class="card last" onclick={() => onpage(last)}>
          <span class="pic paper">
            {#if pic}<img src={pic} alt="" {@attach blankPaper} />{/if}
            {#if book}<span class="rib"><Ribbon title={book.title} look={book.look} /></span>{/if}
          </span>
          <span class="txt">
            <b lang="ja">{book?.title ?? firstLine(last.text)}</b>
            <span class="meta">{what}<br />{when}</span>
            <span class="go">Reprendre <Icon name="chevron" size={17} /></span>
          </span>
        </button>
      {:else}
        <div class="first">
          <span class="blank paper"><Icon name="scan" size={54} /></span>
          <h2>Ta première page</h2>
          <p>Une fois lue, elle t’attendra ici, avec ses furigana et ses mots.</p>
        </div>
      {/if}

      {#if shelf.length}
        <div class="lbl">
          <h2>Tes livres</h2>
          <button type="button" class="all" onclick={() => onbook(null)}>Tout voir</button>
        </div>
        {#if shelf.length <= 3}
          <div class="shelf">
            {#each shelf as s (s.b.id)}
              <button type="button" aria-label={`${s.b.title}, ${plural(s.n, 'page')}`} onclick={(ev) => onbook(s.b.id, ev.currentTarget.firstElementChild as HTMLElement)}>
                <BookCover title={s.b.title} look={s.b.look} />
                <small>{plural(s.n, 'page')}</small>
              </button>
            {/each}
          </div>
        {:else}
          <div class="case">
            <div class="rail" bind:this={rail}>
              <div class="shelf board">
                {#each shelf as s, k (s.b.id)}
                  <button type="button" aria-label={`${s.b.title}, ${plural(s.n, 'page')}`} onclick={(ev) => onbook(s.b.id, ev.currentTarget.firstElementChild as HTMLElement)}>
                    {#if k}
                      <BookSpine title={s.b.title} look={s.b.look} pages={s.n} />
                      <small>{s.n} p.</small>
                    {:else}
                      <BookCover title={s.b.title} look={s.b.look} />
                      <small>{plural(s.n, 'page')}</small>
                    {/if}
                  </button>
                {/each}
              </div>
            </div>
          </div>
        {/if}
      {/if}

      {#if left}
        <div class="card work">
          {#if tiles.length}
            <span class="fan n{tiles.length}" lang="ja" aria-hidden="true">{#each tiles as c}<span class="paper">{c}</span>{/each}</span>
          {/if}
          <h2>{left} à travailler</h2>
          <button type="button" class="label" onclick={onquiz}>Quiz</button>
        </div>
      {/if}
    {/if}
  </div>

  <div class="foot">
    <p id="intro-error" class="error card" hidden></p>
    <div id="crash" class="card" hidden>
      <p id="crash-text" class="error"></p>
      <button id="crash-copy" type="button" class="btn ghost">Copier le rapport</button>
    </div>
    {#if loading}
      <!-- First launch: the camera can be opened meanwhile. -->
      <div class="load">
        Préparation de la lecture : {mb(loading.got)} Mo sur {mb(loading.total)}
        <span class="track"><i style:width={`${(100 * loading.got) / loading.total}%`}></i></span>
      </div>
    {/if}
    <div class="row">
      <label class="btn"><Icon name="photo" /> Photo<input id="photo-intro" type="file" accept="image/*" hidden /></label>
      <button id="start" type="button" class="btn seal">Ouvrir la caméra</button>
    </div>
  </div>
</section>

<style>
  #intro {
    position: absolute; inset: 0 0 var(--tabbar-h); z-index: 4; display: flex; flex-direction: column; background: var(--bg); color: var(--ink);
    transition: opacity 0.22s ease, display 0.22s allow-discrete;
  }
  :global(#intro[hidden]) { opacity: 0; pointer-events: none; }
  /* Over a page that opens: as long as PAGE_IN (lib/motion.ts). */
  :global(#intro[data-leaving]) { pointer-events: none; transition-duration: 0.42s; transition-timing-function: ease-in-out; }
  @starting-style { #intro { opacity: 0; } }
  .page {
    position: relative; isolation: isolate; flex: 1 1 auto; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none;
    padding: calc(max(14px, env(safe-area-inset-top)) + 8px) 18px 26px;
  }
  .hd { display: flex; align-items: center; gap: 12px; margin: 0 2px 16px; min-height: 46px; }
  .logo { display: block; flex: none; width: 46px; height: 46px; border-radius: 15%; box-shadow: 0 3px 8px rgba(0, 0, 0, 0.35); }
  h1 { margin: 0; font: 400 33px/1.05 var(--head); white-space: nowrap; }
  h1 span { font-family: var(--title); font-size: 0.875em; }
  h2 { margin: 0; font-weight: 400; }

  .last { width: 100%; display: flex; align-items: center; gap: 20px; padding: 16px 16px 16px 20px; border: 0; color: var(--ink); text-align: left; }
  .pic { position: relative; flex: none; width: 112px; height: 148px; padding: 5px; border-radius: 3px; transform: rotate(-2deg); box-shadow: 0 3px 8px rgba(0, 0, 0, 0.4); }
  .pic img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 1px; }
  .rib { position: absolute; right: 8px; top: -6px; width: 34px; height: 84px; transform: scale(0.62); transform-origin: 100% 0; }
  .txt { flex: 1; }
  .txt b {
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
    font: 700 23px/1.25 var(--jp); overflow-wrap: anywhere;
  }
  .meta { display: block; margin: 4px 0 14px; color: var(--mute); font: 400 15.5px/1.4 var(--ui); }
  .go { display: flex; align-items: center; gap: 5px; color: var(--shu); font: 400 19px/1.2 var(--head); }

  .first { display: flex; flex-direction: column; align-items: center; padding: 34px 0 10px; text-align: center; }
  .blank { position: relative; display: grid; place-items: center; width: 172px; height: 228px; border-radius: 3px; transform: rotate(-2deg); box-shadow: 0 6px 18px rgba(0, 0, 0, 0.4); color: var(--p-gilt); }
  .blank::before { content: ''; position: absolute; inset: 14px; border: 1.5px dashed #b3a27e; border-radius: 2px; }
  .first h2 { margin: 34px 0 6px; font: 400 28px/1.15 var(--head); }
  .first p { margin: 0; max-width: 290px; color: var(--ink2); font: 400 17px/1.45 var(--ui); text-wrap: balance; }

  .lbl { display: flex; align-items: center; justify-content: space-between; margin: 20px 2px 10px; }
  .lbl h2 { font: inherit; }
  .all { position: relative; padding: 0; border: 0; background: none; color: var(--shu); font: 400 18px/1.2 var(--head); }
  .all::after { content: ''; position: absolute; inset: -12px -8px; }
  .shelf { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
  .shelf button { padding: 0; border: 0; background: none; color: var(--ink); text-align: left; }
  .shelf small { display: block; margin: 9px 1px 0; color: var(--mute); font: 400 15px/1.3 var(--ui); white-space: nowrap; }

  /* The shelf runs to both edges of the screen; a cover is a little smaller
     than when there are 3, and the books stand on the board. */
  .case { container-type: inline-size; margin: -6px -18px 0; }
  .rail { overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; scrollbar-width: none; }
  .rail::-webkit-scrollbar { display: none; }
  .board { --wide: min((100cqw - 102px) / 3, 130px); --tall: calc(var(--wide) * 4 / 3); position: relative; box-sizing: border-box; display: flex; width: max-content; min-width: 100%; gap: 4px; padding: 6px 18px 0; }
  .board::before {
    content: ''; position: absolute; left: 0; right: 0; top: calc(var(--tall) + 7px); height: 6px;
    background: linear-gradient(#5a5044, #3b342c); box-shadow: 0 3px 6px rgba(0, 0, 0, 0.4);
  }
  :global(:root[data-theme='light']) .board::before { background: linear-gradient(#bfa67d, #a0865d); }
  .board button { position: relative; flex: none; text-align: center; }
  .board button:first-child { width: var(--wide); margin-right: 10px; text-align: left; }
  .board small { margin-top: 15px; }
  .board button:not(:first-child) small { margin-left: -4px; margin-right: -4px; }

  .work { display: flex; align-items: center; gap: 14px; margin-top: 20px; padding: 12px 14px; }
  .work h2 { flex: 1; font: 400 20px/1.2 var(--head); }
  .work .label { flex: none; min-height: 44px; padding: 0 15px; font-size: 18px; }
  .fan { position: relative; flex: none; width: 98px; height: 54px; }
  .fan span { position: absolute; left: 2px; top: 3px; width: 36px; height: 46px; display: grid; place-items: center; border-radius: 3px; font: 700 22px/1 var(--jp); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4); }
  .fan span:first-child { transform: rotate(-9deg); }
  .fan span:nth-child(2) { left: 31px; top: 1px; }
  .fan span:nth-child(3) { left: 60px; transform: rotate(9deg); }
  .fan.n2 { width: 69px; }
  .fan.n1 { width: 40px; }

  /* The list fades under the buttons. */
  .foot { position: relative; z-index: 1; flex: none; display: flex; flex-direction: column; gap: 12px; padding: 0 18px 12px; background: var(--bg); }
  .foot::before { content: ''; position: absolute; left: 0; right: 0; bottom: 100%; height: 26px; background: linear-gradient(transparent, var(--bg)); pointer-events: none; }
  .row { display: flex; gap: 12px; }
  .row .btn { height: 58px; min-height: 58px; margin: 0; font-size: 21px; }
  .row label { flex: none; gap: 9px; padding: 0 20px; }
  .row button { flex: 1; padding: 0 10px; }
  .foot :global(.error) { margin: 0; font: 400 15.5px/1.4 var(--ui); }
  #intro-error, #crash { padding: 12px 14px; max-height: 34vh; overflow-y: auto; }
  #crash { display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .load { padding: 0 26px 2px; text-align: center; color: var(--ink2); font: 400 15.5px/1.35 var(--ui); font-variant-numeric: tabular-nums; }
  .track { display: block; height: 4px; margin-top: 8px; border-radius: 2px; background: #8886; overflow: hidden; }
  .track i { display: block; height: 100%; border-radius: 2px; background: var(--shu); }
  @media (max-width: 400px) {
    .work { gap: 10px; padding: 12px; }
    .work h2 { font-size: 18.5px; }
    .row .btn { font-size: 20px; }
    .row label { padding: 0 16px; }
  }
</style>
