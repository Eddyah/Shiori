<script lang="ts">
  // First-launch presentation (v1 milestone 5): three screens, « Scanner »,
  // « Toucher », « Garder », over everything. Shown once (key
  // `shiori1.onboarded`), again from Réglages. The camera is not opened
  // while it is shown: the iOS permission request comes after, with a tap on
  // « Ouvrir la caméra ».
  import { fade, ms, push } from '../lib/motion'
  import { swipeOff } from '../lib/swipeBack'
  import Icon from '../lib/Icon.svelte'
  import Seal from '../lib/sheets/Seal.svelte'
  import Stamp from '../lib/sheets/Stamp.svelte'

  // slides: opened from Réglages, it slides over it as its other pages do, and
  // off it when its first screen is swiped to the right.
  let { onclose, slides = false }: { onclose: () => void; slides?: boolean } = $props()
  const come = (node: Element) => (slides ? push(node) : fade(node, { duration: 250 }))

  const STEPS = [
    {
      title: 'Scanner',
      text: 'Vise un texte japonais et ne bouge plus : au bout d’une demi-seconde, Yomishiori lit la page et ajoute les furigana. Tu peux aussi prendre ou choisir une photo.',
    },
    {
      title: 'Toucher',
      text: 'Touche un mot ou une bulle : sa lecture et son sens s’affichent en bas. Touche une ligne pour la fiche du mot, puis un kanji pour son ordre des traits.',
    },
    {
      title: 'Garder',
      text: 'Ajoute des mots et des kanji au carnet, puis entraîne-toi avec le quiz : Yomishiori suit ta maîtrise de chacun. Tout reste sur ce téléphone.',
    },
  ]

  // Mock pages, column by column (right to left), each piece with its
  // reading if it gets furigana. Laid out character by character rather
  // than with vertical <ruby>, which browsers draw differently.
  type Piece = { t: string; r?: string; touched?: boolean }
  const PAGE: Piece[][] = [
    [{ t: '駅前', r: 'えきまえ' }, { t: 'の' }, { t: '本屋', r: 'ほんや' }, { t: 'で' }],
    [{ t: '小説', r: 'しょうせつ' }, { t: 'を' }, { t: '買', r: 'か' }, { t: 'った。' }],
    [{ t: '面白', r: 'おもしろ' }, { t: 'そうだ。' }],
  ]
  const TOUCH: Piece[][] = [
    [{ t: '駅前', r: 'えきまえ', touched: true }, { t: 'の' }, { t: '本屋', r: 'ほんや' }, { t: 'で' }],
    [{ t: '小説', r: 'しょうせつ' }, { t: 'を' }, { t: '買', r: 'か' }, { t: 'った。' }],
  ]

  // The panel and the Carnet, drawn as they are in the app (redrawn on 2026-12-24,
  // they had kept the first version's look).
  const LINES = [
    { w: '駅前', r: 'えきまえ', en: 'in front of the station' },
    { w: '本屋', r: 'ほんや', en: 'bookshop' },
    { w: '小説', r: 'しょうせつ', en: 'novel' },
  ]
  const MINE = [
    { w: '駅前', r: 'えきまえ', level: null, pc: 80 },
    { w: '小説', r: 'しょうせつ', level: 4, pc: 40 },
    { w: '本', r: 'ほん', level: 5, pc: 100 },
  ]

  let step = $state(0)
  const last = $derived(step === STEPS.length - 1)
  let track: HTMLDivElement
  let drag = $state(0) // finger offset while swiping, in px
  let dragging = $state(false)

  function go(i: number) {
    step = Math.max(0, Math.min(STEPS.length - 1, i))
  }
  function next() {
    if (last) onclose()
    else go(step + 1)
  }

  // Horizontal swipe between the screens; a vertical move is left alone.
  let start: { x: number; y: number; id: number } | null = null
  let horizontal: boolean | null = null
  function down(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    start = { x: e.clientX, y: e.clientY, id: e.pointerId }
    horizontal = null
  }
  function move(e: PointerEvent) {
    if (!start || e.pointerId !== start.id) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (horizontal === null && Math.hypot(dx, dy) > 8) {
      horizontal = Math.abs(dx) > Math.abs(dy)
      if (horizontal) track.setPointerCapture(e.pointerId)
    }
    if (!horizontal) return
    dragging = true
    // Resist past the first and the last screen.
    if (slides && step === 0 && dx > 0) return void (drag = 0) // the whole page goes back
    const edge = (step === 0 && dx > 0) || (last && dx < 0)
    drag = edge ? dx / 3 : dx
  }
  function up(e: PointerEvent) {
    if (!start || e.pointerId !== start.id) return
    const w = track.clientWidth
    if (dragging && Math.abs(drag) > Math.min(80, w / 5)) go(step + (drag < 0 ? 1 : -1))
    start = null
    dragging = false
    drag = 0
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') go(step + 1)
    else if (e.key === 'ArrowLeft') go(step - 1)
    else if (e.key === 'Escape') onclose()
  }
</script>

<svelte:window onkeydown={key} />

{#snippet columns(page: Piece[][])}
  <div class="cols">
    {#each page as col, c (c)}
      <div class="col">
        {#each col as piece, k (k)}
          <span class={["piece", { touched: piece.touched }]}>
            {#each [...piece.t] as ch, j (j)}<span class={["ch", { small: '。、'.includes(ch) }]}>{ch}</span>{/each}
            {#if piece.r}<span class="rt">{#each [...piece.r] as kana, j (j)}<span>{kana}</span>{/each}</span>{/if}
          </span>
        {/each}
      </div>
    {/each}
  </div>
{/snippet}

<div class="onboarding swipe-off" role="dialog" aria-modal="true" aria-label="Présentation de Yomishiori" transition:come|global {@attach swipeOff({ below: '.settings', onback: () => onclose(), enabled: () => slides && step === 0 })}>
  <div class="top">
    <span class="count" aria-hidden="true">{step + 1} / {STEPS.length}</span>
    {#if !last}
      <button type="button" class="link" onclick={onclose}>Passer</button>
    {/if}
  </div>

  <div
    class="track"
    role="group"
    aria-roledescription="carrousel"
    aria-label="Écran {step + 1} sur {STEPS.length}"
    bind:this={track}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    style:transform="translateX(calc({-step * 100}% + {drag}px))"
    style:transition={dragging ? 'none' : `transform ${ms(320)}ms cubic-bezier(0.2, 0.8, 0.2, 1)`}
  >
    {#each STEPS as s, i (s.title)}
      <section class="slide" aria-hidden={i !== step} inert={i !== step}>
        <div class="art" aria-hidden="true">
          {#if i === 0}
            <!-- A page in the viewfinder, furigana beside the kanji. -->
            <div class="page" lang="ja">{@render columns(PAGE)}</div>
            <span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>
            <span class="still">Image figée</span>
          {:else if i === 1}
            <!-- A touched word and its line in the bottom panel. -->
            <div class="page small" lang="ja">{@render columns(TOUCH)}</div>
            <div class="panel">
              <div class="grip"></div>
              {#each LINES as l, k (l.w)}
                <div class={['line', { on: !k }]}><span lang="ja">{l.w}</span> ({l.r}) : {l.en}<Icon name="chevron" size={14} /></div>
              {/each}
            </div>
          {:else}
            <!-- The carnet with mastery, as its list looks. -->
            <div class="card carnet">
              {#each MINE as m (m.w)}
                <div class="row">
                  <span class="main"><span class="w" lang="ja">{m.w}</span><span class="r" lang="ja">{m.r}</span></span>
                  <span class={['side', { done: m.pc === 100 }]}>
                    {#if m.pc === 100}<Seal />{/if}
                    <Stamp level={m.level} size={30} />
                    {#if m.pc < 100}<span class="pc"><span class="bar"><i style:width="{m.pc}%"></i></span>{m.pc} %</span>{/if}
                  </span>
                </div>
              {/each}
            </div>
          {/if}
        </div>
        <h2>{s.title}</h2>
        <p class="text">{s.text}</p>
      </section>
    {/each}
  </div>

  <div class="bottom">
    <div class="dots" role="tablist" aria-label="Écrans de la présentation">
      {#each STEPS as s, i (s.title)}
        <button type="button" role="tab" aria-selected={i === step} aria-label={s.title} onclick={() => go(i)}><span></span></button>
      {/each}
    </div>
    <button type="button" class="btn seal next" onclick={next}>{last ? 'Commencer' : 'Suivant'}</button>
  </div>
</div>

<style>
  .onboarding {
    position: fixed; inset: 0; z-index: 60; display: flex; flex-direction: column; overflow: hidden;
    background: var(--bg); color: var(--ink);
    padding: max(12px, env(safe-area-inset-top)) 0 max(20px, var(--safe-bottom));
  }
  .top { display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 0 20px; }
  .count { color: var(--mute); font-variant-numeric: tabular-nums; font: var(--f-help); }
  .track { flex: 1; display: flex; min-height: 0; touch-action: pan-y; }
  .slide {
    flex: 0 0 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding: 8px 28px; text-align: center; min-height: 0; overflow-y: auto; touch-action: pan-y;
  }
  h2 { margin: 26px 0 10px; font: 400 37px/1.05 var(--head); }
  .text { margin: 0; max-width: 360px; color: var(--ink); font: 400 17.5px/1.46 var(--ui); text-wrap: balance; }

  /* Illustrations: small mock-ups in the app's colours. The page stays cream
     in both themes, like a scanned page. */
  .art { position: relative; width: min(300px, 78vw); height: min(300px, 36vh); flex: 0 0 auto; }
  .page {
    position: absolute; inset: 14px; border-radius: 6px; background: #f4eee1; color: #1e1b18;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25); font-family: var(--jp);
  }
  .page.small { inset: 0 34px auto; height: 58%; }
  .cols { position: absolute; inset: 18px 22px; display: flex; flex-direction: row-reverse; gap: 0.9em; font-size: clamp(18px, 5.6vw, 23px); }
  .small .cols { inset: 12px 22px; font-size: clamp(15px, 4.4vw, 19px); }
  .col { display: flex; flex-direction: column; }
  .piece { position: relative; display: flex; flex-direction: column; }
  .ch { display: block; width: 1em; height: 1.08em; line-height: 1.08em; text-align: center; }
  .ch.small { height: 0.8em; transform: translate(0.55em, -0.6em); } /* 。 at the top right, as in vertical text */
  .rt {
    position: absolute; top: 0; bottom: 0; left: calc(100% + 1px); display: flex; flex-direction: column; justify-content: center;
    font-size: 0.4em; line-height: 1.12; color: #b83a2a; font-weight: 600;
  }
  .rt span { display: block; }
  .touched { background: rgba(184, 58, 42, 0.16); box-shadow: 0 0 0 2px rgba(184, 58, 42, 0.55); border-radius: 3px; }
  .corner { position: absolute; width: 26px; height: 26px; border: 3px solid var(--seal); }
  .tl { top: 0; left: 0; border-right: 0; border-bottom: 0; border-top-left-radius: 8px; }
  .tr { top: 0; right: 0; border-left: 0; border-bottom: 0; border-top-right-radius: 8px; }
  .bl { bottom: 0; left: 0; border-right: 0; border-top: 0; border-bottom-left-radius: 8px; }
  .br { bottom: 0; right: 0; border-left: 0; border-top: 0; border-bottom-right-radius: 8px; }
  .still {
    position: absolute; left: 50%; bottom: 24px; transform: translateX(-50%); padding: 4px 10px; border-radius: 999px;
    background: rgba(28, 28, 28, 0.82); color: #ede6d6; font: 400 13.5px/1.38 var(--ui); white-space: nowrap;
  }
  .panel {
    position: absolute; left: 0; right: 0; bottom: 0; padding: 7px 12px 8px; border-radius: 22px;
    background: var(--bg); box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.4), 0 0 0 1px var(--line); text-align: left;
  }
  .grip { width: 34px; height: 4px; margin: 0 auto 6px; border-radius: 2px; background: var(--line); }
  .line { position: relative; padding: 5px 18px 5px 4px; border-radius: 8px; color: var(--ink2); font: 400 13px/1.38 var(--ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .line span { color: var(--ink); font: 700 14px var(--jp); }
  .line.on { padding-left: 10px; background: rgba(229, 113, 95, 0.16); box-shadow: inset 3px 0 0 #e5715f; }
  .line :global(svg) { position: absolute; right: 3px; top: 50%; transform: translateY(-50%); color: var(--mute); }
  .carnet { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); text-align: left; }
  .row { display: flex; align-items: center; gap: 12px; min-height: 66px; padding: 8px 14px; }
  .row + .row { border-top: 1px solid var(--line); }
  .main { flex: 1; display: flex; align-items: center; gap: 8px; }
  .w { font: 800 23px/1.2 var(--jp); }
  .r { color: var(--shu); font: 700 14px var(--jp); }
  .side { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  .side.done { flex-direction: row; align-items: center; gap: 8px; }
  .pc { display: inline-flex; align-items: center; gap: 6px; color: var(--ink2); font: 400 13.5px/1.38 var(--ui); }
  .bar { width: 38px; height: 6px; border-radius: 3px; background: var(--deep); overflow: hidden; }
  .bar i { display: block; height: 100%; background: var(--ink); }

  .bottom { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 8px 24px 0; }
  .dots { display: flex; gap: 2px; }
  .dots button { width: 28px; height: 28px; padding: 0; border: 0; background: none; display: grid; place-items: center; }
  .dots span { width: 8px; height: 8px; border-radius: 50%; background: var(--line); transition: background 0.2s, transform 0.2s; }
  .dots button[aria-selected='true'] span { background: var(--seal); transform: scale(1.25); }
  .next { width: 100%; max-width: 380px; }
</style>
