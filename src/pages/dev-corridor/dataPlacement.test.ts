import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('keeps only small files here; generated scenes and grids go to the data host', () => {
  const sizes = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(json|gz|bin|jpg|png|webp)$/.test(name))
    .map((name) => statSync(join(import.meta.dirname, name)).size)
  expect(sizes.reduce((sum, size) => sum + size, 0) / 1e6).toBeLessThan(1.5)
})
