import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { makeSolidModel } from '../powerMesh'
import type { CivicCentre, XY } from '../city/sceneData'
import { displayGrid, extent, models, type Ground } from './catalogue'
import type { Subject } from './state/web'

export const bcCredit =
  'Contains information licensed under the Open Government Licence – British Columbia. LidarBC, Province of British Columbia.'
export const canadaCredit =
  'Contains information licensed under the Open Government Licence – Canada. NRCan MRDEM-30 DTM. This product was produced using Copernicus DEM GLO-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA. All rights reserved.'
export const pgCredit = 'Contains information licensed under the Open Government License – City of Prince George.'
export const baseM = 0.025

export const elevationColours = ['#30697a', '#8ab4b4', '#b4c7bc', '#dcd5ba', '#edcb95', '#f9ead3']
const ramp = elevationColours.map((c) => new Color(c))
const gapColour = new Color(0x555d68)
const material = (color: string) => new MeshStandardMaterial({ color, roughness: 0.9 })
/** Heights in unscaled metres. This maps gap-free nodes to the same plate positions on the chart and in 3D. */
export function nodePoint(grid: Ground, column: number, row: number, z: number, vertical: number) {
  const { scale } = models[grid.site]
  return new Vector3(
    ((column - (grid.columns - 1) / 2) * grid.step) / scale,
    ((z - grid.low) * vertical) / scale + baseM,
    ((row - (grid.rows - 1) / 2) * grid.step) / scale,
  )
}

function mine({ grid, shade }: Extract<Subject, { kind: 'mine' }>, vertical: number) {
  const root = new Group()
  const { columns: w, rows: h, dm, high, low, site } = grid
  const heights = displayGrid(grid)
  const nodes: number[] = [],
    uv: number[] = [],
    colour: number[] = [],
    faces: number[] = []
  const edge: number[] = []
  const rgb = new Color()
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      const i = row * w + col
      const z = heights[i]
      const location = nodePoint(grid, col, row, z, vertical)
      nodes.push(location.x, location.y, location.z)
      uv.push((col + 0.5) / w, 1 - (row + 0.5) / h)
      const t = Math.min(ramp.length - 1, Math.max(0, ((z - low) / (high - low)) * (ramp.length - 1)))
      const k = Math.min(ramp.length - 2, Math.floor(t))
      if (dm[i] === null) rgb.copy(gapColour)
      else rgb.copy(ramp[k]).lerp(ramp[k + 1], t - k)
      colour.push(rgb.r, rgb.g, rgb.b)
      if (row && col) faces.push(i - w - 1, i - 1, i - w, i - w, i - 1, i)
    }
  const surface = new BufferGeometry()
  surface.setAttribute('position', new Float32BufferAttribute(nodes, 3))
  surface.setAttribute('color', new Float32BufferAttribute(colour, 3))
  surface.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  surface.setIndex(faces)
  surface.computeVertexNormals()
  const map = shade ? new Texture(shade) : null
  if (map) {
    map.colorSpace = SRGBColorSpace
    map.needsUpdate = true
    map.anisotropy = 4
  }
  const top = new Mesh(surface, new MeshStandardMaterial({ vertexColors: true, map, roughness: 0.96 }))
  top.name = 'Terrain'
  root.add(top)
  // Perimeter, then a closed pedestal. Its underside stays at y=0 for AR.
  for (let x = 0; x < w - 1; x++) edge.push(x)
  for (let z = 0; z < h - 1; z++) edge.push(z * w + w - 1)
  for (let x = w - 1; x > 0; x--) edge.push((h - 1) * w + x)
  for (let z = h - 1; z > 0; z--) edge.push(z * w)
  const walls: number[] = []
  for (const [i, a] of edge.entries()) {
    const b = edge[(i + 1) % edge.length],
      start = 3 * a,
      end = 3 * b
    const p = nodes.slice(start, start + 3),
      q = nodes.slice(end, end + 3)
    const r = [p[0], 0, p[2]],
      s = [q[0], 0, q[2]]
    walls.push(...p, ...q, ...s, ...p, ...s, ...r)
  }
  const wall = new BufferGeometry()
  wall.setAttribute('position', new Float32BufferAttribute(walls, 3))
  wall.computeVertexNormals()
  const skirt = new Mesh(wall, material('#52606a'))
  skirt.name = 'Pedestal'
  root.add(skirt)
  const { east, south } = extent(grid)
  const { scale } = models[site]
  const bottom = new Mesh(new PlaneGeometry(east / scale, south / scale), material('#293a49'))
  bottom.rotation.x = Math.PI / 2
  bottom.name = 'Underside'
  root.add(bottom)
  root.userData = {
    groundMetres: [east, south],
    originUTM: [grid.west, grid.north],
    epsg: grid.epsg,
    gridIntervalM: grid.step,
    surveyYear: site === 'fording' ? null : grid.survey,
    ...(site === 'fording' ? { sheetYear: grid.survey, flightDate: 'Unconfirmed, 2015–2017 project' } : {}),
    sourceFiles: grid.tiles,
    elevationsM: [low, high],
    credit: grid.survey ? bcCredit : canadaCredit,
    pedestalM: baseM,
    scope:
      'Display crop only. Slate grey bridges gaps without recorded elevation. Height readings exclude these patches.',
  }
  return root
}

export const cityCentre: XY = [0, 182]
export const district = [840, 660] as const
const local = ([x, z]: XY): XY => [x - cityCentre[0], z - cityCentre[1]]
const fits = (point: XY) => local(point).every((n, i) => Math.abs(n) < district[i] / 2)
const shapePoints = (ring: XY[]) =>
  ring.map((point) => {
    const [east, south] = local(point)
    return new Vector2(east, -south)
  })

function blocks(data: CivicCentre) {
  const root = new Group()
  const { scale } = models.downtown
  const [width, depth] = district
  const block = new Mesh(new BoxGeometry(width / scale, baseM, depth / scale), material('#324b57'))
  block.position.y = baseM / 2
  block.name = 'Base'
  root.add(block)
  const canvas = document.createElement('canvas')
  canvas.width = width * 2
  canvas.height = depth * 2
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  ctx.translate(width / 2 - cityCentre[0], depth / 2 - cityCentre[1])
  ctx.fillStyle = '#244150'
  ctx.fillRect(cityCentre[0] - width / 2, cityCentre[1] - depth / 2, width, depth)
  function path(points: XY[]) {
    points.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)))
  }
  for (const park of data.parks) {
    ctx.beginPath()
    for (const ring of park.rings) path(ring)
    ctx.fillStyle = '#549d83'
    ctx.fill('evenodd')
  }
  for (const road of data.roads) {
    ctx.beginPath()
    path(road.path)
    ctx.lineWidth = road.kind === 'street' ? 9 : 3
    ctx.lineCap = 'round'
    ctx.strokeStyle = road.kind === 'street' ? '#77939b' : '#b69f7b'
    ctx.stroke()
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  const floor = new Mesh(
    new PlaneGeometry(width / scale, depth / scale),
    new MeshStandardMaterial({ map, roughness: 1 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = baseM + 0.00005
  floor.name = 'Streets and parks'
  root.add(floor)
  const buildings: BufferGeometry[] = []
  let unknown = 0
  for (const b of data.buildings) {
    if (!b.rings.every((r) => r.every(fits))) continue
    if (!b.height) {
      unknown++
      continue
    }
    const shape = new Shape(shapePoints(b.rings[0]))
    for (const hole of b.rings.slice(1)) shape.holes.push(new Path(shapePoints(hole)))
    const shape3d = new ExtrudeGeometry(shape, { depth: b.height, bevelEnabled: false })
    shape3d
      .rotateX(-Math.PI / 2)
      .scale(1 / scale, 1 / scale, 1 / scale)
      .translate(0, baseM, 0)
    const tint = new Color(b.id === 148053 ? '#ffb152' : b.height > 15 ? '#77dbd0' : '#c1d8e1')
    const colours = Array.from({ length: shape3d.attributes.position.count }, () => tint.toArray()).flat()
    shape3d.setAttribute('color', new Float32BufferAttribute(colours, 3))
    buildings.push(shape3d)
  }
  const city = new Mesh(mergeGeometries(buildings), new MeshStandardMaterial({ vertexColors: true, roughness: 0.84 }))
  city.name = 'Downtown buildings'
  for (const geometry of buildings) geometry.dispose()
  root.add(city)
  root.userData = {
    groundMetres: district,
    buildings: buildings.length,
    withoutHeight: unknown,
    credit: pgCredit,
    sourceDate: data.asOf,
    pedestalM: baseM,
    scope:
      'Footprints with recorded heights, on a level base. City Hall is amber. Roads and park colours are illustrative.',
  }
  return root
}

function structure({ plan, id, source, scan, credit, ground }: Extract<Subject, { kind: 'power' }>) {
  const root = makeSolidModel(plan, id === 'span' ? 2 : 1)
  // One end is 27 m lower than the other. Rest both frames on the measured
  // longitudinal section, extended flat across the table for display only.
  if (plan.span != null && plan.rise != null) {
    const profile = new Shape()
    const floor = Math.min(...ground) - plan.origin[2] - 10
    profile.moveTo(-10, floor)
    profile.lineTo(-10, 0)
    profile.lineTo(2, 0)
    for (let i = 1; i < ground.length - 1; i++) {
      profile.lineTo((plan.span * i) / (ground.length - 1), ground[i] - plan.origin[2])
    }
    profile.lineTo(plan.span - 2, plan.rise)
    profile.lineTo(plan.span + 10, plan.rise)
    profile.lineTo(plan.span + 10, floor)
    profile.closePath()
    const geometry = new ExtrudeGeometry(profile, { depth: 52, bevelEnabled: false })
    geometry.translate(0, 0, -26).rotateY(Math.PI / 2)
    const groundMesh = new Mesh(geometry, material('#487f78'))
    groundMesh.name = 'Ground section'
    groundMesh.userData = {
      elevationsM: ground,
      scope: 'Centreline survey with illustrative width and level end pads.',
    }
    root.add(groundMesh)
  }
  const bounds = new Box3().setFromObject(root)
  const centre = bounds.getCenter(new Vector3())
  const ratio = 1 / models[id].scale
  root.scale.setScalar(ratio)
  root.position.set(-centre.x * ratio, -bounds.min.y * ratio, -centre.z * ratio)
  root.userData = {
    ...root.userData,
    credit: credit + ' · ' + bcCredit,
    source,
    scan,
    scope:
      'LiDAR-fitted support heights and centreline. Thickness and hardware are illustrative. Metadata distances are in ground metres.',
  }
  return root
}

/** Keep placement, export and desktop preview identical. Overlay markers are separate. */
export function makePlate(subject: Subject, vertical: number) {
  const root =
    subject.kind === 'mine'
      ? mine(subject, vertical)
      : subject.kind === 'city'
        ? blocks(subject.data)
        : structure(subject)
  const { scale, name } = models[subject.id]
  root.name = name
  root.userData = { ...root.userData, groundScale: scale, verticalMultiplier: vertical, units: 'metres' }
  root.updateMatrixWorld(true)
  const dimensions = new Box3().setFromObject(root).getSize(new Vector3())
  return { root, dimensions, subject, vertical }
}
export type Plate = ReturnType<typeof makePlate>

export function releasePlate({ root }: Plate) {
  root.traverse((mesh) => {
    if (mesh instanceof Mesh) {
      mesh.geometry.dispose()
      mesh.material.map?.dispose()
      mesh.material.dispose()
    }
  })
}
