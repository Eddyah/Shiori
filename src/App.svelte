<script lang="ts">
  import Scanner from './scan/Scanner.svelte'
  import type { ScanMode } from './scan/bridge'
  import TabBar from './lib/TabBar.svelte'
  import type { Tab } from './lib/nav'
  import { settings } from './lib/settings'
  import Words from './screens/Words.svelte'
  import Review from './screens/Review.svelte'
  import History from './screens/History.svelte'
  import Settings from './screens/Settings.svelte'
  import Sheets from './lib/sheets/Sheets.svelte'

  let tab = $state<Tab>('scan')
  let settingsOpen = $state(false)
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
</script>

<Scanner active={tab === 'scan' && !settingsOpen} onmode={(m) => (scanMode = m)} />

{#if tab === 'words'}
  <Words onsettings={openSettings} onreview={() => (tab = 'review')} />
{:else if tab === 'review'}
  <Review onwords={() => (tab = 'words')} />
{:else if tab === 'history'}
  <History onsettings={openSettings} />
{/if}

{#if settingsOpen}
  <Settings onclose={() => (settingsOpen = false)} />
{/if}

{#if !immersive && !settingsOpen}
  <TabBar bind:tab />
{/if}

<Sheets />
