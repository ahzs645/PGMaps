import {
  bufferLines,
  checkCoverage,
  clip,
  dissolve,
  invalidSurface,
  planarArea,
  subtract,
  type GeometryIssue,
  type NamedSurface,
  type Path,
  type Surface,
} from '@pgmaps/geo-toolkit/editing'

export type Line = {
  id: string
  geometry: Path
  temporary: boolean
  /** Ground the road takes, in metres across, when the plan or the road design gives it. */
  width?: number
}
export type Unit = NamedSurface & { code: string }
export type Recipe = { roadIds: string[]; distance: number; exclusions: string[] }
export type Block = {
  id: string
  source: string
  geometry: Surface | null
  shapeRecord: boolean
  recordedHa: number | null
  units: Unit[]
  recipe?: Recipe
  /** The plan block this one was opened from. A new boundary returns to it as a revision. */
  plan?: { project: string; block: string }
}
export type Project = {
  blocks: Block[]
  lines: Line[]
  references: NamedSurface[]
  compare: string[]
  active: string
}
export const emptyProject = (): Project => ({ blocks: [], lines: [], references: [], compare: [], active: '' })
export const ha = (geometry: Surface | null) => planarArea(geometry) / 10000
// Squared metres. Overlay round-off can leave sub-millimetre ribbons on re-intersection.
const EPS = 0.00001
export function newBlock(id: string, geometry: Surface | null = null, source = 'Sketch'): Block {
  if (!id.trim()) throw Error('Enter a block ID.')
  return { id: id.trim(), source, geometry, shapeRecord: true, recordedHa: geometry ? ha(geometry) : null, units: [] }
}
export function addBlocks(project: Project, added: Block[]) {
  const ids = new Set(project.blocks.map((b) => b.id))
  for (const b of added) {
    if (ids.has(b.id))
      throw Error('Duplicate block ID ' + b.id + '. Choose a unique ID or link a reference to replace its boundary.')
    ids.add(b.id)
  }
  return { ...project, blocks: [...project.blocks, ...added], active: added[0]?.id ?? project.active }
}

export type PlanSource = {
  project: string
  active: string
  blocks: { id: string; name: string; source: string; geometry: Surface }[]
  roads: { name: string; geometry: Path; width?: number }[]
}
/** Open a plan's blocks and roads beside the current work. A block opened before takes the plan's boundary. */
export function bringPlan(project: Project, plan: PlanSource): Project {
  const blocks = [...project.blocks]
  const lines = [...project.lines]
  const free = (taken: { id: string }[], name: string) => {
    let id = name.trim()
    for (let n = 2; taken.some((t) => t.id === id); n++) id = name.trim() + ' (' + n + ')'
    return id
  }
  let active = project.active
  for (const b of plan.blocks) {
    const at = blocks.findIndex((held) => held.plan?.project === plan.project && held.plan.block === b.id)
    if (at < 0) {
      const made = newBlock(free(blocks, b.name), b.geometry, b.source || 'Forestry plan')
      blocks.push({ ...made, plan: { project: plan.project, block: b.id } })
    } else if (JSON.stringify(blocks[at].geometry) !== JSON.stringify(b.geometry))
      blocks[at] = { ...reshape(blocks[at], b.geometry), units: [], recipe: undefined }
    if (b.id === plan.active) active = blocks[at < 0 ? blocks.length - 1 : at].id
  }
  for (const road of plan.roads) {
    const at = lines.findIndex((l) => JSON.stringify(l.geometry) === JSON.stringify(road.geometry))
    if (at < 0) {
      const made = { id: free(lines, road.name), geometry: road.geometry, temporary: false }
      lines.push(road.width ? { ...made, width: road.width } : made)
    } else if (road.width && lines[at].width !== road.width) {
      lines[at] = { ...lines[at], width: road.width }
      // A split made at another width no longer describes this road.
      for (const [i, b] of blocks.entries())
        if (b.recipe?.roadIds.includes(lines[at].id) && b.recipe.distance * 2 !== road.width)
          blocks[i] = { ...b, units: [], recipe: undefined }
    }
  }
  return { ...project, blocks, lines, active }
}

export function replace(project: Project, block: Block): Project {
  return { ...project, blocks: project.blocks.map((b) => (b.id === block.id ? block : b)) }
}

/** Keep existing units for review. A changed boundary must not silently erase child records. */
export function reshape(b: Block, geometry: Surface, source = b.source): Block {
  return { ...b, geometry, shapeRecord: true, recordedHa: ha(geometry), source }
}
export function clearShape(b: Block, removeRecord = false): Block {
  return {
    ...b,
    geometry: null,
    shapeRecord: !removeRecord,
    recordedHa: removeRecord ? b.recordedHa : 0,
    units: [],
    recipe: undefined,
  }
}
export function mergeBlocks(project: Project, a: Block, b: Block) {
  if (!a.geometry || !b.geometry || a.id === b.id) throw Error('Choose two different shaped blocks.')
  if (b.units.length) throw Error('Clear the second block’s units before merging.')
  return replace(
    replace(project, reshape(a, dissolve([a.geometry, b.geometry]), 'Merged ' + a.id + ' + ' + b.id)),
    clearShape(b),
  )
}
export function assignPieces(project: Project, block: Block, faces: Surface[], keep: number[], target: string) {
  const id = target.trim()
  const other = project.blocks.find((b) => b.id === id)
  if (other?.geometry || !id) throw Error('Enter a new ID or choose an unshaped record.')
  const a = faces.filter((_, i) => keep.includes(i)),
    b = faces.filter((_, i) => !keep.includes(i))
  if (!a.length || !b.length) throw Error('Assign at least one piece to each block.')
  const left = dissolve(a),
    right = dissolve(b)
  if (
    !block.geometry ||
    checkCoverage(
      [
        { id: block.id, geometry: left },
        { id, geometry: right },
      ],
      block.geometry,
      EPS,
    ).length
  )
    throw Error('Split does not exactly partition the block.')
  const next = replace(project, reshape(block, left))
  const second = reshape(other ?? newBlock(id), right, 'Split from ' + block.id)
  return other ? replace(next, second) : { ...next, blocks: [...next.blocks, second] }
}

export function buildUnits(block: Block, roads: Line[], distance: number, exclusions: NamedSurface[] = []): Block {
  const parent = block.geometry
  if (!parent) throw Error('Choose a block with a boundary.')
  const invalid = invalidSurface(parent)
  if (invalid) throw Error('Fix the block first. ' + invalid.message)
  const corridor = bufferLines(
    roads.map((r) => r.geometry),
    distance,
  )
  const access = clip(parent, corridor)
  if (!access) throw Error('The selected buffer misses this block. Select an intersecting road or change the distance.')
  const units: Unit[] = [{ id: 'NPPERMACC', code: 'NPPERMACC', geometry: access }]
  let rest = subtract(parent, corridor)
  for (const ref of exclusions) {
    const issue = invalidSurface(ref.geometry)
    if (issue) throw Error(ref.id + ' • ' + issue.message)
    const geometry = rest && clip(rest, ref.geometry)
    if (!geometry || !rest) throw Error('No remaining area for exclusion ' + ref.id + '.')
    units.push({ id: 'EX-' + ref.id, code: 'EXCLUSION', geometry })
    rest = subtract(rest, ref.geometry)
  }
  if (!rest) throw Error('No productive land remains. Reduce the buffer or exclusions.')
  units.push({ id: 'PROD', code: 'PROD', geometry: rest })
  const problems = checkCoverage(units, parent, EPS)
  if (problems.length) throw Error('Coverage check failed. ' + problems.map((i) => i.kind).join(', '))
  return {
    ...block,
    units,
    recipe: { distance, roadIds: roads.map((r) => r.id), exclusions: exclusions.map((r) => r.id) },
  }
}

/** The split of a block in one line, for its saved check. */
export function unitsSummary(b: Block): string {
  const gross = ha(b.geometry)
  const sum = (codes: string[]) => b.units.reduce((n, u) => n + (codes.includes(u.code) ? ha(u.geometry) : 0), 0)
  const access = sum(['NPPERMACC'])
  const excluded = sum(['EXCLUSION'])
  return [
    `Productive ${sum(['PROD']).toFixed(2)} ha of ${gross.toFixed(2)} ha gross`,
    `permanent access ${access.toFixed(2)} ha (${((100 * access) / gross).toFixed(1)}% of gross)`,
    excluded > 0 && `excluded ${excluded.toFixed(2)} ha`,
    b.recipe && `${b.recipe.roadIds.join(', ')} at ${Number((2 * b.recipe.distance).toFixed(2))} m wide`,
    'planning estimate',
  ]
    .filter(Boolean)
    .join(' · ')
}

export type Problem = GeometryIssue & { parent?: string }
export function validate(project: Project, compare: string[] = project.compare): Problem[] {
  const peers: NamedSurface[] = project.blocks.flatMap((b) => (b.geometry ? [{ id: b.id, geometry: b.geometry }] : []))
  const refs = project.references
    .filter((r) => compare.includes(r.id))
    .map((r) => ({ ...r, id: 'Reference • ' + r.id }))
  const problems: Problem[] = checkCoverage([...peers, ...refs], undefined, EPS).filter(
    (p) => p.kind !== 'overlap' || p.ids.some((id) => peers.some((a) => a.id === id)),
  )
  for (const b of project.blocks)
    if (b.geometry && b.units.length && !problems.some((p) => p.kind === 'invalid' && p.ids.includes(b.id))) {
      problems.push(...checkCoverage(b.units, b.geometry, EPS).map((p) => ({ ...p, parent: b.id })))
    }
  return problems
}
export const issueText = (p: Problem) =>
  [
    p.parent,
    p.ids.join(' / '),
    p.kind,
    p.message,
    p.area !== undefined ? (p.area >= 1 ? (p.area / 10000).toFixed(4) + ' ha' : p.area.toPrecision(3) + ' m²') : null,
  ]
    .filter(Boolean)
    .join(' · ')
