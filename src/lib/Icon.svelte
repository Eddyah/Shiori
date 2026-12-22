<script lang="ts">
  // Line icons of the mockups (24 × 24, drawn with the text colour).
  const PATHS: Record<string, string> = {
    scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3',
    bookmark: 'M6 3h12v18l-6-4-6 4z',
    cards: 'M8 3h10a2 2 0 0 1 2 2v12M6 6h9a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    close: 'M6 6l12 12M18 6 6 18',
    back: 'm15 5-7 7 7 7',
    chevron: 'm9 5 7 7-7 7',
    photo: 'M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    rotate: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
    power: 'M12 3.5v8M7.2 6.8a7.5 7.5 0 1 0 9.6 0',
    pause: 'M8.5 5v14M15.5 5v14',
    speaker: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
    play: 'M7 5l12 7-12 7z',
    check: 'm5 12 5 5 9-10',
    sliders: 'M4 7h9.4M18.6 7H20M4 17h1.4M10.6 17H20M16 4.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM8 14.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
    book: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7h6',
    plus: 'M12 5v14M5 12h14',
    flower: 'M12.00 2.80A2.7 3.5 0 1 0 12.00 9.80A2.7 3.5 0 1 0 12.00 2.80M20.75 9.16A2.7 3.5 72 1 0 14.09 11.32A2.7 3.5 72 1 0 20.75 9.16M17.41 19.44A2.7 3.5 144 1 0 13.29 13.78A2.7 3.5 144 1 0 17.41 19.44M6.59 19.44A2.7 3.5 216 1 0 10.71 13.78A2.7 3.5 216 1 0 6.59 19.44M3.25 9.16A2.7 3.5 288 1 0 9.91 11.32A2.7 3.5 288 1 0 3.25 9.16M12 10.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z',
    openbook: 'M12 6.5C10 5 7 4.5 3 4.5v14c4 0 7 .5 9 2 2-1.5 5-2 9-2v-14c-4 0-7 .5-9 2zM12 6.5v14',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    pencil: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
    copy: 'M9.5 8.5h9a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1zM15.5 5.5V4a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v10.5a1 1 0 0 0 1 1',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
    upload: 'M12 16V4M7 9l5-5 5 5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4',
    download: 'M12 4v12M7 11l5 5 5-5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4',
  }
  // Filled versions of the tab bar's icons that are not one closed shape: what
  // is filled, then what is drawn over it (« cut » in the bar's colour).
  const SOLID: Record<string, { fill: string; line: string; cut?: boolean }> = {
    cards: { fill: 'M6 6h9a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z', line: 'M8 3h10a2 2 0 0 1 2 2v12' },
    clock: { fill: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', line: 'M12 7v5l3 2', cut: true },
  }
  let { name, size = 22, filled = false }: { name: string; size?: number; filled?: boolean } = $props()
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill={filled && !SOLID[name] ? 'currentColor' : 'none'} stroke="currentColor" stroke-width={name === 'more' ? 3.4 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if filled && SOLID[name]}
    <path d={SOLID[name].fill} fill="currentColor" />
    <path d={SOLID[name].line} style:stroke={SOLID[name].cut ? 'var(--deep)' : undefined} />
  {:else}
    <path d={PATHS[name]} />
  {/if}
</svg>
