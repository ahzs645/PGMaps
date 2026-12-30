import { describe, it, expect } from 'vitest'
import { BufferGeometry, Float32BufferAttribute, Mesh, PerspectiveCamera, Vector3 } from 'three'
import { DEFAULT_VIEW, type View } from './cityModel'
import { ribbonPicking } from './ribbonPicking'
import type { XY } from './sceneData'

const camera = new PerspectiveCamera(64, 1, 0.5, 5000)
camera.position.set(0, 80, 500)
camera.lookAt(0, 0, 0)
camera.updateMatrixWorld()
const pixel = (x: number, y: number, z: number): XY => {
  const v = new Vector3(x, y, z).project(camera)
  return [500 * (1 + v.x), 500 * (1 - v.y)]
}
function picker(a: number[], b: number[], year: number | null = null) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([...a, ...a, ...b, ...b], 3))
  const info = [0, 0, 73, year ?? 0]
  geometry.setAttribute('info', new Float32BufferAttribute([...info, ...info, ...info, ...info], 4))
  const pick = ribbonPicking([{ kind: 'storm', mesh: new Mesh(geometry) }])
  return (p: XY, lens: XY = [0, 0], view: View = DEFAULT_VIEW) => pick(camera, 1000, 1000, 510, p, view, lens, 5)
}

describe('Network selection on projected ribbons', () => {
  it.each(['lens', 'overview'] as const)(
    'honours the inclusive installation year and retains unknown dates in %s',
    (mode) => {
      const a = [-30, -24, 0],
        b = [30, -24, 0]
      const at = pixel(0, -24, 0)
      const known = picker(a, b, 1987),
        unknown = picker(a, b)
      const view = { ...DEFAULT_VIEW, mode, installed: 1986 }
      expect(known(at, [0, 0], view)).toBe(-1)
      expect(known(at, [0, 0], { ...view, installed: 1987 })).toBe(73)
      expect(known(at, [0, 0], { ...view, installed: null })).toBe(73)
      expect(unknown(at, [0, 0], view)).toBe(73)
      expect(unknown(at, [0, 0], { ...view, shown: { ...view.shown, storm: false } })).toBe(-1)
    },
  )
  it('finds a steep diagonal across the aperture when both ends are outside', () => {
    const pick = picker([-570, -160, -440], [560, 60, 340])
    const at = pixel(-5, -50, -50)
    expect(pick(at)).toBe(73)
    expect(pick(at, [1000, 500])).toBe(-1)
    expect(pick(at, [1000, 500], { ...DEFAULT_VIEW, mode: 'overview' })).toBe(73)
    expect(pick(at, [0, 0], { ...DEFAULT_VIEW, mode: 'surface' })).toBe(-1)
    expect(pick(at, [0, 0], { ...DEFAULT_VIEW, shown: { ...DEFAULT_VIEW.shown, storm: false } })).toBe(-1)
  })
  it('clips at the near plane, the lens rim and the distance fade', () => {
    const at = pixel(0, -12, 0)
    expect(picker([-30, -12, 0], [30, -12, 0])(at, [0, 479])).toBe(-1)
    expect(picker([-30, -12, 0], [30, -12, 0])(at, [0, 450])).toBe(73)
    expect(picker([-50, 172, 1000], [50, 172, 1000])(at, [0, 1000])).toBe(-1)
    expect(picker([-50, -380, -2000], [50, -380, -2000])(at, [0, -2000])).toBe(-1)
    expect(picker([0, -12, 0], [0, 80, 650])(at)).toBe(73)
  })
  it('rejects a main discarded only by the combined rim and horizon fades', () => {
    const view: View = { ...DEFAULT_VIEW, radius: 200, locked: [195, -900] }
    const pick = picker([-1, -24, -900], [1, -24, -900])
    const at = pixel(0, -24, -900)
    // At about 1,399 m depth, both factors exceed .015 but their product is below .005.
    expect(pick(at, view.locked!, view)).toBe(-1)
    expect(pick(at, [140, -900], view)).toBe(73)
    expect(pick(at, view.locked!, { ...view, mode: 'overview' })).toBe(73)
    const closer = picker([-1, -24, 0], [1, -24, 0])
    expect(closer(pixel(0, -24, 0), [195, 0], view)).toBe(73)
  })
})
