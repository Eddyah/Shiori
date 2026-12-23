<script lang="ts">
  // Quiz (replaces the FSRS reviews, plan validated by the user on
  // 2026-12-21): choose how many words and kanji, and how readings are
  // answered (among 4 choices, typed, or a mix); meanings are always among 4
  // choices. After each answer the card turns over (flip kept from the
  // reviews) and shows the whole word or kanji. Each answer updates the
  // item's mastery right away (src/quiz.ts).
  import BottomSheet from '../lib/BottomSheet.svelte'
  import Icon from '../lib/Icon.svelte'
  import Bookmark from '../lib/sheets/Bookmark.svelte'
  import Seal from '../lib/sheets/Seal.svelte'
  import ScoreRing from '../lib/ScoreRing.svelte'
  import { settings } from '../lib/settings'
  import { moving } from '../lib/motion'
  import { quizSession } from '../lib/nav'
  import { canSpeak, speak } from '../lib/speak'
  import { loadMyWords, myKanji, myWords, setKanjiQuiz, setWordQuiz, soloKanji, storeError, wordsOfKanji, type MyKanji } from '../mywords'
  import { checkTyped, chooseItems, isWeak, itemKey, kunLabel, makeQuestion, mastery, record, withWords, wordType, type AnswerMode, type Item, type Question, type QType } from '../quiz'
  import { toKana } from '../romaji'

  let { onwords }: { onwords: () => void } = $props()
  void loadMyWords()

  // A one-kanji word whose kanji is in the Carnet is asked as that kanji
  // (src/mywords.ts soloKanji), with the word's earlier answers.
  const merged = (k: MyKanji) => withWords(k, wordsOfKanji(k.ch, $myWords.values()))
  const words = $derived<Item[]>([...$myWords.values()].filter((w) => !soloKanji(w, $myKanji)).map((w) => ({ kind: 'word', w })))
  const kanji = $derived<Item[]>([...$myKanji.values()].map((k) => ({ kind: 'kanji', k: merged(k) })))
  const total = $derived(words.length + kanji.length)
  const SIZES = [0, 5, 10, 20, -1]
  const count = (n: number, have: number) => (n < 0 ? have : Math.min(n, have))
  const nWords = $derived(count($settings.quizWords, words.length))
  const nKanji = $derived(count($settings.quizKanji, kanji.length))
  const weak = $derived([...words, ...kanji].filter((it) => isWeak(mastery(it))).length)
  const MODES: { id: AnswerMode; label: string }[] = [
    { id: 'choice', label: 'QCM' },
    { id: 'typed', label: 'À taper' },
    { id: 'mix', label: 'Mélange' },
  ]
  // Sizes above what the Carnet has are greyed out. One chosen earlier (10,
  // with 3 words now) stays in the settings, for when there are enough words
  // again, and « Tous » shows as chosen meanwhile (asked by the user on
  // 2026-12-22: a greyed 10 looked like a broken button).
  const tooMany = (n: number, have: number) => n !== 0 && (!have || SIZES.some((s) => s > 0 && s < n && s >= have))
  const shownSize = (n: number, have: number) => (!tooMany(n, have) ? n : have ? -1 : 0)
  const setSize = (key: 'quizWords' | 'quizKanji', n: number) => settings.update((s) => ({ ...s, [key]: n }))

  // Session.
  type Done = { q: Question; ok: boolean; before: number | null; after: number | null }
  let phase = $state<'home' | 'loading' | 'quiz' | 'end'>('home')
  let questions = $state<Question[]>([])
  let index = $state(0)
  let results = $state<Done[]>([])
  let picked = $state<string | null>(null)
  let typed = $state('')
  let composing = false
  let flipped = $state(false)
  let error = $state('')
  const q = $derived<Question | undefined>(questions[index])
  const last = $derived<Done | undefined>(results[index])
  const answered = $derived(results.filter(Boolean))

  // Current state of an item (its results change during the quiz).
  function fresh(it: Item): Item {
    if (it.kind === 'word') {
      const w = $myWords.get(it.w.id)
      return w ? { kind: 'word', w } : it
    }
    const k = $myKanji.get(it.k.ch)
    return k ? { kind: 'kanji', k: merged(k) } : it
  }

  async function start(items: Item[], force?: Map<string, QType>) {
    phase = 'loading'
    error = ''
    try {
      const all = [...words, ...kanji]
      const qs = await Promise.all(items.map((it) => makeQuestion(it, all, $settings.quizMode, force?.get(itemKey(it)))))
      questions = qs.sort(() => Math.random() - 0.5)
      index = 0
      results = []
      reset()
      phase = 'quiz'
    } catch (e) {
      error = `Le quiz n’a pas pu démarrer : ${e instanceof Error ? e.message : String(e)}`
      phase = 'home'
    }
  }
  const startNew = () => start([...chooseItems(words, nWords), ...chooseItems(kanji, nKanji)])
  // « Refaire mes erreurs »: the same kind of question again.
  const redo = () => {
    const wrong = results.filter((r) => !r.ok)
    void start(
      wrong.map((r) => fresh(r.q.item)),
      new Map(wrong.map((r) => [itemKey(r.q.item), r.q.type])),
    )
  }

  // Turns the card over after an answer. Dropped at the next question: a quick
  // « Suivant » would otherwise show that one's answer.
  let flipTimer: ReturnType<typeof setTimeout> | undefined
  function reset() {
    clearTimeout(flipTimer)
    picked = null
    typed = ''
    flipped = false
  }

  async function answer(ok: boolean) {
    if (!q || last) return
    const it = fresh(q.item)
    const before = mastery(it)
    const quiz = record(it.kind === 'word' ? it.w.quiz : it.k.quiz, q.type, ok)
    if (it.kind === 'word') await setWordQuiz(it.w.id, quiz)
    else {
      await setKanjiQuiz(it.k.ch, quiz)
      // Its one-kanji word keeps the same score (hidden furigana, panel list).
      for (const w of wordsOfKanji(it.k.ch, $myWords.values())) {
        const wt = wordType(it.k, w, q.type)
        if (wt) await setWordQuiz(w.id, record(w.quiz, wt, ok))
      }
    }
    results[index] = { q, ok, before, after: mastery(fresh(q.item)) }
    // Let the colour of the choice show, then turn the card over.
    flipTimer = setTimeout(() => (flipped = true), ok ? 250 : 450)
  }
  function choose(c: string) {
    if (last || !q) return
    picked = c
    void answer(c === q.answer)
  }
  function submitTyped(e?: Event) {
    e?.preventDefault()
    if (last || !q) return
    typed = toKana(typed, false)
    if (!typed.trim()) return
    void answer(checkTyped(q, typed))
  }
  const giveUp = () => {
    if (!last) void answer(false)
  }
  // Romaji turns into kana as it is typed; the Japanese keyboard's own
  // composition is left alone.
  function oninput(e: Event) {
    if (composing) return
    const el = e.currentTarget as HTMLInputElement
    typed = toKana(el.value, true)
  }
  function next() {
    reset()
    if (index + 1 >= questions.length) phase = 'end'
    else index++
  }
  const stop = () => {
    phase = answered.length ? 'end' : 'home'
  }

  // Leaving with questions left, by ✕ or another tab: asked first (the user,
  // 2026-12-23). Once every question is answered there is nothing to lose.
  const running = $derived(phase === 'quiz' && answered.length < questions.length)
  $effect(() => {
    quizSession.running = running
    return () => (quizSession.running = false)
  })
  let leaving = $state.raw<(() => void) | null>(null)
  export function leave(go: () => void) {
    if (!running) return go()
    // The keyboard would cover the sheet (on the iPhone, a tap on a button
    // leaves the field focused).
    session?.querySelector<HTMLInputElement>('.typed input')?.blur()
    leaving = go
  }
  function stay() {
    leaving = null
    session?.querySelector<HTMLInputElement>('.typed input:not([readonly])')?.focus()
  }
  function quit() {
    const go = leaving
    leaving = null
    go?.()
  }

  // The keyboard covers the bottom of the screen: the session follows the
  // visible part of the page (iPhone).
  let vv = $state<{ top: number; h: number } | null>(null)
  $effect(() => {
    const v = window.visualViewport
    if (!v || phase !== 'quiz') return
    const upd = () => (vv = v.height < window.innerHeight - 80 ? { top: v.offsetTop, h: v.height } : null)
    v.addEventListener('resize', upd)
    v.addEventListener('scroll', upd)
    return () => {
      v.removeEventListener('resize', upd)
      v.removeEventListener('scroll', upd)
      vv = null
    }
  })
  // Short screen: the session scrolls. After an answer (the card turns over)
  // and at each new question, back to the card at the top.
  let session = $state<HTMLElement>()
  $effect(() => {
    void [index, last]
    if (session?.scrollTop) session.scrollTo({ top: 0, behavior: moving() ? 'smooth' : 'auto' })
  })
  // The typing field is ready at once.
  const focusOnMount = (el: HTMLInputElement) => {
    requestAnimationFrame(() => el.focus())
  }

  const levelOf = (it: Item) => (it.kind === 'word' ? it.w.level : it.k.level)
  const glyph = (it: Item) => (it.kind === 'word' ? it.w.word : it.k.ch)
  const KIND: Record<QType, string> = { reading: 'lecture', meaning: 'sens', on: 'lecture on', kun: 'lecture kun' }
  const kindLabel = (x: Question) => `${x.item.kind === 'word' ? 'Mot' : 'Kanji'} · ${KIND[x.type]}`
  function prompt(x: Question) {
    if (x.type === 'meaning') return x.item.kind === 'word' ? 'Que veut dire ce mot ?' : 'Que veut dire ce kanji ?'
    if (x.type === 'reading') return x.typed ? 'Tape sa lecture' : 'Comment se lit ce mot ?'
    const k = x.type === 'on' ? 'on' : 'kun'
    return x.typed ? `Tape une de ses lectures ${k}` : `Laquelle est une lecture ${k} ?`
  }
  const pct = (m: number | null) => (m === null ? '—' : `${Math.round(m * 100)} %`)
  const say = (it: Item) => speak(it.kind === 'word' ? it.w.reading || it.w.word : [...it.k.on, ...it.k.kun.map((r) => r.replace(/[.-]/g, ''))].join('、'))
  const score = $derived(results.filter((r) => r?.ok).length)
  const wrongCount = $derived(answered.filter((r) => !r.ok).length)
  const long = (x: Question) => x.type === 'meaning'
</script>

{#if phase === 'home' || phase === 'loading'}
  <section class="screen" aria-labelledby="quiz-title">
    <div class="asanoha" aria-hidden="true"></div>
    <div class="screen-head">
      <div>
        <h2 id="quiz-title">Quiz</h2>
        <div class="sub">Lectures et sens de tes mots et kanji</div>
      </div>
    </div>
    {#if $storeError}<p class="small error">{$storeError}</p>{/if}
    {#if error}<p class="small error">{error}</p>{/if}
    {#if !total}
      <div class="card empty">
        <p><b>Rien à demander pour l’instant.</b></p>
        <p>Ajoute des mots ou des kanji depuis leur fiche, puis reviens ici : le quiz te demande leur lecture ou leur sens, et garde ton pourcentage de maîtrise pour chacun.</p>
      </div>
      <button type="button" class="link" onclick={onwords}>Voir mon carnet</button>
    {:else}
      <h3 class="lbl">Combien de questions ?</h3>
      <div class="card group">
        {#each [['quizWords', 'Mots', words.length], ['quizKanji', 'Kanji', kanji.length]] as [key, label, have] (key)}
          <div class="row">
            <span class="rl">{label} <small>{have} enregistré{Number(have) > 1 ? 's' : ''}</small></span>
            <div class="seg" role="radiogroup" aria-label={`Nombre de ${String(label).toLowerCase()}`}>
              {#each SIZES as n (n)}
                <button
                  type="button"
                  role="radio"
                  aria-checked={shownSize($settings[key as 'quizWords' | 'quizKanji'], Number(have)) === n}
                  disabled={tooMany(n, Number(have))}
                  onclick={() => setSize(key as 'quizWords' | 'quizKanji', n)}>{n < 0 ? 'Tous' : n}</button
                >
              {/each}
            </div>
          </div>
        {/each}
      </div>

      <h3 class="lbl">Lectures</h3>
      <div class="card group">
        <div class="row">
          <div class="seg wide" role="radiogroup" aria-label="Réponse aux lectures">
            {#each MODES as m (m.id)}
              <button type="button" role="radio" aria-checked={$settings.quizMode === m.id} onclick={() => settings.update((s) => ({ ...s, quizMode: m.id }))}>{m.label}</button>
            {/each}
          </div>
          <p class="hint">
            {#if $settings.quizMode === 'choice'}Tu choisis la lecture parmi 4.{:else if $settings.quizMode === 'typed'}Tu tapes la lecture, en kana ou en romaji (<span class="nb">kanji → かんじ</span>).{:else}Au hasard : parmi 4 ou à taper (kana ou romaji).{/if}
            Le sens se choisit toujours parmi 4.
          </p>
        </div>
      </div>

      <!-- The questions wait as a small deck of paper cards. -->
      <div class="deck">
      <span class="under paper" aria-hidden="true"></span><span class="under paper" aria-hidden="true"></span>
      <div class="go paper">
        <p><b>{nWords + nKanji}</b> question{nWords + nKanji > 1 ? 's' : ''} · {nWords} mot{nWords > 1 ? 's' : ''} · {nKanji} kanji</p>
        <p class="small">Les moins maîtrisés d’abord · {weak} à travailler</p>
        <button type="button" class="btn seal" disabled={!(nWords + nKanji) || phase === 'loading'} onclick={startNew}>
          {phase === 'loading' ? 'Préparation…' : 'Commencer'}
        </button>
      </div>
      </div>
    {/if}
  </section>
{:else if phase === 'quiz' && q}
  <section bind:this={session} aria-label="Quiz" style:top={vv ? `${vv.top}px` : undefined} style:height={vv ? `${vv.h}px` : undefined} style:bottom={vv ? 'auto' : undefined} class={['session', { kb: !!vv }]}>
    <div class="asanoha" aria-hidden="true"></div>
    <div class="top">
      <button type="button" class="round" aria-label="Arrêter le quiz" onclick={() => leave(stop)}><Icon name="close" /></button>
      <div class="bar"><div style:width="{Math.round((answered.length / questions.length) * 100)}%"></div></div>
      <span class="n">{index + 1} / {questions.length}</span>
    </div>

    {#key index}
      <div class={['flip', { flipped, small: q.typed }]}>
        <div class="inner">
          <div class="face front" aria-hidden={flipped}>
            {@render level(q.item)}
            <div class="body paper">
              <span class="info"><span class="kind">{kindLabel(q)}</span><span>Maîtrise {pct(mastery(fresh(q.item)))}</span></span>
              {#if q.item.kind === 'kanji'}
                <span class="big one" lang="ja">
                  <svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 1v98M1 50h98M1 1h98v98H1z" /></svg>
                  <span>{glyph(q.item)}</span>
                </span>
              {:else}
                <span class="big" lang="ja">{glyph(q.item)}</span>
              {/if}
              <span class="ask">{prompt(q)}</span>
            </div>
          </div>
          <div class="face back" aria-hidden={!flipped}>
            {@render level(q.item)}
            <div class="body paper">
            <span class={['verdict', { ok: last?.ok }]}>
              {#if last?.ok}<Icon name="check" size={18} /> Bonne réponse{:else}<Icon name="close" size={18} /> Pas cette fois{/if}
            </span>
            <span class="moved">{pct(last?.before ?? null)} → <b>{pct(last?.after ?? null)}</b></span>
            <span class="gauge" aria-hidden="true"><span style:width="{Math.round(((flipped ? last?.after : last?.before) ?? 0) * 100)}%"></span></span>
            {#if q.item.kind === 'word'}
              <span class="reading" lang="ja">{q.item.w.reading}</span>
              <span class="mid" lang="ja">{q.item.w.word}</span>
              <span class="sense" lang="en">{q.item.w.senses.slice(0, 2).join('; ')}</span>
            {:else}
              <span class="mid" lang="ja">{q.item.k.ch}</span>
              <span class="sense" lang="en">{q.item.k.meanings.slice(0, 4).join(', ')}</span>
              {#if q.item.k.on.length}<span class="rd"><b>音</b> <span lang="ja">{q.item.k.on.join('、')}</span></span>{/if}
              {#if q.item.k.kun.length}<span class="rd"><b>訓</b> <span lang="ja">{q.item.k.kun.map(kunLabel).join('、')}</span></span>{/if}
            {/if}
            {#if canSpeak()}
              <button type="button" class="round" aria-label="Écouter" onclick={() => say(q.item)} tabindex={flipped ? 0 : -1}><Icon name="speaker" /></button>
            {/if}
            {#if last?.after === 1}<span class="sealed"><Seal size={42} /></span>{/if}
            </div>
          </div>
        </div>
      </div>

      {#if !q.typed}
        <div class={['choices', { long: long(q) }]}>
          {#each q.choices as c (c)}
            <button
              type="button"
              class={['label choice', { right: !!last && c === q.answer, wrong: !!last && c === picked && c !== q.answer, dim: !!last && c !== q.answer && c !== picked }]}
              lang={long(q) ? 'en' : 'ja'}
              disabled={!!last}
              onclick={() => choose(c)}>{c}</button
            >
          {/each}
        </div>
      {:else}
        <form class="typed" onsubmit={submitTyped}>
          <input
            class={['field', { right: last?.ok, wrong: last && !last.ok }]}
            lang="ja"
            value={typed}
            {oninput}
            oncompositionstart={() => (composing = true)}
            oncompositionend={(e) => {
              composing = false
              oninput(e)
            }}
            readonly={!!last}
            placeholder={last ? '' : 'かな ou romaji'}
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="done"
            aria-label="Ta réponse"
            {@attach focusOnMount}
          />
          {#if last}
            {#if !last.ok}<p class="expected">Réponse : <span lang="ja">{q.answer}</span></p>{/if}
          {:else}
            <div class="tbtns">
              <button type="button" class="btn ghost" onclick={giveUp}>Je ne sais pas</button>
              <button type="submit" class="btn seal" disabled={!typed.trim()}>Valider</button>
            </div>
          {/if}
        </form>
      {/if}
    {/key}

    {#if last}
      <div class="foot">
        <button type="button" class="btn seal next" onclick={next}>{index + 1 >= questions.length ? 'Voir le résultat' : 'Suivant'}</button>
      </div>
    {/if}
  </section>
{:else if phase === 'end'}
  <section class="screen" aria-labelledby="end-title">
    <div class="asanoha" aria-hidden="true"></div>
    <div class="screen-head">
      <div>
        <h2 id="end-title">Résultat</h2>
        <div class="sub">Ta maîtrise est enregistrée sur ce téléphone</div>
      </div>
    </div>
    <div class="score paper">
      <ScoreRing part={answered.length ? score / answered.length : 0}><span class="big-score"><b>{score}</b> / {answered.length}</span></ScoreRing>
      <span class="small">{score === answered.length ? 'Sans faute !' : `${wrongCount} erreur${wrongCount > 1 ? 's' : ''}`}</span>
    </div>
    <ul class="card list">
      {#each answered as r, i (i)}
        <li>
          <span class={['mark', { ok: r.ok }]}><Icon name={r.ok ? 'check' : 'close'} size={16} /></span>
          <span class="g" lang="ja">{glyph(r.q.item)}</span>
          <span class="what">{KIND[r.q.type]}</span>
          <span class="m">
            {#if r.after === 1}
              <Seal flat />
            {:else}
              <span class="meter"><span style:width="{Math.round((r.after ?? 0) * 100)}%"></span></span>
              {pct(r.after)}
            {/if}
          </span>
        </li>
      {/each}
    </ul>
    <div class="ends">
      {#if wrongCount}<button type="button" class="btn seal" onclick={redo}>Refaire mes erreurs ({wrongCount})</button>{/if}
      <button type="button" class={['btn', wrongCount ? 'ghost' : 'seal']} onclick={() => (phase = 'home')}>Nouveau quiz</button>
    </div>
    <button type="button" class="link" onclick={onwords}>Voir mon carnet</button>
  </section>
{/if}

{#if leaving}
  <BottomSheet title="Quitter le quiz ?" onclose={stay}>
    <p class="leave">
      {#if answered.length}
        Il reste {questions.length - answered.length} question{questions.length - answered.length > 1 ? 's' : ''} sur {questions.length}.
        {answered.length > 1 ? `Tes ${answered.length} réponses sont déjà comptées` : 'Ta réponse est déjà comptée'} dans ta maîtrise.
      {:else}
        Tu n’as encore répondu à aucune question.
      {/if}
    </p>
    {#snippet foot()}
      <div class="leave-btns">
        <button type="button" class="btn seal" onclick={stay}>Continuer le quiz</button>
        <button type="button" class="btn ghost" onclick={quit}>Quitter</button>
      </div>
    {/snippet}
  </BottomSheet>
{/if}

<!-- JLPT level, slipped into the card like on the kanji sheet. -->
{#snippet level(it: Item)}
  {#if levelOf(it)}<div class="lvl"><Bookmark level={levelOf(it) ?? 1} /></div>{/if}
{/snippet}

<style>
  .empty { padding: 18px; color: var(--ink2); font: 400 16px/1.46 var(--ui); }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); font: 400 20px/1.3 var(--head); }
  .lbl { margin: 18px 4px 8px; }
  .group { display: flex; flex-direction: column; }
  .row { display: flex; flex-direction: column; gap: 10px; padding: 14px; }
  .row + .row { border-top: 1px solid var(--line); }
  .nb { white-space: nowrap; }
  .rl { font: 400 20px/1.3 var(--head); }
  .rl small { margin-left: 6px; color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .hint { margin: 0; color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .deck { position: relative; isolation: isolate; margin: 30px 6px 8px; }
  .under { position: absolute; z-index: -1; inset: 0; border-radius: 5px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35); }
  .under:nth-child(1) { transform: rotate(-2.6deg) translateY(-7px); filter: brightness(0.8); }
  .under:nth-child(2) { transform: rotate(1.7deg) translateY(-4px); filter: brightness(0.9); }
  .go { padding: 18px; border-radius: 5px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35); display: flex; flex-direction: column; gap: 4px; }
  .go p { margin: 0; font: 400 16.5px/1.38 var(--ui); }
  .go p.small { font-size: 17px; }
  .go b { font: 800 34px/1.1 var(--title); }
  .go .small { color: var(--p-ink2); }
  .go .btn { margin-top: 12px; }
  .link { display: block; margin: 18px auto 0; border: 0; background: none; color: var(--shu); font: 400 19px/1.3 var(--head); }

  .session {
    position: fixed; inset: 0; z-index: 10; display: flex; flex-direction: column; gap: 14px; background: var(--bg); color: var(--ink);
    padding: max(20px, env(safe-area-inset-top)) 20px calc(var(--tabbar-h) + 14px);
    overflow: hidden auto; overscroll-behavior: contain;
  }
  .session.kb { padding-top: 12px; padding-bottom: 12px; gap: 10px; z-index: 30; }
  .top { display: flex; align-items: center; gap: 12px; }
  .bar { flex: 1; height: 6px; border-radius: 3px; background: var(--card); overflow: hidden; }
  .bar div { height: 100%; background: var(--seal); transition: width 0.3s ease; }
  .n { color: var(--ink2); font: 400 16px/1.38 var(--ui); }

  .flip { position: relative; flex: 1 1 auto; min-height: 200px; margin-top: 10px; container-type: size; perspective: 1400px; }
  .kb .flip { min-height: 120px; }
  .inner { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform 0.6s cubic-bezier(0.3, 0.7, 0.2, 1); }
  .flipped .inner { transform: rotateY(180deg); }
  .face { position: absolute; inset: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
  .body {
    position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
    padding: 58px 20px 20px; border-radius: 5px; box-shadow: 0 5px 14px rgba(0, 0, 0, 0.35); text-align: center; overflow-y: auto;
  }
  .back { transform: rotateY(180deg); }
  .lvl { position: absolute; z-index: 1; top: -9px; right: 18px; transform-origin: top right; }
  .info { position: absolute; top: 16px; left: 20px; display: flex; flex-direction: column; text-align: left; color: var(--p-ink2); font: 400 15.5px/1.53 var(--ui); }
  .big { max-width: 100%; font: 800 72px/1.05 var(--jp); word-break: break-all; }
  /* One kanji: as large as the card allows, on its squares. */
  .big.one {
    --z: clamp(48px, 100cqh - 140px, 188px);
    position: relative; flex: none; width: var(--z); height: var(--z); display: flex; align-items: center; justify-content: center;
    font: 500 calc(var(--z) * 0.86) / 1 var(--jp);
  }
  .big.one svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .big.one path { fill: none; stroke: var(--p-line); stroke-width: 0.6; stroke-dasharray: 3 3; }
  .big.one span { position: relative; }
  .kb .big:not(.one) { font-size: 48px; }
  .ask { color: var(--p-ink2); font: 400 17px/1.38 var(--ui); }
  .verdict { position: absolute; top: 14px; left: 18px; display: inline-flex; align-items: center; gap: 6px; color: var(--p-shu); font: 400 17.5px/1.3 var(--head); }
  .verdict.ok { color: var(--b3); }
  .moved { position: absolute; top: 38px; left: 20px; color: var(--p-ink2); font: 400 15.5px/1.38 var(--ui); }
  .moved b { color: var(--p-ink); font-weight: 400; }
  /* Mastery bar: fills from before to after once the card has turned. */
  .gauge { position: absolute; top: 62px; left: 20px; width: 96px; height: 5px; border-radius: 3px; background: #cfc2a8; overflow: hidden; }
  .gauge span { display: block; height: 100%; background: var(--p-ink); transition: width 0.3s ease-out 0.2s; }
  .back .body { padding-top: 76px; }
  .reading { font: 700 18px var(--jp); color: var(--p-shu); letter-spacing: 0.12em; }
  .mid { font: 800 56px/1.05 var(--jp); word-break: break-all; }
  .sense { font: 400 17px/1.4 var(--ui); }
  .rd { font-size: 16px; color: var(--p-ink2); }
  .rd b { color: var(--p-shu); font-family: var(--jp); }
  .back .round { flex: none; background: none; color: var(--p-ink); box-shadow: inset 0 0 0 1.5px var(--p-line); }
  .sealed { position: absolute; right: 20px; bottom: 20px; }
  /* Short card (keyboard open, small iPhone): smaller bookmark. */
  @container (max-height: 270px) {
    .lvl { transform: scale(0.62); }
    .sealed { transform: scale(0.7); transform-origin: bottom right; right: 12px; bottom: 12px; }
  }

  .choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .choices.long { grid-template-columns: 1fr; }
  .choice { min-height: 58px; padding: 8px 14px; font: 700 20px/1.25 var(--jp); filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.3)); transition: opacity 0.2s ease; }
  .long .choice { min-height: 52px; padding: 10px 18px; font: 600 16px/1.3 var(--ui); text-align: left; }
  .choice:disabled { cursor: default; opacity: 1; }
  .choice.right { --on: var(--ok); --lines: #fff; color: #fff; }
  .choice.wrong { --on: var(--label-seal); --lines: #f6efe0; color: #f6efe0; }
  .choice.dim:disabled { opacity: 0.45; }
  .typed { display: flex; flex-direction: column; gap: 10px; }
  .typed input { height: 56px; padding: 0 16px; font: 700 22px var(--jp); text-align: center; }
  .typed input.right { box-shadow: inset 0 0 0 2px var(--ok); color: var(--ok); }
  .typed input.wrong { box-shadow: inset 0 0 0 2px var(--seal); text-decoration: line-through; color: var(--mute); }
  .tbtns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .expected { margin: 0; text-align: center; color: var(--ink2); font: 400 16.5px/1.38 var(--ui); }
  .expected span { font: 800 20px var(--jp); color: var(--ink); }

  /* « Suivant » stays above the tab bar when the choices do not fit (short
     screen: the session scrolls under it); the shadow hides what passes below. */
  .foot { position: sticky; bottom: 0; z-index: 2; flex: none; display: grid; background: var(--bg); box-shadow: 0 -6px var(--bg), 0 14px var(--bg); }
  .next { min-height: 54px; }

  .score { padding: 16px; border-radius: 5px; box-shadow: 0 5px 14px rgba(0, 0, 0, 0.35); display: flex; flex-direction: column; align-items: center; gap: 4px; margin-bottom: 14px; }
  .score .small { color: var(--p-ink2); }
  .big-score { position: relative; font: 400 22px var(--title); }
  .big-score b { font-size: 52px; line-height: 1; }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li { display: flex; align-items: center; gap: 10px; padding: 10px 14px; }
  .list li + li { border-top: 1px solid var(--line); }
  .mark { width: 26px; height: 26px; border-radius: 13px; display: flex; align-items: center; justify-content: center; background: var(--seal); color: var(--on-seal); flex: none; }
  .mark.ok { background: var(--ok); color: #fff; }
  .g { font: 800 22px var(--jp); }
  .what { flex: 1; color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .m { display: flex; align-items: center; gap: 8px; min-width: 104px; justify-content: flex-end; font: 400 16px/1.38 var(--ui); }
  .meter { width: 56px; height: 6px; border-radius: 3px; background: var(--deep); overflow: hidden; }
  .meter span { display: block; height: 100%; background: var(--ink); animation: fill 0.3s ease-out both; }
  @keyframes fill { from { width: 0; } }
  .leave { margin: 2px 2px 6px; color: var(--ink2); font: 400 17px/1.46 var(--ui); }
  .leave-btns { display: flex; flex-direction: column; gap: 10px; }
  .ends { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; }
</style>
