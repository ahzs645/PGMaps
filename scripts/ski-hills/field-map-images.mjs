// Draw the pictures Field's ski map bundles, with the website's own code: the signs and badges
// (src/pages/dev-ski-hills/mapSigns.ts) and the snow and woods of each hill (coverPixels in forest.ts), day and night.
// Pass --write after either changes. Otherwise compare the bundled pictures with a fresh drawing.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { chromium } from '@playwright/test'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '../..')
const page = (name) => JSON.stringify(resolve(root, 'src/pages/dev-ski-hills', name))
const folder = resolve(root, 'apps/mobile/assets/ski')
const hills = Object.keys(JSON.parse(readFileSync(new URL('./hills.json', import.meta.url), 'utf8')))
const { outputFiles } = await build({
  stdin: {
    contents: `
      import { MAP_SIGNS } from ${page('mapSigns.ts')}
      import { coverPixels } from ${page('forest.ts')}
      import { WINTER, WINTER_NIGHT } from ${page('winterStyle.ts')}
      globalThis.fieldImages = { MAP_SIGNS, coverPixels, WINTER, WINTER_NIGHT }`,
    resolveDir: root,
  },
  alias: { '@': resolve(root, 'src') },
  bundle: true,
  write: false,
  format: 'iife',
})

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const tab = await browser.newPage({ offline: true })
  await tab.addScriptTag({ content: outputFiles[0].text })
  const covers = hills.map((id) => ({
    id,
    data: readFileSync(resolve(root, `src/pages/dev-ski-hills/data/${id}-cover.webp`), 'base64'),
  }))
  const pictures = await tab.evaluate(async (covers) => {
    const { MAP_SIGNS, coverPixels, WINTER, WINTER_NIGHT } = globalThis.fieldImages
    const out = {}
    // The name's @3x is the scale React Native reads the picture at (IMAGE_RATIO).
    for (const [id, draw] of Object.entries(MAP_SIGNS)) out[`${id}@3x.png`] = draw().toDataURL()
    for (const { id, data } of covers) {
      const image = new Image()
      image.src = 'data:image/webp;base64,' + data
      await image.decode()
      for (const [suffix, palette] of [
        ['', WINTER],
        ['-night', WINTER_NIGHT],
      ]) {
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image, 0, 0)
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
        coverPixels(pixels.data, canvas.width, canvas.height, palette)
        ctx.putImageData(pixels, 0, 0)
        out[`cover-${id}${suffix}.webp`] = canvas.toDataURL('image/webp', 0.86)
      }
    }
    return out
  }, covers)
  const encoded = (url) => url.slice(url.indexOf(',') + 1)
  if (process.argv.includes('--write')) {
    mkdirSync(folder, { recursive: true })
    for (const [name, url] of Object.entries(pictures))
      writeFileSync(resolve(folder, name), Buffer.from(encoded(url), 'base64'))
  } else {
    const stale = readdirSync(folder).filter((name) => !pictures[name])
    if (stale.length) throw Error('No longer drawn: ' + stale.join(', '))
    for (const [name, url] of Object.entries(pictures)) {
      const file = resolve(folder, name)
      // Compare what is seen: another Chrome can pack the same picture into other bytes.
      const difference = existsSync(file)
        ? await tab.evaluate(
            async (urls) => {
              const [a, b] = await Promise.all(
                urls.map(async (url) => {
                  const image = new Image()
                  image.src = url
                  await image.decode()
                  const canvas = Object.assign(document.createElement('canvas'), {
                    width: image.width,
                    height: image.height,
                  })
                  const ctx = canvas.getContext('2d')
                  ctx.drawImage(image, 0, 0)
                  return ctx.getImageData(0, 0, canvas.width, canvas.height)
                }),
              )
              if (a.width !== b.width || a.height !== b.height) return Infinity
              return a.data.reduce((sum, v, i) => sum + Math.abs(v - b.data[i]), 0) / a.data.length
            },
            [url, url.slice(0, url.indexOf(',') + 1) + readFileSync(file, 'base64')],
          )
        : Infinity
      if (difference > 0.5) throw Error(`${name} has changed. Look at the artwork, then rerun with --write.`)
    }
  }
  console.log(`${Object.keys(pictures).length} pictures match the website's drawing.`)
} finally {
  await browser.close()
}
