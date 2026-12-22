<script lang="ts">
  // The icon of the current tab is filled, except Scanner's, only corners
  // (asked by the user on 2026-12-22).
  import Icon from './Icon.svelte'
  import { bar } from './motion'
  import type { Tab } from './nav'
  let { tab = $bindable() }: { tab: Tab } = $props()
  const TABS: { id: Tab; label: string; icon: string }[] = [
    { id: 'scan', label: 'Scanner', icon: 'scan' },
    { id: 'words', label: 'Carnet', icon: 'bookmark' },
    { id: 'quiz', label: 'Quiz', icon: 'cards' },
    { id: 'history', label: 'Historique', icon: 'clock' },
  ]
</script>

<nav class="tabbar" aria-label="Onglets" transition:bar|global>
  {#each TABS as t (t.id)}
    <button type="button" class="tab" aria-current={tab === t.id ? 'page' : undefined} onclick={() => (tab = t.id)}>
      <Icon name={t.icon} filled={t.id !== 'scan' && tab === t.id} />
      {t.label}
      <span class="dot" aria-hidden="true"></span>
    </button>
  {/each}
</nav>

<style>
  .tabbar {
    position: fixed; z-index: 20; left: 0; right: 0; bottom: 0; display: flex; justify-content: space-around;
    padding: 6px 8px max(8px, var(--safe-bottom)); background: var(--deep); border-top: 1px solid var(--line);
  }
  .tab {
    display: flex; flex-direction: column; align-items: center; gap: 3px; min-width: 64px; min-height: 48px; padding: 4px 0 0;
    background: none; border: 0; color: var(--mute); font: 700 11px/1.2 var(--ui);
  }
  .tab[aria-current='page'] { color: var(--ink); }
  .dot { width: 5px; height: 5px; border-radius: 3px; }
  .tab[aria-current='page'] .dot { background: var(--seal); }
</style>
