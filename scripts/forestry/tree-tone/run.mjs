// How bright the road view draws each species against aspen and birch, beside the satellite's (README.md).
//
//   npx vite --config scripts/map-loading/vite.frozen.config.ts --host 127.0.0.1 --port 42320 --strictPort
//   node scripts/forestry/tree-tone/run.mjs tones.json
//
// `tones.json` is satellite.py's. PGMAPS_TEST_URL, CHROMIUM_PATH and PGMAPS_TONE_OUT (a folder for the pictures) as in
// ../shimmer.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from '@playwright/test'

import { againstBroadleaf, luminance } from './compare.mjs'

const base = process.env.PGMAPS_TEST_URL ?? 'http://127.0.0.1:42320'
const out = process.env.PGMAPS_TONE_OUT
const stands = JSON.parse(await readFile(process.argv[2] ?? 'tones.json', 'utf8'))
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
const draw = async (matched) => {
  const page = await browser.newPage()
  page.on('pageerror', (error) => console.error(error.message))
  await page.route('**/tone-blank', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto(`${base}/tone-blank`)
  const rows = await page.evaluate(async (match) => {
    const { TREE_SPECIES_IDS } = await import(/* @vite-ignore */ '/src/pages/dev-forestry/forest.ts')
    const module = await import(/* @vite-ignore */ '/scripts/forestry/tree-tone/page.ts')
    return module.treeTones(TREE_SPECIES_IDS, match)
  }, matched)
  await page.close()
  return rows
}
try {
  const [drawn, matched] = await Promise.all([draw(false), draw(true)])
  const space = againstBroadleaf(stands)
  const share = (rows, species) => {
    const of = (id) => luminance(rows.find((row) => row.species === id).rgb)
    return of(species) / Math.sqrt(of('aspen') * of('birch'))
  }
  const show = (value) => (value === undefined ? '-' : value.toFixed(2)).padStart(10)
  console.log('species          stands  satellite  as drawn   matched')
  for (const { species } of drawn) {
    const count = stands.filter((row) => row.species === species).length
    console.log(
      species.padEnd(16),
      String(count).padStart(6),
      show(space[species]),
      show(share(drawn, species)),
      show(share(matched, species)),
    )
  }
  if (out) {
    await mkdir(out, { recursive: true })
    for (const [name, rows] of Object.entries({ drawn, matched }))
      for (const { species, picture } of rows) {
        const data = picture.slice(picture.indexOf(',') + 1)
        await writeFile(path.join(out, `${species}-${name}.png`), Buffer.from(data, 'base64'))
      }
  }
} finally {
  await browser.close()
}
