/**
 * The generated tree (`tree/`, `scripts/fuel-typing/bcwft_to_ts.py`) keeps every return of
 * `bcwft2018.py`'s `decisionTree`: 435 of them, each on its own Python line.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FBP_FUEL_TYPES } from './fbpFuelTypes'

const dir = new URL('./tree/', import.meta.url)
const rules = readdirSync(dir)
  .filter((f) => f.endsWith('.ts'))
  .flatMap((f) => [...readFileSync(new URL(f, dir), 'utf8').matchAll(/return rule\((\d+), '([^']+)'/g)])

describe('generated decision tree', () => {
  it('keeps all 435 returns of the Python, each with its own line number', () => {
    expect(rules).toHaveLength(435)
    expect(new Set(rules.map((r) => r[1])).size).toBe(435)
  })

  it('returns only FBP fuel types the legend knows, N, W, or the tool’s error codes', () => {
    const known = new Set(FBP_FUEL_TYPES.map((t) => t.code))
    const unknown = rules.map((r) => r[2]).filter((t) => !known.has(t) && !t.endsWith('-ERROR'))
    expect(unknown).toEqual([])
  })
})
