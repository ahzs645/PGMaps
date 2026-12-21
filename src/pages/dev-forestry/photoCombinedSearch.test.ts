import { describe, expect, it, vi } from 'vitest'

import { comparePhotoCameras } from './photoCombinedSearch'
import { photoCameraCues } from './photoWorkClient'

vi.mock('./photoWorkClient', () => ({ photoCameraCues: vi.fn() }))

// Only the first skyline candidate has column counts. Both directions can fit a flat horizon.
function compare(settled: boolean, appearance: (bearing: number) => number | null) {
  const current = { lng: 0, lat: 0, altitudeMeters: 500, bearing: 70, pitch: -20, roll: 0, hfov: 55 }
  vi.mocked(photoCameraCues).mockImplementation(async ({ pose }) => ({
    appearance: appearance(pose.bearing),
    depth: { width: 1, height: 1, inverse: new Float32Array([1]) },
  }))
  return comparePhotoCameras({
    settings: { useSkyline: true, depthModel: null },
    current,
    options: [
      {
        id: 'winner',
        kind: 'winner',
        label: 'First',
        pose: current,
        evidence: { settled, skyColumns: 150, skySpanShare: 0.85, agreeShare: 0.98 },
        warnings: [],
      },
      {
        id: 'runner-up',
        kind: 'runner-up',
        label: 'Second',
        pose: { ...current, bearing: 230 },
        evidence: { settled: false },
        warnings: [],
      },
    ],
    overlapP90: null,
    photoWidth: 100,
    eyeHeightMeters: 1.7,
    terrain: { elevationAt: () => 0 },
    terrainSpec: { layers: [] },
    pixels: { key: 'photo', value: { width: 1, height: 1, data: new Uint8ClampedArray(4) } },
    imagery: { key: 'tiles', value: [] },
    signal: new AbortController().signal,
    onProgress: () => {},
  })
}

describe('comparing cameras against the ground', () => {
  it('keeps both ambiguous headings and lets the ground favour the runner-up', async () => {
    const result = await compare(false, (bearing) => (bearing === 230 ? 0.35 : bearing === 70 ? -0.1 : null))
    expect(result.candidates.map((candidate) => candidate.rowId)).toEqual(['runner-up', 'winner'])
    expect(result.candidates.every(({ cues }) => cues.skyline == null)).toBe(true)
    expect(result.ground?.bearing).toBe(230)
  })

  it('leaves a ground tie open even when most skyline columns agree', async () => {
    const result = await compare(false, (bearing) => (bearing === 70 || bearing === 230 ? 0.1 : null))
    expect(result.undecided).toEqual({ from: 70, to: 230 })
    expect(result.ground).toBeNull()
  })

  it('keeps a settled skyline in the combined score without calling it ground support', async () => {
    const result = await compare(true, (bearing) => (bearing === 230 ? 0.35 : -0.1))
    expect(result.candidates[0]).toMatchObject({ rowId: 'winner', cues: { skyline: 0.98 } })
    expect(result.ground).toBeNull()
  })
})
