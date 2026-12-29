import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { testRegistry, settledValue } from '@/lib/state/testing'
import {
  decodeDryland,
  drylandKey,
  drylandKeys,
  drylandNames,
  sheetSize,
  variantCount,
  type PackedBank,
} from './dryland'
import { shadedModel } from './drylandMeshes'
import { drylandPathAtom, drylandBankAtom } from './state/dryland'

const read = (file: string) => JSON.parse(gunzipSync(readFileSync(new URL(file, import.meta.url))).toString())
const source = read('./dryland.generated.json.gz') as PackedBank

describe('Dryland models', () => {
  it('matches all names and IDs to the same TreeGen revision as the forest tools', () => {
    const { revision, catalog } = read('../forestry/treegen.catalog.json.gz') as {
      revision: string
      catalog: { id: number; name: string; kind: string; botanicalName: string }[]
    }
    expect(source.revision).toBe(revision)
    expect(Object.keys(source.models).sort()).toEqual([...drylandKeys].sort())
    for (const key of drylandKeys) {
      const { name, botanicalName, id, kind, variants } = source.models[key]
      expect(drylandKey(name)).toBe(key)
      expect(name).toBe(drylandNames[key])
      expect(catalog.find((m) => m.id === id)).toMatchObject({ name, kind, botanicalName })
      expect(new Set(variants.map((v) => v.seed)).size).toBe(variantCount(key))
    }
    expect(drylandKey('toString')).toBeUndefined()
  })
  it('reads one pack through the registry and validates each detail level', async () => {
    const calls: string[] = []
    const reg = testRegistry({
      initialValues: [[drylandPathAtom, '/example.gz']],
      dataFiles: {
        json: async (path) => {
          calls.push(path)
          return source as never
        },
      },
    })
    try {
      const bank = await settledValue(reg, drylandBankAtom)
      expect(await settledValue(reg, drylandBankAtom)).toBe(bank)
      expect(calls).toEqual(['/example.gz'])
      let count = 0
      for (const key of drylandKeys)
        for (const v of bank[key].variants) {
          count++
          expect(v.simple.indices.length).toBeLessThanOrEqual(v.detail.indices.length)
          expect(v.solid.uv).toBeUndefined()
          for (const mesh of [v.detail, v.simple, v.solid]) {
            const n = mesh.leaf.length
            expect(n).toBeGreaterThan(2)
            expect(mesh.positions.length).toBe(n * 3)
            expect(mesh.colors.length).toBe(n * 3)
            expect(mesh.normals.length).toBe(n * 3)
            expect(mesh.indices.length % 3).toBe(0)
            expect(mesh.indices.every((i) => i < n)).toBe(true)
            expect(mesh.positions.every(Number.isFinite)).toBe(true)
            if (v.cutout && mesh !== v.solid) {
              expect(v.cutout.length).toBe(sheetSize ** 2 * 4)
              expect(mesh.uv?.length).toBe(n * 2)
              expect(mesh.uv?.every((x) => x >= 0 && x <= 1)).toBe(true)
            }
          }
        }
      expect(count).toBe(65)
      const pine = bank.pine.detail
      const before = pine.colors.slice()
      expect(shadedModel(pine, { snow: 0.93, ev: 1 }).colors).not.toBe(pine.colors)
      expect(pine.colors).toEqual(before)
    } finally {
      reg.dispose()
    }
  })
  it('rejects an incompatible catalogue, corrupt geometry or a missing texture', () => {
    expect(() => decodeDryland({ ...source, revision: 'older' })).toThrow(/catalogue/)
    const first = source.models.sage
    const [seed, ...rest] = first.variants
    const replace = (variant: typeof seed) => () =>
      decodeDryland({ ...source, models: { ...source.models, sage: { ...first, variants: [variant, ...rest] } } })
    expect(replace({ ...seed, cutout: undefined })).toThrow(/texture/)
    expect(replace({ ...seed, detail: { ...seed.detail, i: '////////' } })).toThrow(/mesh/)
  })
})
