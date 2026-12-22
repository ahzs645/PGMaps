// Turns the camera over the road view's and the ski map's own trees and prints how much each shimmers (README.md).
//
//   npx vite --config scripts/map-loading/vite.frozen.config.ts --host 127.0.0.1 --port 42320 --strictPort
//   node scripts/forestry/shimmer/run.mjs [road] [hillside] [ski]
//
// PGMAPS_TEST_URL, CHROMIUM_PATH and PGMAPS_SHIMMER_OUT (a folder for each drawing's first frame) as in tree-views.
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from '@playwright/test'

const base = process.env.PGMAPS_TEST_URL ?? 'http://127.0.0.1:42320'
const out = process.env.PGMAPS_SHIMMER_OUT
const scenes = process.argv.slice(2).length ? process.argv.slice(2) : ['road', 'hillside', 'ski']
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
const show = (value) => value.toFixed(2).padStart(9)
try {
  const run = async (scene) => {
    const page = await browser.newPage()
    page.on('pageerror', (error) => console.error(scene, error.message))
    // Any page of the site will do: the modules are what is measured.
    await page.route('**/shimmer-blank', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    )
    await page.goto(`${base}/shimmer-blank`)
    const rows = await page.evaluate(async (name) => {
      const module = await import(/* @vite-ignore */ '/scripts/forestry/shimmer/page.ts')
      return module.shimmer(name, [1, 2], 6, 16, 0.25)
    }, scene)
    await page.close()
    return { scene, rows }
  }
  for (const { scene, rows } of await Promise.all(scenes.map(run))) {
    console.log(`\n${scene}: turning 0.25° a frame, percent of pixels`)
    console.log('drawn at   changed    excess   blinked  mean error')
    for (const row of rows) {
      console.log(
        `${String(row.ratio).padStart(7)}×`,
        show(row.changed),
        show(row.excess),
        show(row.blinked),
        show(row.error),
      )
      if (!out) continue
      await mkdir(out, { recursive: true })
      const data = row.picture.slice(row.picture.indexOf(',') + 1)
      await writeFile(path.join(out, `${scene}-${row.ratio}x.png`), Buffer.from(data, 'base64'))
    }
  }
} finally {
  await browser.close()
}
