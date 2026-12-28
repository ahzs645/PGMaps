import { isBroadleaf, mulberry32, seedForCell } from './forest'
import type { ScenePackage } from '@/lib/engines/scenePackage'
import { metersPerDegree } from './visibility'

function noise(x: number, y: number, salt: number) {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const u = smooth(x - i)
  const v = smooth(y - j)
  const sample = (a: number, b: number) => mulberry32(seedForCell(a, b, salt))()
  return (
    (1 - v) * ((1 - u) * sample(i, j) + u * sample(i + 1, j)) +
    v * ((1 - u) * sample(i, j + 1) + u * sample(i + 1, j + 1))
  )
}

/**
 * A visual hypothesis for a fixed photo export. Group deciduous trees within the original
 * inventory polygons. Swap whole tree descriptions between existing sites in the same
 * sampling band and form so each stand keeps its composition, expansion and crown areas.
 * Leave measurements, site ids, ground, openings, imports and the input table alone.
 * The ranking depends on the set of stems in the export. Use the same result throughout
 * a camera move. Do not run this per streamed tile or independently after a harvest.
 */
export function clusterPhotoTrees(
  { trees, origin }: Pick<ScenePackage, 'trees' | 'origin'>,
  standAt: (lng: number, lat: number) => number,
  // Optional per-site preference for deciduous foliage in a single matched view.
  autumnPreference?: (east: number, north: number, elevation: number, height: number) => number,
): ScenePackage['trees'] {
  const { ids, data, fields, species } = trees
  const stride = fields.length
  const source = fields.indexOf('source')
  const form = fields.indexOf('form')
  const expansion = fields.indexOf('expansion')
  const diameter = fields.indexOf('dbhCm')
  if (!ids || Math.min(source, form, expansion, diameter) < 0 || fields.slice(0, 4).join() !== 'x,y,z,species') {
    return trees
  }

  const scale = metersPerDegree(origin.lat)
  const groups = new Map<string, { row: number; score: number; deciduous: boolean }[]>()
  for (let i = 0; i < trees.count; i++) {
    const row = i * stride
    const id = ids[i]
    if (data[row + source] !== 1 || data[row + diameter] > 0 || !id?.startsWith('g:')) continue
    const x = data[row]
    const y = data[row + 1]
    const stand = standAt(origin.lng + x / scale.lng, origin.lat + y / scale.lat)
    if (stand < 0) continue
    const band = id.split(':')[2]
    const key = [stand, band, data[row + expansion], data[row + form]].join('/')
    let slots = groups.get(key)
    if (!slots) {
      slots = []
      groups.set(key, slots)
    }
    const name = species[data[row + 3]]
    // Long patches broken by smaller groups and occasional isolated trees.
    const e = origin.lng * scale.lng + x
    const n = origin.lat * scale.lat + y
    const pattern = noise(e / 54, n / 54, 1283) + 0.54 * noise(e / 17, n / 17, 4921) + 0.24 * noise(e / 3, n / 3, 8191)
    // Keep the same relative ordering outside the photo. Take site heights from
    // the original export before grouping any stand.
    const score = autumnPreference
      ? 0.56 * pattern + 1.65 * autumnPreference(x, y, data[row + 2], data[row + 4])
      : pattern
    slots.push({ row, score, deciduous: isBroadleaf(name) || name === 'westernLarch' })
  }

  const result = data.slice()
  for (const slots of groups.values()) {
    const n = slots.reduce((sum, slot) => sum + Number(slot.deciduous), 0)
    if (n === 0 || n === slots.length) continue
    slots.sort((a, b) => b.score - a.score || data[a.row] - data[b.row] || data[a.row + 1] - data[b.row + 1])
    let j = slots.length - 1
    for (let i = 0; i < n; i++) {
      if (slots[i].deciduous) continue
      while (!slots[j].deciduous) j--
      const a = slots[i].row
      const b = slots[j--].row
      for (let k = 3; k < stride; k++) {
        result[a + k] = data[b + k]
        result[b + k] = data[a + k]
      }
    }
  }
  return { ...trees, data: result }
}
