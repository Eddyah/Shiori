# Opening the camera in WebKit, Safari's engine (bug seen by the user on
# 2026-12-24: « Impossible d'ouvrir la caméra : The operation was aborted », the
# home screen under the reading panel, the camera running). An opening given up
# on the way left a play() waiting; WebKit aborts it when the next stream comes,
# and that error stopped the new opening. Chromium does not. WebKitGTK has a
# mock camera. Usage, after a build and npx vite preview --port 5200:
#   apt-get install gir1.2-webkit2-4.1 xvfb python3-gi gstreamer1.0-plugins-good
#   xvfb-run -a /usr/bin/python3.12 scripts/test/webkit-camera.py http://localhost:5200/
# (the system's own Python: the one python3-gi is made for).
# Another tab touched while it opens, then opened again: it opens, without an
# error. « Reprendre » touched again before the camera is ready: the touch does
# nothing, the camera opens.
import json, sys
import gi
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import GLib, Gtk, WebKit2

view = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
settings = view.get_settings()
settings.set_property('enable-media-stream', True)
settings.set_property('enable-mock-capture-devices', True)
settings.set_property('media-playback-requires-user-gesture', False)
view.connect('permission-request', lambda _, request: (request.allow(), True)[1])
win = Gtk.Window(default_width=430, default_height=932)
win.add(view)
win.show_all()
view.get_user_content_manager().add_script(WebKit2.UserScript.new('''
localStorage.setItem('shiori1.onboarded', '1') // skip the first-launch presentation
localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1 }))
''', WebKit2.UserContentInjectedFrames.ALL_FRAMES, WebKit2.UserScriptInjectionTime.START, None, None))

TEST = r'''
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (id) => document.getElementById(id)
const v = $('video'), out = [], check = (what, ok) => out.push([what, !!ok])
const tab = (name) => [...document.querySelectorAll('.tabbar .tab')].find((t) => t.innerText.includes(name)).click()
const ready = () => v.videoWidth > 0 && v.style.opacity === '' && !v.paused
const until = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(10)) if (f()) return true; return false }
const open = () => $('stage').dataset.mode === 'live' && ready() && v.srcObject.active && $('intro').hidden && $('intro-error').hidden
const md = navigator.mediaDevices, gum = md.getUserMedia.bind(md)
md.getUserMedia = async (c) => { await wait(250); return gum(c) } // about as slow as on an iPhone

$('start').click()
check('camera opens', await until(open))
await wait(1500)
$('stop-camera').click()
await wait(1200)
$('start').click()
await until(() => v.videoWidth) // playing, still hidden: zoom and focus settle
await wait(150)
check('another tab before the camera is ready', !ready())
tab('Carnet')
await wait(900)
tab('Scanner')
await wait(900)
check('home screen, camera stopped', $('stage').dataset.mode === 'off' && !$('intro').hidden && !v.srcObject)
$('start').click()
check('opened again: camera opens', await until(open))
await wait(1500)
check('and stays, no error', open())

$('freeze').click()
await wait(1500)
$('stop-camera').click()
await wait(300)
check('frozen, camera off', $('stage').dataset.mode === 'frozen' && !v.srcObject)

const t0 = Date.now()
$('freeze').click()
await until(() => Date.now() - t0 > 510 && v.videoWidth) // two taps closer than 0.5 s count as one
check('touched again before the camera is ready', !ready())
$('freeze').click()
await wait(100)
check('that touch does nothing', $('stage').dataset.mode === 'live')
check('camera opens', await until(open))
await wait(1500)
check('and stays', open())
return out
'''

status = 1
def done(v, result):
    global status
    try:
        checks = json.loads(v.call_async_javascript_function_finish(result).to_json(0))
        for what, ok in checks:
            print(what.ljust(60), 'ok' if ok else 'FAIL')
        status = 0 if all(ok for _, ok in checks) else 1
    except GLib.Error as e:
        print('FAIL', e.message)
    print('ALL OK' if status == 0 else 'FAIL')
    Gtk.main_quit()

def loaded(v, event):
    if event == WebKit2.LoadEvent.FINISHED:
        GLib.timeout_add(3000, lambda: (v.call_async_javascript_function(TEST, -1, None, None, None, None, done), False)[1])

view.connect('load-changed', loaded)
GLib.timeout_add_seconds(90, lambda: (print('FAIL timeout'), Gtk.main_quit()))
view.load_uri(sys.argv[1])
Gtk.main()
sys.exit(status)
