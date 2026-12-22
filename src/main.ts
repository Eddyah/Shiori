// Latin letters of the mockups' fonts (small files, served with the app).
// Japanese text uses the iPhone's own Hiragino fonts: a full Japanese font
// weighs 5 to 10 MB.
import '@fontsource/shippori-mincho/latin-700.css'
import '@fontsource/shippori-mincho/latin-800.css'
import '@fontsource/im-fell-english/latin-400.css'
import '@fontsource/zen-kaku-gothic-new/latin-400.css'
import '@fontsource/zen-kaku-gothic-new/latin-700.css'
import './app.css'
import { mount } from 'svelte'
import App from './App.svelte'
import { log } from './journal'
import { catchUpOnce } from './books'
import { offline, startOffline } from './offline'

// iOS 26–27 home-screen apps: the page can be shorter than the screen by the
// status bar height, leaving a strip at the bottom that the page cannot draw
// into (WebKit bugs 301108, 313800); iOS fills it with the manifest colour.
// It only happens while the document is shorter than the screen, so in the
// home-screen app the root is made taller by the top inset (class
// `standalone`, app.css). If the strip is still there, the home indicator sits
// in it: drop the bottom safe area so the buttons go as low as possible.
const standalone = !!(navigator as { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches
document.documentElement.classList.toggle('standalone', standalone)
function checkViewport() {
  const portrait = innerHeight >= innerWidth
  const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)
  const cut = standalone && full - innerHeight > 30
  document.documentElement.classList.toggle('cut-viewport', cut)
  return `écran ${full} · page ${innerHeight}${standalone ? ' · app' : ''}${cut ? ' · bande en bas' : ''}`
}
// In the journal (« Copier les mesures »), to see on the iPhone whether the
// strip is gone; the journal starts with the scanner.
setTimeout(() => log(checkViewport()), 2000)
checkViewport()
addEventListener('resize', () => log(checkViewport()))

// Anything the Content Security Policy (vite.config.ts) blocks goes to the
// journal, so a report from the iPhone shows it.
document.addEventListener('securitypolicyviolation', (e: SecurityPolicyViolationEvent) => log(`CSP bloque ${e.effectiveDirective} : ${e.blockedURI || 'inline'}`))

mount(App, { target: document.getElementById('app')! })

// Words saved from pages filed into a book before 2026-12-22 (src/books.ts).
setTimeout(() => void catchUpOnce().catch(() => {}), 3000)

// The whole dictionary, downloaded in the background for offline use.
startOffline()
let offlineLogged = ''
offline.subscribe((s) => {
  if ((s.state === 'ready' || s.state === 'waiting') && s.state !== offlineLogged) {
    offlineLogged = s.state
    log(s.state === 'ready' ? 'dictionnaire hors ligne prêt' : `dictionnaire hors ligne : ${s.done}/${s.total} fichiers, la suite au retour du réseau`)
  }
})
