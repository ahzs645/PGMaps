// Offline input for prepare-exterior.py. Use the local Reviter reader on the
// authoring RVT. Neither that reader nor the source model is part of the site.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const [, , file, reader] = process.argv
const bytes = new Uint8Array(readFileSync(file))
if (
  createHash('sha256').update(bytes).digest('hex') !==
  '8c294549ee667ed7aba38f1f4f3a53514dae7544af97f0157ee8187dd8702178'
)
  throw Error('Recheck the UNBC model registration, landings and exterior runs before changing the RVT pin.')
const { convertRvtBytes } = await import(pathToFileURL(resolve(reader)).href)
const model = convertRvtBytes(bytes, basename(file), {})
if (!model.ok) throw Error(model.error)

// The visitor and Reviter use the same project rotation and origin. Undo
// any recentering by the reader before converting Z-up feet to millimetres.
const c = Math.cos(0.2832500807584849)
const s = Math.sin(0.2832500807584849)
const projectX = 1.5131448815317867
const projectY = -287.29482336869
const ox = model.origin.x + projectX
const oy = model.origin.y + projectY
const mm = (ft) => Math.round(ft * 304.8)
const groups = new Map()
const reference = { doors: [], windows: [], parkingGlass: [] }
// The offline photo compiler needs instance ids to group several lines
// into one observation. Only openings on the public shell survive its cut.
// Building 03 loading bay. The two T-shaped openings have narrower visible
// stems than the continuous curtain panels in the RVT. These are approximate
// exposed spans in project mm, not changes to the underlying wall or rooms.
// Keep the transoms aligned and preserve the original spans for comparison.
const exposedGlass = new Map([
  [2406552, [131400, 640, 4700]],
  [2406564, [131400, 640]],
  [2344728, [131400, 1400]],
  [2344756, [131400, 1400]],
  [2406690, [129100, 640, 4700]],
  [2406694, [129100, 640]],
  // The upper opening has a 50 mm centre mullion.
  [2404644, [128737.5, 675]],
  [2404650, [128737.5, 675]],
  [2404648, [129462.5, 675]],
  [2404651, [129462.5, 675]],
])
const photo = { openings: [], revit: [], railings: {}, roofs: {} }
const terraceGuards = new Set(process.argv.slice(4))
// Building 07. The tiered seating uses the same Revit category as stairs.
const seating = new Set([1801503, 1808234])
const floorParts = new Map([
  [1840413, 'landing'],
  [1726620, 'bay'],
  [1759381, 'gallery'],
  [400238, 'theatreFloor'],
])
// Exposed flights, the curved 07 balcony and the 09 return stair.
const guards = new Set([
  1833657, 1842055, 1834603, 1834931, 1844062, 1844066, 1844902, 1845069, 1824743, 1727708, 1727712, 1728038, 1729139,
  1729143, 1523117, 1523177,
])
const outdoor = new Map([
  [1842441, 'straight'],
  [1844215, 'turn'],
  [1821222, 'library'],
  [1460781, 'circular'],
  [1728666, 'balconyNorth'],
  [1727073, 'balconySouth'],
  [1523100, 'returnLower'],
  [1523104, 'returnUpper'],
  [1523106, 'returnLanding'],
  [1523152, 'returnTop'],
])
for (const { elementId, categoryName, orientedBox } of model.elementBounds) {
  if (categoryName === 'Floors') groups.set(elementId, floorParts.get(elementId) ?? 'slabs')
  if (categoryName === 'Stairs Railing') groups.set(elementId, guards.has(elementId) ? 'guards' : 'rail-' + elementId)
  // The short wall over the tall opening beside 03's parking-side door.
  if (categoryName === 'Walls' && elementId === 2486787) groups.set(elementId, 'lintel')
  if (orientedBox && ['Curtain Panels', 'Windows', 'Doors'].includes(categoryName)) {
    // Instance corners are in project feet, unlike the recentered mesh.
    // Keep the orientation of the opening. Axis-aligned bounds lose it.
    let corners = orientedBox.map(([u, v, h]) => {
      const x = u + projectX
      const y = v + projectY
      return [mm(x * c - y * s), mm(h), mm(-x * s - y * c)]
    })
    const span = exposedGlass.get(elementId)
    if (span) {
      const [centre, width, sill] = span
      const along = corners.map(([x, , z]) => x * s + z * c)
      const mid = (Math.min(...along) + Math.max(...along)) / 2
      photo.revit.push([elementId, 'window', corners])
      corners = corners.map(([x, h, z], i) => {
        const shift = centre + (Math.sign(along[i] - mid) * width) / 2 - along[i]
        return [Math.round(x + s * shift), Math.max(h, sill ?? h), Math.round(z + c * shift)]
      })
    }
    const [x, y, z] = corners[0]
    photo.openings.push([elementId, categoryName === 'Doors' ? 'door' : 'window', corners])
    if (x > 1000 && x < 53000 && z > 28000 && z < 87000 && y <= 4400) {
      const openings = categoryName === 'Doors' ? reference.doors : reference.windows
      openings.push(corners)
    }
    // Building 03's long parking facade and the two ends that turn away
    // from it. Bound the search along the original Revit axes.
    const u = mm(orientedBox[0][0] + projectX)
    const v = -mm(orientedBox[0][1] + projectY)
    if (elementId === 293248 && categoryName === 'Doors') reference.parkingDoor = [corners]
    if (categoryName === 'Curtain Panels' && v > 117000 && (u > 28000 || v > 183000) && u <= 39000)
      reference.parkingGlass.push(corners)
  }
  if (categoryName === 'Roofs') groups.set(elementId, elementId === 1848155 ? 'walkRoof' : 'roofs')
  if (categoryName === 'Curtain Panels') {
    groups.set(elementId, 'glass')
    // The two glazed links across the Building 10 atrium.
    if (elementId >= 1495600 && elementId <= 1502000) groups.set(elementId, 'panel-' + elementId)
  }
  // The four curtain walls around the long sloping roof beside 04.
  if (elementId >= 1846155 && elementId <= 1850466) {
    if (categoryName === 'Curtain Panels') groups.set(elementId, 'walkGlass')
    if (categoryName === 'Curtain Wall Mullions') groups.set(elementId, 'walkFrames')
  }
  if (categoryName === 'Runs' || categoryName === 'Landings')
    groups.set(elementId, seating.has(elementId) ? 'theatre-rows' : (outdoor.get(elementId) ?? 'flight-' + elementId))
}

if (photo.revit.length !== exposedGlass.size) throw Error('Recheck the loading bay curtain panels.')

for (const { source, elementIds, indices, positions } of model.meshes) {
  // Category boxes also span courtyards, stairwells and atria.
  if (source !== 'native-brep') continue
  for (let i = 0; i < elementIds.length; i++) {
    const group = groups.get(elementIds[i])
    if (!group) continue
    if (group === 'guards') guards.delete(elementIds[i])
    const triangle = []
    for (let j = 0; j < 3; j++) {
      const k = indices[3 * i + j] * 3
      const x = positions[k] + ox
      const y = positions[k + 1] + oy
      triangle.push([mm(x * c - y * s), mm(positions[k + 2] + model.origin.z), mm(-x * s - y * c)])
    }
    const [[x, h, z], [bx, bh, bz], [cx, ch, cz]] = triangle
    if (group === 'guards' || terraceGuards.has(group)) (photo.railings[elementIds[i]] ??= []).push(triangle)
    if (group === 'roofs' || group === 'walkRoof') (photo.roofs[elementIds[i]] ??= []).push(triangle)
    if (group === 'slabs' && (h < 4400 || h !== bh || h !== ch)) continue
    if (group === 'theatreFloor' && (h !== 0 || bh !== 0 || ch !== 0)) continue
    if (group === 'glass' && Math.min(h, bh, ch) < 13000 && !(x > 15000 && x < 31000 && z > 89000 && z < 98000))
      continue
    if (
      group !== 'guards' &&
      !group.startsWith('walk') &&
      !group.startsWith('return') &&
      !group.includes('-') &&
      (bx - x) * (cz - z) === (cx - x) * (bz - z)
    )
      continue
    if (!reference[group]) reference[group] = []
    reference[group].push(triangle)
  }
}
if (guards.size) throw Error(`Missing exterior railing geometry for ${[...guards].join(', ')}`)
process.stdout.write(JSON.stringify({ ...reference, photo }))
