import { shapesGpx, type FieldShape } from '@/lib/forestry/shapesGpx'
import { validRoadWidth } from '@/lib/forestry/planRoad'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import type { Surface, Path } from '@pgmaps/geo-toolkit/editing'
import { featureName, toFeatures } from '../dev-forestry/shapeImport'
import { addBlocks, ha, issueText, newBlock, replace, validate, type Project, type Problem, type Block } from './model'
import { onMap, projected, locationOf } from './projection'

export type Role = 'blocks' | 'lines' | 'references' | 'units'
export const draftSchema = 'pgmaps-cutblocks-v1'
export function draft(project: Project) {
  return JSON.stringify({ schema: draftSchema, crs: 'EPSG:3005', project })
}

function distinct(ids: string[]) {
  if (ids.some((id) => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length)
    throw Error('Missing or duplicate feature ID.')
}
function check(geometry: Surface | Path, line = false) {
  if (!geometry || !(line ? ['LineString', 'MultiLineString'] : ['Polygon', 'MultiPolygon']).includes(geometry.type))
    throw Error('Unexpected shape type.')
  onMap(geometry)
}
export function restore(text: string): Project {
  const { schema, crs, project: p } = JSON.parse(text) as { schema: string; crs: string; project: Project }
  if (
    schema !== draftSchema ||
    crs !== 'EPSG:3005' ||
    !Array.isArray(p?.blocks) ||
    !Array.isArray(p.lines) ||
    !Array.isArray(p.references)
  )
    throw Error('Choose a cutblock project file.')
  distinct(p.blocks.map((b) => b.id))
  if (p.blocks.length && !p.blocks.some((b) => b.id === p.active)) throw Error('Unknown active block.')
  distinct(p.lines.map((l) => l.id))
  distinct(p.references.map((r) => r.id))
  if (!Array.isArray(p.compare) || p.compare.some((id) => !p.references.some((r) => r.id === id)))
    throw Error('Invalid comparison layers.')
  for (const l of p.lines) {
    if (typeof l.temporary !== 'boolean' || (l.width !== undefined && !validRoadWidth(l.width)))
      throw Error('Invalid line record.')
    check(l.geometry, true)
  }
  for (const r of p.references) check(r.geometry)
  for (const b of p.blocks) {
    if (
      typeof b.source !== 'string' ||
      typeof b.shapeRecord !== 'boolean' ||
      (b.geometry && !b.shapeRecord) ||
      (b.recordedHa !== null && (!Number.isFinite(b.recordedHa) || b.recordedHa < 0)) ||
      !Array.isArray(b.units) ||
      (!b.geometry && b.units.length) ||
      (b.plan !== undefined && (typeof b.plan?.project !== 'string' || typeof b.plan.block !== 'string'))
    )
      throw Error('Invalid block record.')
    if (b.geometry) {
      check(b.geometry)
      b.recordedHa = ha(b.geometry)
    }
    distinct(b.units.map((u) => u.id))
    for (const u of b.units) {
      if (typeof u.code !== 'string') throw Error('Invalid unit code.')
      check(u.geometry)
    }
    if (b.recipe) {
      const { distance, roadIds, exclusions } = b.recipe
      if (
        !b.units.length ||
        !Number.isFinite(distance) ||
        distance <= 0 ||
        !Array.isArray(roadIds) ||
        !roadIds.length ||
        roadIds.some((id) => !p.lines.some((l) => !l.temporary && l.id === id)) ||
        !Array.isArray(exclusions) ||
        exclusions.some((id) => !p.references.some((r) => r.id === id))
      )
        throw Error('Invalid buffer settings.')
      distinct(roadIds)
      distinct(exclusions)
    }
  }
  return p
}

export async function readFeatures(file: File) {
  if (file.size > 30 * 1024 * 1024) throw Error('Use a planning file smaller than 30 MB.')
  if (file.name.toLowerCase().endsWith('.zip')) return (await import('shpjs')).default(await file.arrayBuffer())
  return JSON.parse(await file.text())
}

export function importFeatures(project: Project, raw: unknown, role: Role, source: string) {
  const features = toFeatures(raw)
  const roadProject = features.some((f) => f.properties?.kind === 'alignment')
  const blocks: Block[] = [],
    lines = [...project.lines],
    references = [...project.references]
  const active = project.blocks.find((b) => b.id === project.active)
  const units: Block['units'] = []
  let used = 0
  for (const [index, f] of features.entries()) {
    const g = f.geometry,
      p = f.properties ?? {}
    if (!g) continue
    const id = featureName(p, index, role === 'lines' ? 'Line' : 'Block')
    if (role === 'lines' && (g.type === 'LineString' || g.type === 'MultiLineString')) {
      if (roadProject && p.kind !== 'alignment') continue
      let label = p.alignment_id ? String(p.name ?? id) + ' · ' + String(p.alignment_id) : id
      const base = label
      let i = 2
      while (lines.some((l) => l.id === label)) label = base + ' (' + i++ + ')'
      lines.push({ id: label, geometry: projected(g), temporary: false })
    } else if (role !== 'lines' && (g.type === 'Polygon' || g.type === 'MultiPolygon')) {
      const geometry = projected(g)
      if (role === 'blocks') {
        if (p.SU_ID != null) throw Error('Import standards units separately from block polygons.')
        blocks.push(newBlock(id, geometry, source))
      } else if (role === 'references') references.push({ id, geometry })
      else {
        if (!active?.geometry) throw Error('Select a shaped block first.')
        if (p.BLOCK_ID != null && String(p.BLOCK_ID) !== active.id) continue
        units.push({
          id: String(p.SU_ID ?? p.name ?? 'SU ' + (index + 1)),
          code: String(p.SU_CODE ?? 'OTHER'),
          geometry,
        })
      }
    } else continue
    used++
  }
  if (!used) throw Error('No matching features for this layer and active block.')
  distinct(references.map((r) => r.id))
  distinct(units.map((u) => u.id))
  let next = addBlocks({ ...project, lines, references }, blocks)
  if (units.length && active) next = replace(next, { ...active, units, recipe: undefined })
  return { project: next, used, skipped: features.length - used }
}

export function exportLayer(
  project: Project,
  kind: 'blocks' | 'units' | 'lines',
  compare: string[] = project.compare,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  if (kind === 'lines') {
    for (const line of project.lines.filter((l) => !l.temporary))
      features.push({ type: 'Feature', geometry: onMap(line.geometry), properties: { name: line.id } })
  } else {
    if (validate(project, compare).length) throw Error('Resolve boundary issues before export.')
    for (const b of project.blocks) {
      if (!b.geometry) continue
      if (kind === 'blocks')
        features.push({
          type: 'Feature',
          geometry: onMap(b.geometry),
          properties: {
            name: b.id,
            kind: 'harvest',
            harvestEvidence: { source: 'user', status: 'proposed', yearMethod: 'unknown' },
            BLOCK_ID: b.id,
            GROSS_HA: ha(b.geometry),
            ...locationOf(b.geometry),
            SOURCE: b.source,
          },
        })
      else
        for (const u of b.units)
          features.push({
            type: 'Feature',
            geometry: onMap(u.geometry),
            properties: {
              BLOCK_ID: b.id,
              SU_ID: u.id,
              SU_CODE: u.code,
              AREA_HA: ha(u.geometry),
              BUFFER_M: b.recipe?.distance,
              ROAD_IDS: b.recipe?.roadIds.join(' | '),
            },
          })
    }
  }
  if (!features.length) throw Error('No saved shapes in this layer.')
  return { type: 'FeatureCollection', features }
}
/** Every saved boundary and permanent line in one file, to carry on a GPS. */
export function exportGpx(project: Project, compare: string[] = project.compare) {
  const boundaries = project.blocks.some((b) => b.geometry) ? exportLayer(project, 'blocks', compare).features : []
  const lines = project.lines.some((l) => !l.temporary) ? exportLayer(project, 'lines').features : []
  return shapesGpx(
    [...boundaries, ...lines].map(({ geometry, properties: p }) => ({
      name: String(p?.name),
      note: p?.GROSS_HA === undefined ? undefined : `${Number(p?.GROSS_HA).toFixed(1)} ha gross`,
      geometry: geometry as FieldShape['geometry'],
    })),
    'Cutblocks',
  )
}
export function reviewTable(project: Project, issues: Problem[], compare: string[]) {
  return csvRows([
    [
      'Block',
      'Source',
      'Shape',
      'Gross ha',
      'Recorded ha',
      'Productive ha',
      'Access ha',
      'Issues',
      'Compared references',
    ],
    ...project.blocks.map((b) => [
      b.id,
      b.source,
      b.geometry ? 'Present' : b.shapeRecord ? 'Empty' : 'Removed',
      b.geometry ? ha(b.geometry) : null,
      b.recordedHa,
      ...['PROD', 'NPPERMACC'].map((code) =>
        b.units.length ? b.units.filter((u) => u.code === code).reduce((n, u) => n + ha(u.geometry), 0) : null,
      ),
      issues
        .filter((i) => (i.parent ? i.parent === b.id : i.ids.includes(b.id)))
        .map(issueText)
        .join(' | '),
      compare.join(' | ') || 'Project only',
    ]),
  ])
}
