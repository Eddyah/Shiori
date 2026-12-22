// Generates THIRD_PARTY_NOTICES.txt: the third-party software, models and
// data that the built app ships, with their licences.
//
// npm packages are not listed by hand: the plugin records every package that
// ends up in a bundle (main page and workers), plus the packages whose files
// scripts/copy-assets.mjs copies into public/. Models and data are described
// below (DATA). The file is written into dist/ (served by the site) and at the
// repo root. In CI the build fails if the committed root file is out of date,
// or if a bundled package has no licence text or an unexpected licence: run
// `npm run build` locally and commit THIRD_PARTY_NOTICES.txt.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const root = path.resolve(import.meta.dirname, '..')
const OUT = 'THIRD_PARTY_NOTICES.txt'

// Packages whose files are copied as assets (see scripts/copy-assets.mjs), or
// used only through a url() in app.css (Literata).
const ASSET_PACKAGES = ['@patdx/kuromoji', 'onnxruntime-web', '@fontsource/literata']

// Licences accepted without review. Anything else fails the build: check it
// (copyleft? attribution?) before adding it here.
// OFL-1.1 (fonts, checked 2026-12-20): free to bundle with software if the
// licence text goes with it and the font is not sold on its own.
const ALLOWED = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'CC0-1.0', '(MIT OR CC0-1.0)', 'OFL-1.1'])

// Packages published without a licence file: text taken from the project
// (licenses/), or the standard text of the declared licence.
const LICENSE_OVERRIDES: Record<string, string> = {
  'onnxruntime-web': 'licenses/onnxruntime-LICENSE.txt',
  'onnxruntime-common': 'licenses/onnxruntime-LICENSE.txt',
  'guid-typescript': 'licenses/ISC.txt',
}

// Keeps the indentation of the first line (Apache text), drops blank edges.
const tidy = (s: string) => s.replace(/^\s*\n/, '').trimEnd()
const read = (rel: string) => tidy(readFileSync(path.join(root, rel), 'utf8'))

// Models and data shipped with the app. Update this list whenever a model or
// a data file is added, removed or changes source.
const DATA = () => `
JMdict (English glosses)
  Used for: word meanings (public/jmdict/, built by scripts/build-jmdict.mjs)
  Source: https://www.edrdg.org/jmdict/j_jmdict.html
  Copyright: Electronic Dictionary Research and Development Group (EDRDG)
  Licence: Creative Commons Attribution-ShareAlike 4.0
    https://www.edrdg.org/edrdg/licence.html
    https://creativecommons.org/licenses/by-sa/4.0/
  The files in public/jmdict/ are derived from JMdict and are distributed
  under the same licence. Only the English glosses are kept. Built from
  JMdict_e_examp, the English JMdict with its example sentence links.

Tatoeba example sentences
  Used for: example sentences on the word sheet, with their English
    translation (public/jmdict/ex/), through the links between JMdict senses
    and Tatoeba sentences kept by the EDRDG (JMdict_e_examp)
  Source: https://tatoeba.org/
    https://www.edrdg.org/wiki/index.php/Sentence-Dictionary_Linking
  Copyright: the Tatoeba contributors
  Licence: Creative Commons Attribution 2.0 France
    https://creativecommons.org/licenses/by/2.0/fr/
  At most 3 sentences per word are kept, unchanged.

KANJIDIC2 (English meanings)
  Used for: kanji sheets: meanings, on and kun readings, stroke count,
    school grade, frequency, radical (public/kanji/, built by
    scripts/build-kanji.mjs)
  Source: https://www.edrdg.org/wiki/index.php/KANJIDIC_Project
  Copyright: Electronic Dictionary Research and Development Group (EDRDG)
  Licence: Creative Commons Attribution-ShareAlike 4.0
    https://www.edrdg.org/edrdg/licence.html
    https://creativecommons.org/licenses/by-sa/4.0/
  The files in public/kanji/ are derived from KANJIDIC2, KanjiVG and JMdict
  and are distributed under the same licences. Only the English meanings
  are kept; the SKIP codes are not.

KanjiVG
  Used for: stroke order of the kanji (public/kanji/)
  Source: https://kanjivg.tagaini.net/ (release r20250816)
  Copyright: Ulrich Apel and the KanjiVG contributors
  Licence: Creative Commons Attribution-ShareAlike 3.0
    https://creativecommons.org/licenses/by-sa/3.0/

JLPT kanji lists
  Used for: hiding furigana on kanji the user knows, JLPT level of kanji
    (src/jlpt.ts)
  Source: https://www.tanos.co.uk/jlpt/
  Copyright: Jonathan Waller
  Licence: Creative Commons Attribution (CC BY)

JLPT vocabulary lists
  Used for: JLPT level of words (public/jlpt-words.json, built by
    scripts/build-jlpt-words.mjs)
  Source: Jonathan Waller's lists (https://www.tanos.co.uk/jlpt/, CC BY), as
    kept by the Open Anki JLPT Decks project
    (https://github.com/jamsinclair/open-anki-jlpt-decks)
  Copyright: Jonathan Waller; Jamie Sinclair (Open Anki JLPT Decks)
  Licence: Creative Commons Attribution (CC BY) for the lists; MIT for the
    project:

${indent(read('licenses/open-anki-jlpt-decks-LICENSE.txt'))}

IPADIC (mecab-ipadic-2.7.0-20070801), inside the kuromoji dictionary
  Used for: word segmentation and readings (public/dict/)
  Copyright: Nara Institute of Science and Technology (NAIST), ICOT
  Licence text:

${indent(read('licenses/ipadic-LICENSE.txt'))}

PaddleOCR models (PP-OCRv6 small and tiny, PP-OCRv5 mobile)
  Used for: text detection and recognition (public/models/)
  Source: https://github.com/PaddlePaddle/PaddleOCR, converted to ONNX/ORT
    in https://huggingface.co/snowfluke/ppu-paddle-ocr-models
  Copyright: PaddlePaddle Authors
  Licence: Apache License 2.0 (text in the npm section below)

ONNX Runtime WebAssembly files (public/ort/)
  Copyright: Microsoft Corporation, MIT License (text in the npm section
  below, package onnxruntime-web). The binaries include third-party
  components listed in ONNX Runtime's own notices:
    https://github.com/microsoft/onnxruntime/blob/v${pkgJson('onnxruntime-web').version}/ThirdPartyNotices.txt
`

function indent(s: string) {
  return s
    .split('\n')
    .map((l) => (l ? '    ' + l : ''))
    .join('\n')
}

function pkgDir(name: string) {
  return path.join(root, 'node_modules', name)
}

function pkgJson(name: string, dir = pkgDir(name)) {
  return JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
}

// node_modules/<name> or node_modules/@scope/<name>, deepest one wins.
function packageOf(id: string): { name: string; dir: string } | null {
  const file = id.replace(/^\0/, '').split('?')[0].replace(/\\/g, '/')
  const i = file.lastIndexOf('/node_modules/')
  if (i < 0) return null
  const parts = file.slice(i + 14).split('/')
  const name = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]
  return { name, dir: file.slice(0, i + 14) + name }
}

type Entry = { name: string; version: string; license: string; url: string; author: string; text: string }

function entry(name: string, dir: string, problems: string[]): Entry {
  const p = pkgJson(name, dir)
  const license = typeof p.license === 'string' ? p.license : (p.licenses?.map((l: { type: string }) => l.type).join(' OR ') ?? '')
  if (!ALLOWED.has(license)) problems.push(`${name}: licence "${license}" is not in the allowed list`)
  const repo = typeof p.repository === 'string' ? p.repository : p.repository?.url
  const url = (p.homepage ?? repo ?? `https://www.npmjs.com/package/${name}`).replace(/^git\+/, '').replace(/\.git$/, '')
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\b|[-.])/i.test(f))
  const author = (typeof p.author === 'string' ? p.author : (p.author?.name ?? '')).replace(/\s*<[^>]*>/, '')
  let text = ''
  if (file) text = tidy(readFileSync(path.join(dir, file), 'utf8'))
  else if (LICENSE_OVERRIDES[name]) {
    text = read(LICENSE_OVERRIDES[name])
    if (LICENSE_OVERRIDES[name] === 'licenses/ISC.txt') {
      text = `(No licence file in the package; package.json declares ${license}${author ? `, author: ${author}` : ''}.)\n\n` + text
    }
  } else problems.push(`${name}: no licence file and no entry in LICENSE_OVERRIDES`)
  return { name, version: p.version, license, url, author, text }
}

function render(entries: Entry[]) {
  // Packages with the same licence text are grouped, so the file stays short.
  const groups = new Map<string, Entry[]>()
  for (const e of entries) groups.set(e.text, [...(groups.get(e.text) ?? []), e])
  const blocks = [...groups.entries()].map(([text, es]) => {
    const head = es.map((e) => `${e.name} ${e.version} (${e.license})${e.author ? `, by ${e.author}` : ''}\n  ${e.url}`).join('\n')
    return `${head}\n\n${indent(text)}`
  })
  const rule = '-'.repeat(78)
  return [
    'Yomishiori: third-party notices',
    '',
    'Yomishiori itself is Copyright (c) 2026 Eddyah. All rights reserved (see',
    'LICENSE). The software, models and data below keep their own licences.',
    '',
    'This file is generated at build time by scripts/third-party-notices.ts.',
    'Do not edit it by hand.',
    '',
    '='.repeat(78),
    'Models and data',
    '='.repeat(78),
    DATA(),
    '='.repeat(78),
    'npm packages included in the app',
    '='.repeat(78),
    '',
    blocks.join(`\n\n${rule}\n\n`),
    '',
  ].join('\n')
}

export function thirdPartyNotices(): { main: Plugin; worker: () => Plugin } {
  const seen = new Map<string, string>()
  const collect = (bundle: Record<string, { type: string; moduleIds?: string[]; modules?: Record<string, unknown> }>) => {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') continue
      for (const id of chunk.moduleIds ?? Object.keys(chunk.modules ?? {})) {
        const p = packageOf(id)
        if (p && existsSync(path.join(p.dir, 'package.json'))) seen.set(p.name, p.dir)
      }
    }
  }
  return {
    worker: () => ({
      name: 'third-party-notices:worker',
      apply: 'build',
      generateBundle(_, bundle) {
        collect(bundle as never)
      },
    }),
    main: {
      name: 'third-party-notices',
      apply: 'build',
      generateBundle(_, bundle) {
        collect(bundle as never)
        for (const name of ASSET_PACKAGES) seen.set(name, pkgDir(name))
        const problems: string[] = []
        const entries = [...seen.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, dir]) => entry(name, dir, problems))
        if (problems.length) this.error('third-party-notices:\n  ' + problems.join('\n  '))
        const text = render(entries)
        this.emitFile({ type: 'asset', fileName: OUT, source: text })
        const file = path.join(root, OUT)
        const old = existsSync(file) ? readFileSync(file, 'utf8') : ''
        if (old === text) return
        if (process.env.CI) this.error(`third-party-notices: ${OUT} is out of date. Run npm run build locally and commit it.`)
        writeFileSync(file, text)
        this.warn(`${OUT} updated (${entries.length} packages): review and commit it.`)
      },
    },
  }
}
