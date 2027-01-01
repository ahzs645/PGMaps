import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  Sphere,
  Vector3,
  type Camera,
  type LineSegments,
  type Material,
} from 'three'

type Drawn = Mesh | LineSegments

/** Metres along the side of a tile. The centre of `sheets.ts` is a whole number of them. */
const TILE = 1000

/** Draws a large mesh of the city as square tiles, each left out when it is off the screen. The mesh itself keeps its
 * place in the scene, its switches and its whole geometry, which picking and shadows read, and is not drawn. The
 * tiles share its vertices. `material` chooses one for each tile by its middle. */
export function drawInTiles(whole: Drawn, corners: 2 | 3, material?: (east: number, south: number) => Material) {
  const { geometry } = whole
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()!.array
  /** The tile of the piece that starts at `i`, by its middle: a cell of the ground on an edge falls on the right side. */
  const tileOf = (i: number, axis: 0 | 2) => {
    let sum = 0
    for (let k = 0; k < corners; k++) sum += position.getComponent(index[i + k], axis)
    return Math.floor(sum / corners / TILE)
  }
  // Counted first, so each tile's index is written once, straight into the array that is drawn.
  const bins = new Map<string, { at: [number, number]; count: number; index: Uint32Array }>()
  for (let i = 0; i < index.length; i += corners) {
    const [east, south] = [tileOf(i, 0), tileOf(i, 2)]
    const key = east + ',' + south
    let bin = bins.get(key)
    if (!bin) {
      bins.set(key, (bin = { at: [(east + 0.5) * TILE, (south + 0.5) * TILE], count: 0, index: new Uint32Array() }))
    }
    bin.count += corners
  }
  for (const bin of bins.values()) {
    bin.index = new Uint32Array(bin.count)
    bin.count = 0
  }
  for (let i = 0; i < index.length; i += corners) {
    const bin = bins.get(tileOf(i, 0) + ',' + tileOf(i, 2))!
    for (let k = 0; k < corners; k++) bin.index[bin.count++] = index[i + k]
  }
  const point = new Vector3()
  const tiles = [...bins.values()].map((bin) => {
    const part = new BufferGeometry()
    for (const name of Object.keys(geometry.attributes)) part.setAttribute(name, geometry.getAttribute(name))
    part.setIndex(new BufferAttribute(bin.index, 1))
    const low = new Vector3(Infinity, Infinity, Infinity),
      high = low.clone().negate()
    for (const vertex of bin.index) {
      point.fromBufferAttribute(position, vertex)
      low.min(point)
      high.max(point)
    }
    part.boundingSphere = new Sphere(low.clone().add(high).divideScalar(2), low.distanceTo(high) / 2)
    const tile = new (whole.constructor as typeof Mesh)(part, material?.(...bin.at) ?? whole.material)
    tile.renderOrder = whole.renderOrder
    return tile
  })
  whole.layers.disableAll()
  whole.add(...tiles)
  geometry.addEventListener('dispose', () => tiles.forEach((tile) => tile.geometry.dispose()))
}

/** Leaves out the tiles that lie wholly past the distance where the city has faded into the hills. */
export function hidePastHorizon(wholes: Iterable<Drawn>, camera: Camera, end: number) {
  const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld)
  const ahead = camera.getWorldDirection(new Vector3())
  const centre = new Vector3()
  for (const whole of wholes)
    for (const tile of whole.children as Drawn[]) {
      const { center, radius } = tile.geometry.boundingSphere!
      tile.visible = centre.copy(center).sub(eye).dot(ahead) - radius < end
    }
}
