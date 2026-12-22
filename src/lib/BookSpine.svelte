<script lang="ts">
  // A book of the history on its edge, for the shelf of the home screen (mockup
  // « Accueil v3 », option B, chosen by the user on 2026-12-22): the colour and
  // motif of its cover, its title on the paper slip; the more pages, the
  // thicker. As tall as the shelf says (--tall). Decoration, like BookCover.
  import { MOTIFS } from './motifs'

  let { title, look = 0, pages }: { title: string; look?: number; pages: number } = $props()
  const i = $derived(look % MOTIFS.length)
  // Length of the title in signs: a Latin letter takes about half of one.
  const signs = $derived(Math.max(1, [...title].reduce((n, c) => n + (c < '\u0250' ? 0.55 : 1), 0)))
</script>

<span class="spine" style:background="var(--c{i})" style:width={`${Math.round(38 + Math.min(pages, 40) * 0.3)}px`} aria-hidden="true">
  <span class={['motif', { wide: i === 0 }]} style:--m={`url("${MOTIFS[i]}")`}></span>
  <span class="slip paper"><span lang="ja" style:--n={signs}>{title}</span></span>
</span>

<style>
  .spine {
    position: relative; isolation: isolate; display: block; height: var(--tall); border-radius: 2px; color: #f4eee1;
    box-shadow: 0 3px 7px rgba(0, 0, 0, 0.4), inset 5px 0 6px -4px rgba(255, 255, 255, 0.25), inset -6px 0 7px -4px rgba(0, 0, 0, 0.5);
  }
  .spine::before, .spine::after { content: ''; position: absolute; left: 0; right: 0; height: 1.2px; background: currentColor; opacity: 0.8; }
  .spine::before { top: 7%; }
  .spine::after { bottom: 7%; }
  .motif { position: absolute; inset: 0; background: currentColor; opacity: 0.2; -webkit-mask: var(--m); mask: var(--m); }
  .motif.wide { -webkit-mask-size: 34px; mask-size: 34px; }
  .slip {
    position: absolute; left: 50%; top: 13%; width: 22px; height: 74%; margin-left: -11px; padding: 6px 0; display: flex; justify-content: center;
    border-radius: 1px; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
  }
  /* A long title is written smaller, then cut. */
  .slip span {
    writing-mode: vertical-rl; max-height: 100%; text-align: start; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font: 700 clamp(11px, (var(--tall) * 0.74 - 13px) / var(--n), 14px) / 1.3 var(--jp);
  }
</style>
