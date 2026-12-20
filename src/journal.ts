// Journal local des étapes, pour comprendre un plantage. Rien n'est envoyé :
// tout reste dans le stockage du téléphone. Si l'iPhone ferme la page d'un
// coup (mémoire), la marque « en cours » n'a pas été retirée : au lancement
// suivant, on montre la dernière étape et un rapport à copier.
const LOG_KEY = 'shiori-journal'
const RUN_KEY = 'shiori-running'
const CRASH_KEY = 'shiori-crash'
const MAX = 40

type Entry = [number, string]
let entries: Entry[] = []
let visible = true
const t0 = Date.now()

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // stockage plein ou indisponible
  }
}

export type Crash = { at: number; step: string; report: string }

// Au lancement : rapport du plantage précédent (null si la page s'est fermée normalement).
export function startJournal(): Crash | null {
  const running = read<{ step: string; at: number; version: string } | null>(RUN_KEY, null)
  const old = read<Entry[]>(LOG_KEY, [])
  let crash: Crash | null = null
  if (running) {
    const start = old[0]?.[0] ?? running.at
    const lines = old.map(([t, s]) => `+${((t - start) / 1000).toFixed(1)} s  ${s}`)
    crash = {
      at: running.at,
      step: running.step,
      report: [
        'Shiori, rapport de plantage',
        `Version : ${running.version}`,
        `Fermée le : ${new Date(running.at).toLocaleString('fr-FR')}`,
        `Appareil : ${navigator.userAgent}`,
        `Dernière étape : ${running.step}`,
        '',
        'Journal :',
        ...lines,
      ].join('\n'),
    }
    write(CRASH_KEY, crash)
  } else {
    // Rapport montré au lancement d'avant : on ne le joint plus aux mesures.
    try {
      localStorage.removeItem(CRASH_KEY)
    } catch {
      // rien
    }
  }
  entries = []
  log('ouverture de l\u2019app')
  document.addEventListener('visibilitychange', () => {
    visible = document.visibilityState === 'visible'
    if (visible) log('retour au premier plan')
    else {
      log('arrière-plan')
      try {
        localStorage.removeItem(RUN_KEY)
      } catch {
        // rien
      }
    }
  })
  addEventListener('pagehide', () => {
    try {
      localStorage.removeItem(RUN_KEY)
    } catch {
      // rien
    }
  })
  return crash
}

export function lastCrash(): Crash | null {
  return read<Crash | null>(CRASH_KEY, null)
}

export function log(step: string) {
  const now = Date.now()
  entries.push([now, step])
  if (entries.length > MAX) entries.splice(0, entries.length - MAX)
  write(LOG_KEY, entries)
  if (visible) write(RUN_KEY, { step, at: now, version: __APP_VERSION__ })
}

export function journalText() {
  return entries.map(([t, s]) => `+${((t - t0) / 1000).toFixed(1)} s  ${s}`).join('\n')
}
