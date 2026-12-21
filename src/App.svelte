<script lang="ts">
  import Scanner from './scan/Scanner.svelte'
  import { scanner, type ScanMode } from './scan/bridge'
  import type { ScanEntry } from './history'
  import TabBar from './lib/TabBar.svelte'
  import type { Tab } from './lib/nav'
  import { settings } from './lib/settings'
  import Words from './screens/Words.svelte'
  import Quiz from './screens/Quiz.svelte'
  import History from './screens/History.svelte'
  import Settings from './screens/Settings.svelte'
  import Onboarding from './screens/Onboarding.svelte'
  import Launch from './lib/Launch.svelte'
  import Sheets from './lib/sheets/Sheets.svelte'
  import { viewIn, viewOut } from './lib/motion'

  let tab = $state<Tab>('scan')
  let settingsOpen = $state(false)
  // A screen left for the scanner fades out over the camera (lib/motion.ts).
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
  // own background: black under the camera, the tab bar's colour elsewhere.
  $effect(() => {
    document.documentElement.style.background = settingsOpen ? 'var(--bg)' : tab === 'scan' ? '#000' : 'var(--deep)'
  })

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
  // A scan of the history opens on the Scanner; its ✕ comes back here.
  void scanner.then((api) => api.onLeave(() => (tab = 'history')))
  function openScan(e: ScanEntry) {
    void scanner.then((api) => {
      api.openScan(e)
      tab = 'scan'
    })
  }
</script>

<Scanner active={tab === 'scan' && !settingsOpen} onmode={(m) => (scanMode = m)} />

<!-- Each tab's screen fades in over the previous one (see lib/motion.ts). -->
{#if tab === 'words'}
  <div class="view" in:viewIn out:viewOut={{ fade: onScan }}>
    <Words onsettings={openSettings} onquiz={() => (tab = 'quiz')} />
  </div>
{:else if tab === 'quiz'}
  <div class="view" in:viewIn out:viewOut={{ fade: onScan }}>
    <Quiz onwords={() => (tab = 'words')} />
  </div>
{:else if tab === 'history'}
  <div class="view" in:viewIn out:viewOut={{ fade: onScan }}>
    <History onsettings={openSettings} onopen={openScan} />
  </div>
{/if}

{#if settingsOpen}
  <Settings onclose={() => (settingsOpen = false)} onintro={() => (onboarding = true)} />
{/if}

{#if !immersive && !settingsOpen}
  <TabBar bind:tab />
{/if}

<Sheets />

{#if onboarding}
  <Onboarding onclose={endOnboarding} />
{/if}

{#if launching}
  <Launch home={() => tab === 'scan' && !onboarding && !settingsOpen} onend={() => (launching = false)} />
{/if}

<style>
  /* The screens inside are fixed to the viewport: the view covers it too, so
     that its transform during a transition moves them without resizing them. */
  .view { position: fixed; inset: 0; z-index: 10; }
</style>
