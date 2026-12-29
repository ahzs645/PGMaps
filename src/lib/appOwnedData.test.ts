import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '../..')

/** The `appOwnedDataPaths` list in the sync script, read from its source (importing it runs the sync). */
function appOwnedDataPaths(): string[] {
  const source = readFileSync(path.join(root, 'scripts/sync-bcdatamapper-data.mjs'), 'utf8')
  const block = source.match(/const appOwnedDataPaths = \[([\s\S]*?)\n\]/)
  if (!block) throw new Error('appOwnedDataPaths not found in scripts/sync-bcdatamapper-data.mjs')
  return [...block[1].matchAll(/^\s*'([^']+)',/gm)].map((match) => match[1])
}

describe('app-owned public/data', () => {
  // The deploy runs the sync with --clean, which deletes public/data and puts
  // back only these folders: a committed file outside them never reaches the
  // site (the BC rule of the road story 404'd on story.json this way).
  it('keeps every committed public/data file through a clean sync', () => {
    const owned = appOwnedDataPaths()
    expect(owned.length).toBeGreaterThan(0)
    const tracked = execFileSync('git', ['ls-files', 'public/data'], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
      .map((file) => file.slice('public/data/'.length))
    const lost = tracked.filter((file) => !owned.some((folder) => file === folder || file.startsWith(`${folder}/`)))
    expect(lost).toEqual([])
  })
})
