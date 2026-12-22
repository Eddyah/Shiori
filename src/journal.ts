// Local journal of steps, to understand a crash. Nothing is sent:
// everything stays in the phone's storage. If the iPhone kills the page
// (memory), the "in progress" mark was not removed: at the next launch,
// we show the last step and a report to copy.
const LOG_KEY = 'shiori1.journal'
const RUN_KEY = 'shiori1.running'
const CRASH_KEY = 'shiori1.crash'
const MAX = 40

type Entry = [number, string]
let entries: Entry[] = []
let visible = true
// Steps logged before the journal starts (main.ts logs the viewport size,
// sometimes on a resize before the scanner loads): kept aside, so they are
// never taken for the previous launch (false crash report, 2026-12-21).
let started = false
const early: Entry[] = []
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
    // storage full or unavailable
  }
}

export type Crash = { at: number; step: string; report: string }

// At launch: report of the previous crash (null if the page closed normally).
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
        'Yomishiori, rapport de plantage',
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
    // Report shown at the previous launch: no longer attached to the measurements.
    try {
      localStorage.removeItem(CRASH_KEY)
    } catch {
      // nothing
    }
  }
  entries = []
  started = true
  log('ouverture de l\u2019app')
  for (const [, step] of early.splice(0)) log(step)
  document.addEventListener('visibilitychange', () => {
    visible = document.visibilityState === 'visible'
    if (visible) log('retour au premier plan')
    else {
      log('arrière-plan')
      try {
        localStorage.removeItem(RUN_KEY)
      } catch {
        // nothing
      }
    }
  })
  addEventListener('pagehide', () => {
    try {
      localStorage.removeItem(RUN_KEY)
    } catch {
      // nothing
    }
  })
  return crash
}

export function lastCrash(): Crash | null {
  return read<Crash | null>(CRASH_KEY, null)
}

export function log(step: string) {
  const now = Date.now()
  if (!started) {
    early.push([now, step])
    return
  }
  entries.push([now, step])
  if (entries.length > MAX) entries.splice(0, entries.length - MAX)
  write(LOG_KEY, entries)
  if (visible) write(RUN_KEY, { step, at: now, version: __APP_VERSION__ })
}

export function journalText() {
  return entries.map(([t, s]) => `+${((t - t0) / 1000).toFixed(1)} s  ${s}`).join('\n')
}
