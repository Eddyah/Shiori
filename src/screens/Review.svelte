<script lang="ts">
  // Réviser (mockup « Écrans de l'app », validated 2026-12-20): one card at a
  // time, word or kanji on the front; touching the card or « Voir la
  // réponse » turns it over (flip animation, asked 2026-12-21), then À revoir,
  // Difficile, Bien or Facile with the delay each one gives (FSRS).
  import Icon from '../lib/Icon.svelte'
  import { settings } from '../lib/settings'
  import { canSpeak, speak } from '../lib/speak'
  import { loadMyWords, myKanji, myWords, setKanjiCard, setWordCard, storeError } from '../mywords'
  import { answer, delay, GRADES, itemCard, itemKey, previewDelays, todayQueue, type Grade, type Item } from '../review'

  let { onwords }: { onwords: () => void } = $props()
  void loadMyWords()

  let now = $state(Date.now())
  const queue = $derived(todayQueue($myWords.values(), $myKanji.values(), $settings.newPerDay, now))
  const total = $derived($myWords.size + $myKanji.size)
  const nextDue = $derived(
    Math.min(...[...$myWords.values(), ...$myKanji.values()].map((x) => x.card?.due ?? Infinity).filter((d) => d > now)),
  )

  // Session: the queue is taken once at the start; a card answered « À
  // revoir » (due again within minutes) comes back at the end.
  let session = $state<Item[] | null>(null)
  let index = $state(0)
  let size = $state(0)
  let done = $state(0)
  let flipped = $state(false)
  let delays = $state<Record<Grade, string> | null>(null)
  let busy = $state(false)
  const current = $derived(session?.[index])

  function start() {
    now = Date.now()
    session = queue.map((it) => ({ ...it }))
    size = session.length
    index = 0
    done = 0
    flipped = false
  }
  function stop() {
    session = null
    now = Date.now()
  }
  $effect(() => {
    const it = current
    delays = null
    if (it) void previewDelays(itemCard(it)).then((d) => { if (current && itemKey(current) === itemKey(it)) delays = d })
  })

  async function grade(g: Grade) {
    if (!session || !current || busy) return
    busy = true
    try {
      const card = await answer(itemCard(current), g)
      if (current.kind === 'word') await setWordCard(current.w.id, card)
      else await setKanjiCard(current.k.ch, card)
      const again: Item | null =
        card.due - Date.now() < 20 * 60_000
          ? current.kind === 'word' ? { kind: 'word', w: { ...current.w, card } } : { kind: 'kanji', k: { ...current.k, card } }
          : null
      if (again) session = [...session, again]
      else done++
      flipped = false
      index++
      if (index >= session.length) stop()
    } finally {
      busy = false
    }
  }

  const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`
  const dateFr = (t: number) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
  // The word inside its sentence, in vermilion.
  function parts(context: string, word: string): [string, string, string] {
    const i = context.indexOf(word)
    return i < 0 ? [context, '', ''] : [context.slice(0, i), word, context.slice(i + word.length)]
  }
  const say = (it: Item) => speak(it.kind === 'word' ? it.w.reading || it.w.word : [...it.k.on, ...it.k.kun.map((r) => r.replace(/[.-]/g, ''))].join('、'))
</script>

{#if !session}
  <section class="screen" aria-labelledby="review-title">
    <div class="screen-head">
      <div>
        <h2 id="review-title">Réviser</h2>
        <div class="sub">Cartes recto verso, méthode FSRS</div>
      </div>
    </div>
    {#if $storeError}<p class="small error">{$storeError}</p>{/if}
    {#if !total}
      <div class="card empty">
        <p><b>Rien à réviser pour l’instant.</b></p>
        <p>Ajoute des mots ou des kanji depuis leur fiche : chacun devient une carte. On lit le mot, on retourne la carte, puis À revoir, Difficile, Bien ou Facile. Les délais s’adaptent à ta mémoire.</p>
      </div>
    {:else if !queue.length}
      <div class="card empty">
        <p><b>Tout est révisé pour aujourd’hui.</b></p>
        <p>{nextDue < Infinity ? `Prochaine carte dans ${delay(nextDue - now)}.` : 'Ajoute de nouveaux mots pour continuer.'}</p>
      </div>
      {#if done}<p class="small center">{done} carte{done > 1 ? 's' : ''} révisée{done > 1 ? 's' : ''} cette fois.</p>{/if}
    {:else}
      <div class="card start">
        <p class="count"><b>{queue.length}</b> carte{queue.length > 1 ? 's' : ''} aujourd’hui</p>
        <p class="small">
          {plural(queue.filter((q) => q.kind === 'word').length, 'mot')} · {queue.filter((q) => q.kind === 'kanji').length} kanji · dont {plural(queue.filter((q) => !itemCard(q)).length, 'nouvelle')} · environ {Math.max(1, Math.round((queue.length * 10) / 60))} min
        </p>
        <button type="button" class="btn seal" onclick={start}>Commencer</button>
      </div>
      {#if done}<p class="small center">{done} carte{done > 1 ? 's' : ''} révisée{done > 1 ? 's' : ''} cette fois.</p>{/if}
    {/if}
    <button type="button" class="link" onclick={onwords}>Voir Mes mots</button>
  </section>
{:else if current}
  <section class="session" aria-label="Révision">
    <div class="top">
      <button type="button" class="round" aria-label="Arrêter la révision" onclick={stop}><Icon name="close" /></button>
      <div class="bar"><div style:width="{Math.round((done / Math.max(1, size)) * 100)}%"></div></div>
      <span class="n">{Math.min(done + 1, size)} / {size}</span>
    </div>

    {#key itemKey(current) + ':' + index}
      <div class={['flip', { flipped }]}>
        <div class="inner">
          <button type="button" class="face front" aria-label="Retourner la carte" onclick={() => (flipped = true)} tabindex={flipped ? -1 : 0}>
            <span class="hanko" aria-hidden="true">栞</span>
            <span class="kind">{current.kind === 'word' ? 'Lecture et sens' : 'Sens et lectures'}</span>
            <span class="big" lang="ja">{current.kind === 'word' ? current.w.word : current.k.ch}</span>
            <span class="hint">{current.kind === 'word' ? 'Lis le mot dans ta tête, puis retourne la carte.' : 'Rappelle-toi son sens et ses lectures, puis retourne la carte.'}</span>
          </button>
          <div class="face back" aria-hidden={!flipped}>
            <span class="hanko" aria-hidden="true">栞</span>
            <span class="kind">{current.kind === 'word' ? 'Lecture et sens' : 'Sens et lectures'}</span>
            {#if current.kind === 'word'}
              <span class="reading" lang="ja">{current.w.reading}</span>
              <span class="mid" lang="ja">{current.w.word}</span>
              <span class="sense" lang="en">{current.w.senses.slice(0, 2).join('; ')}</span>
            {:else}
              <span class="mid" lang="ja">{current.k.ch}</span>
              <span class="sense" lang="en">{current.k.meanings.slice(0, 4).join(', ')}</span>
              {#if current.k.on.length}<span class="rd"><b>音</b> <span lang="ja">{current.k.on.join('、')}</span></span>{/if}
              {#if current.k.kun.length}<span class="rd"><b>訓</b> <span lang="ja">{current.k.kun.join('、')}</span></span>{/if}
            {/if}
            {#if canSpeak()}
              <button type="button" class="round" aria-label="Écouter" onclick={() => say(current)} tabindex={flipped ? 0 : -1}><Icon name="speaker" /></button>
            {/if}
            {#if current.kind === 'word' && current.w.context}
              <span class="line"></span>
              {#each [parts(current.w.context, current.w.word)] as [a, w, b] (a + w + b)}
                <span class="ctx" lang="ja">{a}<em>{w}</em>{b}</span>
              {/each}
            {:else if current.kind === 'kanji' && current.k.from}
              <span class="line"></span>
              <span class="ctx" lang="ja">vu dans {current.k.from}</span>
            {/if}
            <span class="date">Ajouté le {dateFr(current.kind === 'word' ? current.w.added : current.k.added)}</span>
          </div>
        </div>
      </div>
    {/key}

    {#if flipped}
      <div class="grades">
        {#each GRADES as { g, label } (g)}
          <button type="button" class={['grade', `g${g}`]} disabled={busy} onclick={() => grade(g)}>
            <span class="gl">{label}</span><span class="gd">{delays?.[g] ?? '…'}</span>
          </button>
        {/each}
      </div>
      <p class="foot">Les délais s’adaptent à ta mémoire (méthode FSRS)</p>
    {:else}
      <button type="button" class="btn strong show" onclick={() => (flipped = true)}>Voir la réponse</button>
      <p class="foot">ou touche la carte</p>
    {/if}
  </section>
{/if}

<style>
  .empty { padding: 18px; color: var(--ink2); font-size: 15px; }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); }
  .start { padding: 18px; display: flex; flex-direction: column; gap: 6px; }
  .start p { margin: 0; }
  .count { font-size: 18px; }
  .count b { font: 800 30px var(--title); }
  .start .btn { margin-top: 12px; }
  .center { text-align: center; }
  .link { display: block; margin: 18px auto 0; border: 0; background: none; color: var(--shu); font-weight: 700; font-size: 14px; }

  .session {
    position: fixed; inset: 0; z-index: 10; display: flex; flex-direction: column; gap: 16px; background: var(--bg); color: var(--ink);
    padding: max(20px, env(safe-area-inset-top)) 20px calc(var(--tabbar-h) + 16px);
  }
  .top { display: flex; align-items: center; gap: 12px; }
  .bar { flex: 1; height: 6px; border-radius: 3px; background: var(--card); overflow: hidden; }
  .bar div { height: 100%; background: var(--seal); transition: width 0.3s ease; }
  .n { font-size: 13px; font-weight: 700; color: var(--ink2); }

  .flip { position: relative; flex: 1 1 auto; perspective: 1400px; }
  .inner { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform 0.5s cubic-bezier(0.3, 0.7, 0.2, 1); }
  .flipped .inner { transform: rotateY(180deg); }
  .face {
    position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
    padding: 56px 22px 24px; border: 0; border-radius: 24px; background: var(--card); box-shadow: inset 0 0 0 1px var(--line);
    color: var(--ink); text-align: center; backface-visibility: hidden; -webkit-backface-visibility: hidden; overflow-y: auto;
  }
  .back { transform: rotateY(180deg); justify-content: flex-start; padding-top: 64px; }
  .hanko {
    position: absolute; top: 18px; right: 18px; width: 30px; height: 30px; border-radius: 4px; background: var(--seal);
    color: var(--on-seal); transform: rotate(-4deg); display: flex; align-items: center; justify-content: center; font: 800 18px var(--jp);
  }
  .kind { position: absolute; top: 22px; left: 20px; font-size: 12px; font-weight: 700; color: var(--mute); }
  .big { font: 800 76px/1.05 var(--jp); word-break: break-all; }
  .hint { font-size: 14px; color: var(--mute); }
  .reading { font: 700 18px var(--jp); color: var(--shu); letter-spacing: 0.12em; }
  .mid { font: 800 64px/1.05 var(--jp); margin-top: -4px; word-break: break-all; }
  .sense { font-size: 19px; line-height: 1.35; }
  .rd { font-size: 16px; color: var(--ink2); }
  .rd b { color: var(--shu); font-family: var(--jp); }
  .back .round { flex: none; background: var(--deep); }
  .line { align-self: stretch; flex: none; height: 1px; background: var(--line); margin: 4px 0; }
  .ctx { font: 700 18px/1.5 var(--jp); }
  .ctx em { font-style: normal; color: var(--shu); }
  .date { font-size: 12px; color: var(--mute); }

  .show { height: 56px; font-size: 16px; }
  .grades { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .grade {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; height: 62px; border: 0;
    border-radius: 14px; background: var(--card); color: var(--ink);
  }
  .grade.g1 { background: var(--seal); color: var(--on-seal); }
  .grade.g3 { background: var(--strong); color: var(--on-strong); }
  .gl { font-size: 14px; font-weight: 700; }
  .gd { font-size: 12px; opacity: 0.8; }
  .foot { margin: -6px 0 0; text-align: center; font-size: 12px; color: var(--mute); }
  @media (prefers-reduced-motion: reduce) { .inner { transition: none; } }
</style>
