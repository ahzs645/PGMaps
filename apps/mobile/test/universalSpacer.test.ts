import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

// `@expo/ui`'s shared `Spacer` with neither `flexible` nor `size` is SwiftUI's `Spacer()` on iOS,
// which fills the row, but on Android it is empty: Compose fills only with `weight`, which
// `flexible` adds. A screen written once must say which it means.

const app = resolve(import.meta.dirname, '..')
const source = join(app, 'src')
const platformFiles = join(source, 'components', 'native')
const BARE = /<Spacer(?![^>]*\b(?:flexible|size)\b)[^>]*\/>/g

it('gives every shared Spacer a size or makes it flexible', () => {
  const found: string[] = []
  for (const name of readdirSync(source, { recursive: true, encoding: 'utf8' })) {
    const file = join(source, name)
    if (!file.endsWith('.tsx') || file.startsWith(platformFiles)) continue
    const text = readFileSync(file, 'utf8')
    if (!/import\s*\{[^}]*\bSpacer\b[^}]*\}\s*from\s*'@expo\/ui'/.test(text)) continue
    for (const match of text.matchAll(BARE))
      found.push(`${relative(app, file)}:${text.slice(0, match.index).split('\n').length}`)
  }
  expect(found).toEqual([])
})
