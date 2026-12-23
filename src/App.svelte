<script lang="ts">
  import Scanner from './scan/Scanner.svelte'
  import { scanner, type PageFind, type PageMark, type ScanMode } from './scan/bridge'
  import { scans, type ScanEntry } from './history'
  import { putBackAll, removed } from './removed'
  import { closeSheets, sheets, type SheetEntry } from './lib/sheets'
  import Undo from './lib/Undo.svelte'
  import Copied from './lib/Copied.svelte'
  import TabBar from './lib/TabBar.svelte'
  import type { Tab } from './lib/nav'
  import { settings } from './lib/settings'
  import Words from './screens/Words.svelte'
  import Quiz from './screens/Quiz.svelte'
  import History, { openAt } from './screens/History.svelte'
  import Settings from './screens/Settings.svelte'
  import Onboarding from './screens/Onboarding.svelte'
  import Launch from './lib/Launch.svelte'
  import Sheets from './lib/sheets/Sheets.svelte'
  import BookFlight from './lib/BookFlight.svelte'
  import { books } from './books'
  import { moving, PAGE_IN, PAGE_OUT, tabIn, tabOut, viewIn, viewOut } from './lib/motion'

  let tab = $state<Tab>('scan')
  // Another tab in the middle of a quiz: the quiz asks first (Quiz.svelte).
  let quiz = $state<Quiz>()
  function goTo(t: Tab) {
    if (t === tab) return
    const go = () => (tab = t)
    if (tab === 'quiz' && quiz) quiz.leave(go)
    else go()
  }
  let settingsOpen = $state(false)
  const onScan = $derived(tab === 'scan')
  let scanMode = $state<ScanMode>('intro')
  // Frozen image or photo: full screen, without the tab bar.
  const immersive = $derived(tab === 'scan' && !settingsOpen && (scanMode === 'frozen' || scanMode === 'photo' || scanMode === 'picking'))

  // Theme: « Suivre l'iPhone », light or dark.
  const media = matchMedia('(prefers-color-scheme: dark)')
  let systemDark = $state(media.matches)
  media.addEventListener('change', () => (systemDark = media.matches))
  $effect(() => {
    const t = $settings.theme
    const dark = t === 'dark' || (t === 'auto' && systemDark)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1c1c1c' : '#f4eee1')
  })

  // The strip iOS may leave below the page (see main.ts) shows the page's
  // own background: black under the camera, the tab bar's colour elsewhere
  // (home screen included).
  const atHome = $derived(scanMode === 'intro' || scanMode === 'off')
  $effect(() => {
    document.documentElement.style.background = settingsOpen ? 'var(--bg)' : tab === 'scan' && !atHome ? '#000' : 'var(--deep)'
  })

  // Words and kanji just taken out of the Carnet (src/removed.ts).
  const gone = $derived([...$removed.words.map((w) => w.word), ...$removed.kanji.map((k) => k.ch)])

  const openSettings = () => (settingsOpen = true)

  // First launch: the three-screen presentation, once (see Onboarding.svelte).
  const ONBOARDED = 'shiori1.onboarded'
  let onboarding = $state(!seen())
  function seen() {
    try { return localStorage.getItem(ONBOARDED) === '1' } catch { return true }
  }
  function endOnboarding() {
    onboarding = false
    try { localStorage.setItem(ONBOARDED, '1') } catch { /* storage unavailable */ }
  }
  // Launch screen, at a cold launch only: a reload for a new version keeps
  // the session and goes straight to the app (see Launch.svelte).
  const LAUNCHED = 'shiori1.launched'
  let launching = $state(firstOfSession())
  function firstOfSession() {
    try {
      if (sessionStorage.getItem(LAUNCHED)) return false
      sessionStorage.setItem(LAUNCHED, '1')
      return true
    } catch { return false }
  }
  // A scan reopened from Historique, or from the sheet of a word of the Carnet
  // (« Voir la page »), opens on the Scanner; its ✕ goes back there, to the same
  // place of the list (`resumed`), with the same sheets.
  let from = $state<{ tab: Tab; stack: SheetEntry[] }>({ tab: 'history', stack: [] })
  let resumed = $state<Tab | null>(null)
  $effect(() => {
    if (tab !== resumed) resumed = null
  })
  // A page opens or goes back: slower than from tab to tab (lib/motion.ts).
  let paging = $state(0)
  let pagingTimer: ReturnType<typeof setTimeout> | undefined
  function page(duration: number) {
    clearTimeout(pagingTimer)
    paging = duration
    pagingTimer = setTimeout(() => (paging = 0), duration + 100)
  }
  const back = { duration: PAGE_OUT, y: 0 }
  // From tab to tab, the screens slide the way the tabs are laid out; a page
  // opened or left fades (lib/motion.ts).
  const ORDER: Tab[] = ['scan', 'words', 'quiz', 'history']
  let was: Tab = 'scan' // the tab before this one
  $effect.pre(() => {
    const t = tab
    return () => (was = t)
  })
  const comes = (node: Element, { own }: { own: Tab }) =>
    flying ? { duration: 0 } : paging ? viewIn(node, back) : tabIn(node, { from: Math.sign(ORDER.indexOf(own) - ORDER.indexOf(was)) })
  const goes = (node: Element, { own }: { own: Tab }) =>
    paging ? viewOut(node, { fade: onScan, duration: paging, soft: true }) : tabOut(node, { to: Math.sign(ORDER.indexOf(own) - ORDER.indexOf(tab)), off: onScan })
  void scanner.then((api) =>
    api.onLeave(() => {
      page(PAGE_OUT)
      resumed = tab = from.tab
      // Opened from the home screen: the Scanner tab has not been left.
      if (tab === 'scan') api.resume()
      // The page may have been filed into another book meanwhile.
      const bookOf = <T extends { scan?: string; book?: string }>(x: T): T => {
        const e = $scans.find((e) => e.id === x.scan)
        return e ? { ...x, book: e.book } : x
      }
      if (from.stack.length) sheets.set(from.stack.map((s) => (s.kind === 'word' ? { ...s, w: bookOf(s.w) } : s.kind === 'kanji' ? bookOf(s) : s)))
    }),
  )
  // From the home screen: a book's page in Historique, or all of them. A book
  // touched there (`el`) opens first (lib/BookFlight.svelte).
  let flying = $state.raw<{ id: string; el: HTMLElement; title: string; look?: number; pages: number; page?: ScanEntry } | null>(null)
  function openBooks(id: string | null, el?: HTMLElement) {
    const b = id && el && moving() ? $books.find((b) => b.id === id) : undefined
    if (b && el) {
      const own = $scans.filter((e) => e.book === id)
      flying = { id: b.id, el, title: b.title, look: b.look, pages: own.length, page: own[0] }
      return
    }
    openAt(id)
    resumed = tab = 'history'
  }
  function openScan(e: ScanEntry, look?: PageMark | PageFind) {
    from = { tab, stack: $sheets }
    closeSheets()
    // The list stays until the page is ready under it.
    void scanner.then(async (api) => {
      if (!(await api.openScan(e, look))) return
      page(PAGE_IN)
      tab = 'scan'
    })
  }
</script>

<Scanner
  active={tab === 'scan' && !settingsOpen}
  onmode={(m) => (scanMode = m)}
  from={from.tab === 'words' ? 'Carnet' : from.tab === 'scan' ? 'Accueil' : 'Historique'}
  onpage={(e) => openScan(e)}
  onbook={openBooks}
  onquiz={() => (tab = 'quiz')}
/>

<!-- Each tab's screen slides in beside the previous one (see lib/motion.ts). -->
{#if tab === 'words'}
  <div class={["view", "pushed", { under: settingsOpen }]} in:comes={{ own: 'words' }} out:goes={{ own: 'words' }}>
    <Words onsettings={openSettings} onquiz={() => (tab = 'quiz')} resume={resumed === 'words'} />
  </div>
{:else if tab === 'quiz'}
  <div class={["view", "pushed", { under: settingsOpen }]} in:comes={{ own: 'quiz' }} out:goes={{ own: 'quiz' }}>
    <Quiz bind:this={quiz} onwords={() => (tab = 'words')} />
  </div>
{:else if tab === 'history'}
  <div class={["view", "pushed", { under: settingsOpen }]} in:comes={{ own: 'history' }} out:goes={{ own: 'history' }}>
    <History onsettings={openSettings} onopen={(e, find) => openScan(e, find ? { find } : undefined)} resume={resumed === 'history'} still={!!flying} />
  </div>
{/if}

{#if settingsOpen}
  <Settings onclose={() => (settingsOpen = false)} onintro={() => (onboarding = true)} covered={onboarding} />
{/if}

<!-- Réglages slides over it, and off it. -->
{#if !immersive}
  <TabBar {tab} covered={settingsOpen} ongo={goTo} slow={paging || undefined} />
{/if}

{#if flying}
  <BookFlight {...flying} onarrive={() => flying && openBooks(flying.id)} onend={() => (flying = null)} />
{/if}

<Sheets onpage={onScan ? undefined : openScan} />

{#if gone.length}
  <Undo onundo={putBackAll}>
    {#if gone.length > 1}{gone.length} retirés du carnet{:else}<span lang="ja">{gone[0]}</span> retiré du carnet{/if}
  </Undo>
{/if}

<Copied />

{#if onboarding}
  <Onboarding slides={settingsOpen} onclose={endOnboarding} />
{/if}

{#if launching}
  <Launch home={() => tab === 'scan' && !onboarding && !settingsOpen} onend={() => (launching = false)} />
{/if}

<style>
  /* The screens inside are fixed to the viewport: the view covers it too, so
     that its transform during a transition moves them without resizing them. */
  .view { position: fixed; inset: 0; z-index: 10; }
</style>
