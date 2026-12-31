import { useEffect, useMemo, useState } from 'react'
import { carried } from '@/lib/forestry/openGround/carry'
import { myDefaults } from '@/lib/forestry/myDefaults/web'
import {
  applyEdit,
  buildFaces,
  checkCoverage,
  clip,
  dissolve,
  editVertex,
  explode,
  finishSketch,
  geometryHandles,
  insertVertex,
  redoEdit,
  removeVertex,
  splitSurface,
  startHistory,
  subtract,
  undoEdit,
  type Coordinate,
  type Surface,
  type Path,
} from '@pgmaps/geo-toolkit/editing'
import { downloadText } from '@/lib/download'
import { projected } from './projection'
import {
  addBlocks,
  assignPieces,
  bringPlan,
  buildUnits,
  clearShape,
  emptyProject,
  mergeBlocks,
  newBlock,
  replace,
  reshape,
  validate,
  type Project,
  type Block,
} from './model'
import { GPX_TYPE } from '@/lib/forestry/shapesGpx'
import { draft, exportGpx, exportLayer, importFeatures, readFeatures, restore, reviewTable, type Role } from './files'
import type { PlanBlocksForEditor } from './transfer'
import exampleUrl from './examples.json?url'
import type { Focus, Tool } from './EditorMap'

type Pieces = { faces: Surface[]; keep: number[]; split: boolean }
type Preview = { next: Project; title: string }
const key = 'pgmaps:cutblocks:v1'
const message = (e: unknown) => (e instanceof Error ? e.message : 'Operation failed.')
function initial() {
  try {
    const stored = localStorage.getItem(key)
    return { project: stored ? restore(stored) : emptyProject(), error: '' }
  } catch {
    return { project: emptyProject(), error: 'Could not restore the local draft. Download projects to keep a copy.' }
  }
}
function extent(p: Project): Focus {
  const active = p.blocks.find((b) => b.id === p.active)
  return active?.geometry ? [active.geometry] : [...p.lines, ...p.references].map((f) => f.geometry)
}
/** Half the width a person's roads usually take, when they have said. */
function usualHalf() {
  const { roadWidth } = myDefaults().assume
  return roadWidth && String(roadWidth / 2)
}
/**
 * Half the width the chosen roads share, else the person's usual one. With neither, a plan's road
 * asks for a width and a sketch starts at 25 m.
 */
function halfWidth(lines: Project['lines'], fallback: string) {
  const widths = new Set(lines.map((l) => l.width))
  const [width] = widths
  return widths.size === 1 && width ? String(width / 2) : (widths.has(undefined) && usualHalf()) || fallback
}
function settings(p: Project) {
  const recipe = p.blocks.find((b) => b.id === p.active)?.recipe
  const lines = recipe?.roadIds ?? (p.lines.length === 1 ? [p.lines[0].id] : [])
  return {
    lines,
    distance: recipe
      ? String(recipe.distance)
      : halfWidth(
          p.lines.filter((l) => lines.includes(l.id)),
          '25',
        ),
    exclusions: recipe?.exclusions ?? [],
  }
}
function toggle<T>(items: T[], value: T) {
  return items.includes(value) ? items.filter((i) => i !== value) : [...items, value]
}
export function useEditor() {
  const [start] = useState(initial)
  const [history, setHistory] = useState(() => startHistory(start.project))
  const project = history.present
  const block = project.blocks.find((b) => b.id === project.active)
  const [error, setError] = useState(start.error)
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState('')
  const [busy, setBusy] = useState(false)
  const [tool, setTool] = useState<Tool>('idle')
  const [points, setPoints] = useState<Coordinate[]>([])
  const [snap, setSnap] = useState(true)
  /** Metres across an opening the person is keeping to. Blank until they or an order gives one. */
  const [acrossLimit, setAcrossLimit] = useState('')
  const [vertex, onVertex] = useState(0)
  const [closedGround] = useState(carried)
  const [showClosed, setShowClosed] = useState(true)
  const [focus, setFocus] = useState<Focus>(() => extent(start.project))
  const [preview, setPreview] = useState<Preview | null>(null)
  const [pieces, setPieces] = useState<Pieces | null>(null)
  const [name, setName] = useState('')
  const [lineIds, setLineIds] = useState(() => settings(start.project).lines)
  const [refs, setRefs] = useState<string[]>([])
  const compare = project.compare
  const [satellite, setSatellite] = useState(false)
  const [exclusions, setExclusions] = useState(() => settings(start.project).exclusions)
  const [distance, setDistance] = useState(() => settings(start.project).distance)
  const [other, setOther] = useState('')
  const [role, setRole] = useState<Role>('blocks')
  const visible = preview?.next ?? project
  const original = useMemo(() => {
    if (!preview) return []
    return project.blocks.flatMap((b) =>
      b.geometry && b.geometry !== visible.blocks.find((next) => next.id === b.id)?.geometry ? [b.geometry] : [],
    )
  }, [project, visible, preview])
  const current = visible.blocks.find((b) => b.id === visible.active)
  const selectedLines = project.lines.filter((l) => lineIds.includes(l.id))
  const references = project.references.filter((r) => refs.includes(r.id))
  const drawing = tool === 'block' || tool === 'road' || tool === 'temporary'
  const handles = useMemo(
    () => (current?.geometry && tool === 'reshape' ? geometryHandles(current.geometry) : null),
    [current, tool],
  )
  const problems = useMemo(() => {
    try {
      return { issues: validate(visible, compare), failed: '' }
    } catch (e) {
      return { issues: [], failed: 'Boundary check failed. ' + message(e) }
    }
  }, [visible, compare])
  const locked = !!preview || !!pieces || tool !== 'idle' || busy
  useEffect(() => {
    if (project === start.project && start.error) return
    try {
      localStorage.setItem(key, draft(project))
      setSaving('')
    } catch {
      setSaving('Browser storage unavailable or full. Download the project before leaving.')
    }
  }, [project, start])
  function run(fn: () => void) {
    setError('')
    setNotice('')
    try {
      fn()
    } catch (e) {
      setError(message(e))
    }
  }
  function reset() {
    setPreview(null)
    setPieces(null)
    setTool('idle')
    setPoints([])
    onVertex(0)
    setError('')
    setNotice('')
  }
  function commit(next: Project, info: string, fit = false) {
    reset()
    if (project.active !== next.active) restoreSettings(next)
    setHistory(applyEdit(history, next))
    if (fit) setFocus(extent(next))
    setName('')
    setOther('')
    setNotice(info)
  }
  function travel(back: boolean) {
    const h = back ? undoEdit(history) : redoEdit(history)
    reset()
    setHistory(h)
    restoreSettings(h.present)
    setFocus(extent(h.present))
    setName('')
    setOther('')
  }
  function select(id: string) {
    if (id === project.active) return
    const next = { ...project, active: id }
    setHistory({ ...history, present: next })
    reset()
    restoreSettings(next)
    setName('')
    setOther('')
    setFocus(extent(next))
  }
  function restoreSettings(next: Project) {
    const saved = settings(next)
    setLineIds(saved.lines)
    setDistance(saved.distance)
    setExclusions(saved.exclusions)
    setRefs([])
  }
  function load(next: Project, info: string) {
    if (project.active === next.active) restoreSettings(next)
    commit(next, info, true)
  }
  /** Undo returns to the work that was here before. */
  function openPlan(plan: PlanBlocksForEditor) {
    if (locked) throw Error('Finish or cancel the current edit first.')
    const next = bringPlan(project, {
      ...plan,
      blocks: plan.blocks.map((b) => ({ ...b, geometry: projected(b.geometry) })),
      roads: plan.roads.map((r) => ({ name: r.name, geometry: projected(r.geometry), width: r.width })),
    })
    if (project.active === next.active) restoreSettings(next)
    commit(next, 'Opened from your plan. Send the blocks back from Review when they are ready.', true)
    const used = plan.roads.map((r) => JSON.stringify(projected(r.geometry)))
    if (!next.blocks.find((b) => b.id === next.active)?.recipe) {
      const roads = next.lines.filter((l) => used.includes(JSON.stringify(l.geometry)))
      setLineIds(roads.map((l) => l.id))
      if (roads.length) setDistance(halfWidth(roads, ''))
    }
  }
  async function openExample(id: string) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(exampleUrl)
      if (!response.ok) throw Error('Could not read the BC examples.')
      const raw = (await response.json())[id]
      const example = importFeatures(emptyProject(), raw, 'blocks', 'BC FTEN example ' + id)
      const next = importFeatures(example.project, raw, 'lines', 'FTEN').project
      load(next, 'BC FTEN example loaded. Review the road selection before buffering.')
      setLineIds(next.lines.map((l) => l.id))
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }
  function uploadFiles(files: { file: File }[], projectFile = false) {
    if (files.length !== 1) {
      setError('Choose one file at a time.')
      return
    }
    return upload(files[0].file, projectFile)
  }
  async function upload(file: File, projectFile = false) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (projectFile) {
        load(restore(await file.text()), 'Project opened.')
        return
      }
      const imported = importFeatures(project, await readFeatures(file), role, file.name)
      const info =
        imported.used +
        (imported.used === 1 ? ' feature' : ' features') +
        ' imported. ' +
        imported.skipped +
        ' skipped.'
      if (role === 'units' && block?.units.length) {
        setPreview({ next: imported.project, title: 'Replace existing units' })
        setNotice(info)
      } else commit(imported.project, info, role === 'blocks' || !block?.geometry)
      if (role === 'lines') {
        const added = imported.project.lines.slice(project.lines.length)
        setLineIds(added.length === 1 ? [added[0].id] : [])
      }
      if (role === 'references') setRefs([imported.project.references.at(-1)!.id])
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  function begin(mode: Tool) {
    reset()
    if (mode === 'block' && !name.trim() && (!block || block.geometry)) {
      let i = 1
      while (project.blocks.some((b) => b.id === 'Block ' + i)) i++
      setName('Block ' + i)
    }
    setTool(mode)
  }
  function changeShape(b: Block, g: Surface, source = b.source) {
    setPreview({ next: replace(project, reshape(b, g, source)), title: 'Review boundary' })
  }
  function finish() {
    run(() => {
      if (tool === 'block') {
        const g = projected(finishSketch(points, 'Polygon'))
        if (!name.trim() && block && !block.geometry) changeShape(block, g, 'Sketch')
        else setPreview({ next: addBlocks(project, [newBlock(name, g)]), title: 'New block' })
      } else if (tool === 'road' || tool === 'temporary') {
        const temporary = tool === 'temporary'
        const geometry = projected(finishSketch(points, 'LineString'))
        const label = temporary ? 'Sketch' : 'Road'
        let i = 1
        while (project.lines.some((l) => l.id === label + ' ' + i)) i++
        const id = label + ' ' + i
        commit({ ...project, lines: [...project.lines, { id, temporary, geometry }] }, id + ' added.')
        setLineIds([id])
      }
      setTool('idle')
      setPoints([])
    })
  }
  /** On the boundary as it is shown, so one change can take several corners. */
  function vertexEdit(kind: 'insert' | 'remove' | 'move', where?: Coordinate, index = vertex) {
    run(() => {
      const from = current?.geometry
      if (!block || !from) return
      const h = geometryHandles(from).vertices[index]
      const g =
        kind === 'insert'
          ? insertVertex(from, h.address)
          : kind === 'remove'
            ? removeVertex(from, h.address)
            : editVertex(
                from,
                h.address,
                projected({ type: 'Point', coordinates: where! }).coordinates as Coordinate,
                'planar',
              )
      changeShape(block, g as Surface)
      onVertex(kind === 'insert' ? index + 1 : kind === 'move' ? index : 0)
      // The corners stay in reach until the change is applied or cancelled.
      setTool('reshape')
    })
  }
  function reference(id: string, action: 'copy' | 'clip' | 'subtract' | 'union' = 'copy') {
    run(() => {
      const ref = project.references.find((r) => r.id === id)
      if (!ref) throw Error('Select a reference polygon.')
      if (checkCoverage([ref]).length) throw Error('Repair the reference boundary first.')
      if (action === 'copy' && name.trim()) {
        setPreview({
          next: addBlocks(project, [newBlock(name, ref.geometry, ref.id)]),
          title: 'Copy reference to new block',
        })
      } else {
        if (!block) throw Error('Enter a new block ID or select a record.')
        let g: Surface | null = ref.geometry
        if (action !== 'copy') {
          if (!block.geometry) throw Error('A shaped block is required.')
          g =
            action === 'clip'
              ? clip(block.geometry, g)
              : action === 'subtract'
                ? subtract(block.geometry, g)
                : dissolve([block.geometry, g])
        }
        if (!g) throw Error('No area remains. The original block has been kept.')
        changeShape(block, g, action + ' • ' + ref.id)
      }
      setTool('idle')
    })
  }
  function partition(kind: 'split' | 'explode' | 'flatten') {
    run(() => {
      const mask = block?.geometry ?? undefined
      const paths: Path[] = selectedLines.map((l) => l.geometry)
      for (const r of references)
        for (const poly of explode(r.geometry)) paths.push({ type: 'MultiLineString', coordinates: poly.coordinates })
      if (kind !== 'flatten' && !mask) throw Error('Select a shaped block.')
      const faces =
        kind === 'explode' ? explode(mask!) : kind === 'split' ? splitSurface(mask!, paths) : buildFaces(paths, mask)
      if (!faces.length || (kind === 'explode' && faces.length < 2)) throw Error('No separate pieces found.')
      setPieces({ faces, keep: [0], split: kind !== 'flatten' })
    })
  }
  function applyPieces() {
    run(() => {
      if (!pieces) return
      if (pieces.split && block) {
        setPreview({
          next: assignPieces(project, block, pieces.faces, pieces.keep, name),
          title: 'Split between ' + block.id + ' and ' + name,
        })
      } else {
        const g = dissolve(pieces.faces.filter((_, i) => pieces.keep.includes(i)))
        if (name.trim())
          setPreview({
            next: addBlocks(project, [newBlock(name, g, 'Built from lines')]),
            title: 'Create from selected faces',
          })
        else if (block) changeShape(block, g, 'Built from lines')
        else throw Error('Enter a block ID.')
      }
      setPieces(null)
    })
  }
  function output(kind: 'blocks' | 'units' | 'lines') {
    return JSON.stringify(exportLayer(project, kind, compare))
  }
  function download(kind: 'blocks' | 'units' | 'lines' | 'review' | 'project' | 'gpx') {
    run(() => {
      if (kind === 'review')
        downloadText(reviewTable(project, problems.issues, compare), 'cutblock-review.csv', 'text/csv')
      else if (kind === 'project') downloadText(draft(project), 'cutblocks.project.json', 'application/json')
      else if (kind === 'gpx') downloadText(exportGpx(project, compare), 'cutblocks.gpx', GPX_TYPE.mime)
      else downloadText(output(kind), kind + '.geojson', 'application/geo+json')
    })
  }
  const onFace = (i: number) => pieces && setPieces({ ...pieces, keep: toggle(pieces.keep, i) })
  const onPoint = (p: Coordinate) => (tool === 'move' ? vertexEdit('move', p) : setPoints((pts) => [...pts, p]))
  return {
    project,
    block,
    visible,
    current,
    notice,
    error,
    clearNotice: () => {
      setNotice('')
      setError('')
    },
    saving,
    busy,
    problems,
    tool,
    locked,
    drawing,
    begin,
    reset,
    finish,
    points,
    undoPoint: () => setPoints(points.slice(0, -1)),
    snap,
    setSnap,
    select,
    setFocus,
    closedGround,
    showClosed,
    setShowClosed,
    handles,
    vertex,
    onVertex,
    beginMove: () => setTool('move'),
    vertexEdit,
    preview,
    pieces,
    partition,
    applyPieces,
    onFace,
    apply: () => preview && commit(preview.next, 'Changes applied.', true),
    name,
    setName,
    other,
    setOther,
    distance,
    setDistance,
    lineIds,
    selectedLines,
    references,
    compare,
    toggleLine: (id: string) => setLineIds(toggle(lineIds, id)),
    toggleRef: (id: string) => setRefs(toggle(refs, id)),
    toggleCompare: (id: string) => setHistory({ ...history, present: { ...project, compare: toggle(compare, id) } }),
    exclusions,
    toggleExclusion: (id: string) => setExclusions(toggle(exclusions, id)),
    satellite,
    setSatellite,
    role,
    setRole,
    openPlan,
    openExample,
    uploadFiles,
    output,
    download,
    run,
    reference,
    clear: () => load(emptyProject(), 'New project. Undo restores the previous one.'),
    canUndo: !!history.past.length,
    canRedo: !!history.future.length,
    travel,
    addRecord: () =>
      run(() => commit(addBlocks(project, [newBlock(name)]), 'Record created. Draw or link its boundary.')),
    clearTemp: () =>
      commit({ ...project, lines: project.lines.filter((l) => !l.temporary) }, 'Temporary lines cleared.'),
    remove: (record: boolean) =>
      block &&
      setPreview({
        next: replace(project, clearShape(block, record)),
        title: record
          ? 'Remove shape record and units, keep recorded area'
          : 'Clear boundary and units, set GIS area to zero',
      }),
    merge: () =>
      run(() => {
        const b = project.blocks.find((r) => r.id === other)
        if (block && b)
          setPreview({
            next: mergeBlocks(project, block, b),
            title: 'Keep ' + block.id + ' and clear the shape of ' + b.id,
          })
      }),
    generate: () =>
      run(() => {
        if (block)
          setPreview({
            next: replace(
              project,
              buildUnits(
                block,
                selectedLines.filter((l) => !l.temporary),
                Number(distance),
                project.references.filter((r) => exclusions.includes(r.id)),
              ),
            ),
            title: block.units.length ? 'Replace existing units' : 'Review standards units',
          })
      }),
    clearUnits: () =>
      block &&
      setPreview({
        next: replace(project, { ...block, units: [], recipe: undefined }),
        title: 'Clear standards units',
      }),
    mapProps: {
      original,
      satellite,
      setSatellite,
      undoPoint: () => setPoints(points.slice(0, -1)),
      locked,
      project: visible,
      focus,
      problems: problems.issues,
      tool,
      selectedLines: lineIds,
      points,
      snap,
      vertex,
      faces: pieces?.faces ?? [],
      chosen: pieces?.keep ?? [],
      onPoint,
      onFinish: finish,
      onVertex,
      onCorner: (index: number, point: Coordinate) => vertexEdit('move', point, index),
      ground: block?.geometry ?? null,
      changed: original.length > 0,
      limit: acrossLimit,
      setLimit: setAcrossLimit,
      onSelect: select,
      closed: showClosed ? closedGround : undefined,
      onReference: (id: string) => reference(id),
      onFace,
    },
  }
}
export type Editor = ReturnType<typeof useEditor>
