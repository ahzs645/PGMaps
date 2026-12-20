import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { examples } from './web'

describe('FRESH lab snapshots', () => {
  it('reads only the requested sites and reuses the first one', async () => {
    const requested: string[] = []
    const registry = testRegistry({
      dataFiles: {
        json: async <T>(url: string) => {
          requested.push(url)
          return { source: url } as T
        },
      },
    })
    try {
      const q = await settledValue(registry, examples.q)
      const pg = await settledValue(registry, examples.pg)
      expect(pg).not.toEqual(q)
      expect(await settledValue(registry, examples.q)).toBe(q)
      expect(requested).toHaveLength(2)
    } finally {
      registry.dispose()
    }
  })
  it('keeps the project review and source data public and free of private file references', () => {
    const fixture = (name: string) => readFileSync(new URL('../data/' + name + '.json', import.meta.url), 'utf8')
    const projects = JSON.parse(fixture('projects')) as { name: string; url: string; priority: string }[]
    expect(new Set(projects.map((p) => p.name)).size).toBe(141)
    expect(projects.filter((p) => p.priority === 'Pilot')).toHaveLength(17)
    expect(projects.every((p) => p.url === 'https://github.com/UBC-FRESH/' + p.name)).toBe(true)
    for (const file of ['trees-pg', 'trees-q', 'history', 'projects', 'crews', 'mills', 'terrain']) {
      expect(fixture(file).match(/drive\.google\.com|\/workspace\/|<script/i)).toBeNull()
    }
  })
})
