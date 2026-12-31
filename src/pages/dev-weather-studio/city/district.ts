import * as T from 'three'
import { CITY_N, CITY_SPAN, type CityGrid, type CitySite } from './types'
import { cityBase, fieldSurface, surfaceKey } from './surface'
import { rainIndex, type CityFrame } from './scenario'

export function cityGround(site: CitySite, grid: CityGrid, datum: number) {
  const geo = new T.PlaneGeometry(CITY_SPAN, CITY_SPAN, CITY_N, CITY_N)
  geo.rotateX(-Math.PI / 2)
  const nodes = site.terrain.elevation
  for (let i = 0; i < nodes.length; i++) geo.attributes.position.setY(i, nodes[i] - datum)
  geo.computeVertexNormals()
  const map = new T.CanvasTexture(cityBase(site, false))
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const surface = new T.Mesh(geo, new T.MeshLambertMaterial({ map }))
  surface.receiveShadow = true
  const flood = geo.clone()
  const film = new T.CanvasTexture(document.createElement('canvas'))
  film.colorSpace = T.SRGBColorSpace
  film.generateMipmaps = false
  film.minFilter = film.magFilter = T.NearestFilter
  const overlay = new T.Mesh(
    flood,
    new T.MeshBasicMaterial({
      map: film,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
  )
  overlay.renderOrder = 1
  let night = false
  let lastKey = ''
  let previous: CityFrame['simulation'] | undefined
  const border: number[] = []
  const floor = Math.min(...nodes) - datum - 17
  function edge(i: number) {
    const u = geo.attributes.position
    return [u.getX(i), u.getY(i), u.getZ(i)]
  }
  const stride = CITY_N + 1
  const last = nodes.length - 1
  const rim: number[] = []
  for (let i = 0; i < CITY_N; i++) rim.push(i)
  for (let i = 0; i < CITY_N; i++) rim.push(i * stride + CITY_N)
  for (let i = 0; i < CITY_N; i++) rim.push(last - i)
  for (let i = 0; i < CITY_N; i++) rim.push((CITY_N - i) * stride)

  for (let j = 0; j < rim.length; j++) {
    const a = edge(rim[j]),
      b = edge(rim[(j + 1) % rim.length])
    border.push(...a, ...b, a[0], floor, a[2], ...b, b[0], floor, b[2], a[0], floor, a[2])
  }
  const sides = new T.BufferGeometry()
  sides.setAttribute('position', new T.Float32BufferAttribute(border, 3))
  sides.computeVertexNormals()
  const skirt = new T.Mesh(sides, new T.MeshLambertMaterial({ color: 0x344861, side: T.DoubleSide }))
  const seam = new T.LineLoop(
    new T.BufferGeometry().setFromPoints(rim.map((i) => new T.Vector3(...edge(i)))),
    new T.LineBasicMaterial({ color: 0x74aabb }),
  )
  const group = new T.Group()
  group.add(surface, skirt, seam)
  function update(frame: CityFrame) {
    if (night !== frame.night) {
      night = frame.night
      map.image = cityBase(site, night)
      map.needsUpdate = true
    }
    overlay.visible = frame.showField
    const key = surfaceKey(frame)
    if (key === lastKey && frame.simulation === previous) return
    previous = frame.simulation
    lastKey = key
    if (!overlay.visible) return
    film.image = fieldSurface(grid, frame)
    film.needsUpdate = true
    // Centre samples define cell colours. Average adjacent depths only
    // for the draped mesh, adding 5 cm of clearance to avoid Z fighting.
    const z = frame.simulation.mode === 'rain' ? frame.simulation.frames[rainIndex(frame.time)].depth : null
    for (let i = 0; i < nodes.length; i++) {
      const x = i % stride,
        y = Math.floor(i / stride)
      let h = 0,
        count = 0
      if (z)
        for (let row = Math.max(0, y - 1); row <= Math.min(CITY_N - 1, y); row++) {
          for (let col = Math.max(0, x - 1); col <= Math.min(CITY_N - 1, x); col++) {
            h += z[row * CITY_N + col]
            count++
          }
        }
      flood.attributes.position.setY(i, nodes[i] - datum + 0.05 + (count ? (h * 0.001) / count : 0))
    }
    flood.attributes.position.needsUpdate = true
  }
  return {
    group,
    overlay,
    surface,
    update,
    dispose() {
      for (const object of [surface, skirt, overlay, seam]) {
        object.material.dispose()
        object.geometry.dispose()
      }
      map.dispose()
      film.dispose()
    },
  }
}
