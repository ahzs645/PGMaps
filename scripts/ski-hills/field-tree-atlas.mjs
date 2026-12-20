// Rebuild Field's Metal texture after the game's standing-tree artwork changes.
// Pass --write to replace the generated asset. Otherwise compare it with the game.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import ts from 'typescript'

const root = resolve(import.meta.dirname, '../..')
const file = resolve(root, 'apps/mobile/assets/standing-trees.png')
const source = resolve(root, 'vendor/hart-ski-hill/src/map/standingTree.ts')
const { outputText } = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
})
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ offline: true })
  const data = await page.evaluate(async (code) => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    try {
      return (await import(url)).standingTrees().toDataURL()
    } finally {
      URL.revokeObjectURL(url)
    }
  }, outputText)
  const bytes = Buffer.from(data.split(',')[1], 'base64')
  if (process.argv.includes('--write')) writeFileSync(file, bytes)
  else if (!readFileSync(file).equals(bytes))
    throw Error('Standing trees changed. Check the artwork and rerun with --write.')
  console.log('Field and the ski game share the same standing trees.')
} finally {
  await browser.close()
}
