// Rebuild Field's Metal texture after the game's standing-tree artwork changes.
// Pass --write to replace the generated asset. Otherwise compare it with the game.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import ts from 'typescript'

const root = resolve(import.meta.dirname, '../..')
const file = (name) => resolve(root, 'apps/mobile/assets/' + name + '.png')
const { NIGHT_TREES } = await import('../../src/pages/dev-ski-hills/winterStyle.ts')
const source = resolve(root, 'vendor/hart-ski-hill/src/map/standingTree.ts')
const { outputText } = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
})
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ offline: true })
  const pictures = await page.evaluate(
    async ({ code, tint }) => {
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
      try {
        const day = (await import(url)).standingTrees()
        const night = Object.assign(document.createElement('canvas'), { width: day.width, height: day.height })
        const ctx = night.getContext('2d')
        ctx.drawImage(day, 0, 0)
        ctx.globalCompositeOperation = 'multiply'
        ctx.fillStyle = tint
        ctx.fillRect(0, 0, night.width, night.height)
        // Multiply also paints the empty ground: keep only the trees.
        ctx.globalCompositeOperation = 'destination-in'
        ctx.drawImage(day, 0, 0)
        return { 'standing-trees': day.toDataURL(), 'standing-trees-night': night.toDataURL() }
      } finally {
        URL.revokeObjectURL(url)
      }
    },
    { code: outputText, tint: NIGHT_TREES },
  )
  for (const [name, data] of Object.entries(pictures)) {
    const bytes = Buffer.from(data.split(',')[1], 'base64')
    if (process.argv.includes('--write')) writeFileSync(file(name), bytes)
    else if (!readFileSync(file(name)).equals(bytes))
      throw Error('Standing trees changed. Check the artwork and rerun with --write.')
  }
  console.log('Field and the ski game share the same standing trees.')
} finally {
  await browser.close()
}
