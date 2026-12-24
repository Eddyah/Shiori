# The images of the history in WebKit, Safari's engine (bug seen by the user on
# 2026-12-23, « Image illisible »): an image read from IndexedDB is only a link
# to its file, which goes away when its scan is written again or erased. It does
# not show in Chromium, nor before the app has been closed and opened again: here
# each launch is a new process on the same storage. Usage, after a build,
# npx vite preview --port 5200 and python3 scripts/test/gen-pages.py /tmp/synth:
#   apt-get install gir1.2-webkit2-4.1 xvfb python3-gi
#   xvfb-run -a /usr/bin/python3.12 scripts/test/webkit-images.py http://localhost:5200/
# (the system's own Python: the one python3-gi is made for).
# Launch 1: a page is scanned, two others added, and a book. Launch 2: the page
# scanned again (moved to the top), one filed, one erased then « Annuler », each
# reopened. Launch 3: all still there. An image that really cannot be read: a
# message, the list stays.
import base64, io, json, os, shutil, subprocess, sys

URL = sys.argv[1]
DATA = '/tmp/webkit-images'

if len(sys.argv) < 3:
    shutil.rmtree(DATA, ignore_errors=True)
    sys.exit(max([subprocess.run([sys.executable, __file__, URL, str(n)]).returncode for n in (1, 2, 3)]))

import gi
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import GLib, Gtk, WebKit2
from PIL import Image

launch = int(sys.argv[2])
bad = 0
def check(what, ok, more=''):
    global bad
    bad += not ok
    print(f'launch {launch}: {what}'.ljust(78), 'ok' if ok else f'FAIL {more}', flush=True)

manager = WebKit2.WebsiteDataManager(base_data_directory=DATA + '/data', base_cache_directory=DATA + '/cache')
view = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_with_website_data_manager(manager))
win = Gtk.Window(default_width=430, default_height=932)
win.add(view)
win.show_all()

HELP = r'''
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 90000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(50)) { const x = await f(); if (x) return x } throw new Error('timeout: ' + f) }
const q = (s) => document.querySelector(s), qa = (s) => [...document.querySelectorAll(s)]
const has = (s, t) => qa(s).find((e) => e.innerText.includes(t) && e.offsetWidth)
const tap = async (s, t = '') => { (await until(() => has(s, t), 8000)).click(); await wait(700) }
const db = (mode, f) => new Promise((r, j) => { const o = indexedDB.open('shiori1'); o.onerror = () => j(o.error); o.onsuccess = () => { const t = o.result.transaction(['scans', 'books'], mode); const rq = f(t); t.oncomplete = () => { o.result.close(); r(rq?.result) }; t.onerror = () => j(t.error) } })
const can = async (b) => { try { (await createImageBitmap(b)).close(); return true } catch { return false } }
const photo = async (data) => {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), d = new DataTransfer()
  d.items.add(new File([bytes], 'p.jpg', { type: 'image/jpeg' }))
  const i = q('#photo-intro'); i.files = d.files; i.dispatchEvent(new Event('change'))
  await until(() => /zones|impossible/.test(q('#status').innerText)); await wait(2500)
}
const mode = () => q('#stage').dataset.mode
const blank = () => qa('.view img.thumb').filter((i) => !i.naturalWidth || i.style.visibility === 'hidden').length
// Opens the scan with that text from « Par jour », and goes back to the list.
const opens = async (t) => { await tap('.view .scans li button', t); await wait(700); const ok = mode() === 'photo' && q('#still').width > 0; q('#close').click(); await wait(900); return ok }
'''
def js(code):
    loop, out = GLib.MainLoop(), {}
    def done(v, r):
        try: out['v'] = json.loads(v.call_async_javascript_function_finish(r).to_string())
        except Exception as e: out['v'] = f'ERROR {e}'
        loop.quit()
    view.call_async_javascript_function(HELP + 'return JSON.stringify(await (async () => {' + code + '})() ?? null)', -1, None, None, None, None, done)
    loop.run()
    if isinstance(out['v'], str) and out['v'].startswith('ERROR'): print('  ', out['v'])
    return out['v']
def load():
    loop = GLib.MainLoop()
    h = view.connect('load-changed', lambda _, e: e == WebKit2.LoadEvent.FINISHED and loop.quit())
    view.load_uri(URL)
    loop.run()
    view.disconnect(h)
def jpeg(cut=1.0):
    im = Image.open('/tmp/synth/v1.jpg')
    f = io.BytesIO()
    im.crop((0, 0, im.width, int(im.height * cut))).save(f, 'JPEG', quality=88)
    return base64.b64encode(f.getvalue()).decode()

load()
if launch == 1:
    js("localStorage.setItem('shiori1.onboarded','1'); localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme: 'dark' }))")
    load()
    js("await until(() => q('#photo-intro')); await wait(2500); await photo('%s')" % jpeg())
    check('page scanned', js("return (await db('readonly', (t) => t.objectStore('scans').getAll())).length") == 1)
    # Two other pages and a book, straight into the database.
    js('''
      const pic = async (side) => { const c = document.createElement('canvas'); c.width = side * 0.75; c.height = side; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, side); x.fillStyle = '#222'; for (let i = 0; i < 40; i++) x.fillRect((i * 37) % c.width, (i * 53) % side, side / 20, side / 30); return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.7)) }
      for (const [i, text] of ['猫が庭で寝ている', '電車で海へ行った'].entries()) {
        const e = { id: (Date.now() - 1e6 * (i + 1)).toString(36) + '-t' + i, at: Date.now() - 1e6 * (i + 1), source: 'photo', kind: 'texte', count: 2, text, w: 900, h: 1200, readW: 900, readH: 1200, items: [{ text, box: { x: 100, y: 100, width: 400, height: 50 }, confidence: 0.95 }], tokens: [[]], image: await pic(1200), thumb: await pic(240) }
        await db('readwrite', (t) => t.objectStore('scans').put(e))
      }
      await db('readwrite', (t) => t.objectStore('books').put({ id: 'b1', title: 'Livre', created: Date.now(), look: 1 }))''')
elif launch == 2:
    js("await until(() => q('#photo-intro')); await wait(2500); await photo('%s')" % jpeg(0.78))
    check('page scanned again: only moved to the top', js("return JSON.parse(localStorage.getItem('shiori1.journal')).some((x) => /page déjà là, remontée/.test(x[1]))") is True)
    js("q('#close').click(); await wait(1500)")
    check('home screen: its image', js("const i = q('#intro .last img'); return !!i && i.naturalWidth > 0 && i.style.visibility !== 'hidden'") is True)
    js("await tap('#intro .last')")
    check('home screen: it opens', js("await wait(600); const ok = mode() === 'photo' && q('#still').width > 0; q('#close').click(); await wait(900); return ok") is True)
    js("await tap('.tabbar .tab', 'Historique')")
    r = js("const li = (await until(() => has('.view .scans li', '猫'))); li.querySelector('.mark').click(); await wait(700); await tap('.picker button', 'Livre'); await wait(500); return (await db('readonly', (t) => t.objectStore('scans').getAll())).filter((e) => e.book).length")
    check('page filed into a book', r == 1, r)
    check('  it opens', js("return opens('猫')") is True)
    js("await tap('.view .label', 'Sélectionner'); await tap('.view .scans li button', '電車'); await tap('.erase button', 'Supprimer (1)'); await wait(450); await tap('.bottom .btn.seal', 'Supprimer'); await wait(600)")
    check('page erased', js("return (await db('readonly', (t) => t.objectStore('scans').getAll())).length") == 2)
    js("await tap('button', 'Annuler'); await wait(800)")
    check('« Annuler »: written again', js("return (await db('readonly', (t) => t.objectStore('scans').getAll())).length") == 3)
    check('  it opens', js("return opens('電車')") is True)
    r = js("await tap('.tabbar .tab', 'Carnet'); await tap('.tabbar .tab', 'Historique'); await wait(500); return [blank(), q('.error')?.innerText ?? '']")
    check('Historique: no blank image, no error', r == [0, ''], r)
else:
    js("await until(() => q('#photo-intro')); await wait(1500)")
    r = js("const all = await db('readonly', (t) => t.objectStore('scans').getAll()); return [all.length, (await Promise.all(all.flatMap((e) => [can(e.image), can(e.thumb)]))).filter((x) => !x).length, all.filter((e) => e.book).length]")
    check('three scans, every image readable, one in the book', r == [3, 0, 1], r)
    # An image spoiled for good: written over with something else, then launched again.
    js("await db('readwrite', (t) => { const s = t.objectStore('scans'); s.getAll().onsuccess = (ev) => { const e = ev.target.result.find((e) => /猫/.test(e.text)); s.put({ ...e, image: new Blob(['x'], { type: 'image/jpeg' }), thumb: new Blob(['x'], { type: 'image/jpeg' }) }) } })")
    load()
    r = js("await until(() => q('#photo-intro')); await wait(1500); await tap('.tabbar .tab', 'Historique'); await tap('.view .scans li button', '猫'); return [mode(), !!q('.view .scans'), q('.copied')?.innerText ?? '', blank()]")
    check('unreadable image: a message, the list stays, blank paper', isinstance(r, list) and r[0] != 'photo' and r[1] and r[2].startswith('Cette image') and r[3] == 1, r)
manager = None
os._exit(1 if bad else 0)
