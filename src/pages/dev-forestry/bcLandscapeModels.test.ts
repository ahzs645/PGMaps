import { describe, expect, it } from 'vitest'

import { buildBcLandscapeModels, type SmartImposterModel } from './bcLandscapeModels'
import { SPRAY_ALPHA_CUT, buildSpraySheet, sampleSpray } from '../../lib/trees/treeSprays'

describe('BC landscape, disturbance and understory models', () => {
  const models = buildBcLandscapeModels()
  const byId = new Map<string, SmartImposterModel>(models.map((m) => [m.id, m]))
  const spray = buildSpraySheet()

  it('produces 20 unique, valid procedural models covering disturbance, understory, grass and props', () => {
    expect(models).toHaveLength(20)
    expect(byId.size).toBe(models.length)
    for (const expectedId of [
      'debris',
      'stump',
      'log',
      'felled',
      'snag',
      'burntSnag',
      'mpbRedPine',
      'mpbGreyPine',
      'windthrow',
      'salal',
      'huckleberry',
      'devilsClub',
      'swordFern',
      'brackenFern',
      'fireweed',
      'sedgeGrass',
      'coniferSeedling',
      'boulder',
      'dryGrass',
      'meadowGrass',
    ]) {
      expect(byId.has(expectedId)).toBe(true)
    }
  })

  it('separates the pale end grain from the bark and flares cut stumps at the ground', () => {
    for (const id of ['log', 'stump']) {
      const m = byId.get(id)!
      expect(m.solid).toBe(true)
      expect(m.bark.some((w, i) => w < 0.3 && m.positions[3 * i + 2] === 1)).toBe(true)
      expect(m.bark.some((w) => w > 0.8)).toBe(true)
      expect(m.palette.foliage[0]).toBeGreaterThan(m.palette.bark[0])
    }
    const { positions } = byId.get('stump')!
    const radius = (height: number) =>
      Math.max(
        ...positions.flatMap((x, i) =>
          i % 3 === 0 && positions[i + 2] === height ? [Math.hypot(x, positions[i + 1])] : [],
        ),
      )
    expect(radius(0)).toBeGreaterThan(radius(1) * 1.3)
  })

  for (const model of models) {
    describe(model.id, () => {
      it('has valid SIPL metadata and finite geometry normalized to [0, 1] height', () => {
        expect(model.id).toMatch(/^\w+$/)
        expect([0, 1, 2, 3, 4]).toContain(model.kind)
        expect(model.height).toBeGreaterThan(0)
        expect(model.width).toBeGreaterThan(0)
        expect(model.cull).toBeGreaterThanOrEqual(0)
        expect(model.lodScale).toBeGreaterThan(0)
        expect([32, 64]).toContain(model.atlasResolution ?? 64)

        const vertexCount = model.positions.length / 3
        expect(vertexCount).toBeGreaterThanOrEqual(12)
        expect(model.positions.length % 3).toBe(0)
        expect(model.normals.length).toBe(model.positions.length)
        expect(model.bark.length).toBe(vertexCount)
        expect(model.indices.length).toBeGreaterThan(0)
        expect(model.indices.length % 3).toBe(0)

        let minZ = Infinity
        let maxZ = -Infinity
        let maxR = 0
        for (let i = 0; i < vertexCount; i += 1) {
          const x = model.positions[i * 3]
          const y = model.positions[i * 3 + 1]
          const z = model.positions[i * 3 + 2]
          expect(Number.isFinite(x)).toBe(true)
          expect(Number.isFinite(y)).toBe(true)
          expect(Number.isFinite(z)).toBe(true)
          minZ = Math.min(minZ, z)
          maxZ = Math.max(maxZ, z)
          maxR = Math.max(maxR, Math.hypot(x, y))

          const nx = model.normals[i * 3]
          const ny = model.normals[i * 3 + 1]
          const nz = model.normals[i * 3 + 2]
          const nLen = Math.hypot(nx, ny, nz)
          expect(nLen).toBeGreaterThan(0.95)
          expect(nLen).toBeLessThan(1.05)

          expect(model.bark[i]).toBeGreaterThanOrEqual(0)
          expect(model.bark[i]).toBeLessThanOrEqual(1)
        }
        // Foot rests near z = 0 and crown/apex reaches z = 1 (unit height).
        expect(minZ).toBeGreaterThanOrEqual(-0.08)
        expect(minZ).toBeLessThan(0.08)
        expect(maxZ).toBeGreaterThan(0.95)
        expect(maxZ).toBeLessThanOrEqual(1.02)
        // Normalized footprint stays bounded so baker's width controls physical diameter.
        expect(maxR).toBeGreaterThan(0.08)
        expect(maxR).toBeLessThan(1.5)

        for (const index of model.indices) {
          expect(Number.isInteger(index)).toBe(true)
          expect(index).toBeGreaterThanOrEqual(0)
          expect(index).toBeLessThan(vertexCount)
        }

        for (const rgb of [model.palette.foliage, model.palette.bark]) {
          expect(rgb).toHaveLength(3)
          for (const c of rgb) {
            expect(c).toBeGreaterThanOrEqual(0)
            expect(c).toBeLessThanOrEqual(1)
          }
        }
      })

      if (model.uvs) {
        it('carries valid spray-sheet UVs that sample visible foliage texels', () => {
          const vertexCount = model.positions.length / 3
          expect(model.uvs!.length).toBe(vertexCount * 2)
          let texturedVertices = 0
          let uMin = 1
          let uMax = 0
          let vMin = 1
          let vMax = 0
          for (let i = 0; i < vertexCount; i += 1) {
            const u = model.uvs![i * 2]
            const v = model.uvs![i * 2 + 1]
            if (u < 0) continue
            texturedVertices += 1
            expect(u).toBeGreaterThanOrEqual(0)
            expect(u).toBeLessThanOrEqual(1)
            expect(v).toBeGreaterThanOrEqual(0)
            expect(v).toBeLessThanOrEqual(1)
            uMin = Math.min(uMin, u)
            uMax = Math.max(uMax, u)
            vMin = Math.min(vMin, v)
            vMax = Math.max(vMax, v)
          }
          expect(texturedVertices).toBeGreaterThan(0)
          // Midpoint of UV extent sits inside a painted spray cell.
          let opaque = 0
          for (let j = 0; j < 8; j += 1) {
            for (let i = 0; i < 8; i += 1) {
              const [, cover] = sampleSpray(
                spray,
                uMin + ((i + 0.5) / 8) * (uMax - uMin),
                vMin + ((j + 0.5) / 8) * (vMax - vMin),
              )
              if (cover >= SPRAY_ALPHA_CUT) opaque += 1
            }
          }
          expect(opaque).toBeGreaterThan(4)
        })
      }
    })
  }

  it('gives fireweed lower green leaves (bark = 0) and magenta flower spikes (bark = 1)', () => {
    const fireweed = byId.get('fireweed')!
    expect(fireweed.kind).toBe(2)
    expect(fireweed.bark.some((w) => w === 0)).toBe(true)
    expect(fireweed.bark.some((w) => w === 1)).toBe(true)
    // Magenta spike has noticeably more red and blue than green.
    const [r, g, b] = fireweed.palette.bark
    expect(r).toBeGreaterThan(g * 1.8)
    expect(b).toBeGreaterThan(g * 1.4)
  })

  it('gives MPB grey pine bare wood only and MPB red pine a thinned rust-red crown', () => {
    const red = byId.get('mpbRedPine')!
    const grey = byId.get('mpbGreyPine')!
    expect(red.kind).toBe(0)
    expect(red.alphaCut).toBeGreaterThan(0.45)
    expect(red.palette.foliage[0]).toBeGreaterThan(red.palette.foliage[1] * 1.5)
    expect(grey.solid).toBe(true)
    expect(grey.uvs).toBeUndefined()
    expect(grey.bark.every((w) => w > 0.9)).toBe(true)
  })
})
