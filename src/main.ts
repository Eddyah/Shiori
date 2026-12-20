// Latin letters of the mockups' fonts (small files, served with the app).
// Japanese text uses the iPhone's own Hiragino fonts: a full Japanese font
// weighs 5 to 10 MB.
import '@fontsource/shippori-mincho/latin-700.css'
import '@fontsource/shippori-mincho/latin-800.css'
import '@fontsource/zen-kaku-gothic-new/latin-400.css'
import '@fontsource/zen-kaku-gothic-new/latin-700.css'
import './app.css'
import { mount } from 'svelte'
import App from './App.svelte'

mount(App, { target: document.getElementById('app')! })
