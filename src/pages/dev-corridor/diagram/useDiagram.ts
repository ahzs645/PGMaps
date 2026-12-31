import { useAtom, useAtomSet } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { canFinishSketch, IDLE_SKETCH, sketchReducer } from '@/lib/geo/mapSketch'
import { usePictureLight } from '@/lib/theme/picture'
import { frameLoop } from '@/lib/three/stage'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { readStatus, settledSuccess } from '@/lib/state/results'
import { type XY } from '../city/sceneData'
import {
  applyPreset,
  MAX_ASSET_BYTES,
  MAX_ITEMS,
  MAX_PROJECT_BYTES,
  newProject,
  parseProject,
  type Item,
  type Layer,
  type Project,
  type Site,
  type Style,
  type Kind,
  type BuildingChange,
  type SavedStyle,
  type Clock,
} from './model'
import { copies, createItem, drawnItem, nextId, replaceItem, sizeLimit, withTurbine } from './items'
import { requestedExample } from './examples'
import { inkKeys, preset } from './palettes'
import { editSurface, type Part } from './materials'
import { geographic, localPoint } from './site'
import { solarDay } from './sun'
import {
  cameraAtom,
  edit,
  editable,
  historyAtom,
  inUse,
  relocate,
  selectionAtom,
  start,
  status,
  step,
  updateItems,
  type Selection,
} from './state/project'
import { draftAtom, libraryAtom, openAtom, readFileAtom, saveAtom } from './state/library'
import { useSite } from './state/web'
import { loadMedia, mediaUrl, releaseMedia, resolveMedia, type Media } from './render/media'
import { type DiagramViewer } from './render/viewer'

export const panels = {
  express: 'Express',
  site: 'Location',
  context: 'Context',
  sun: 'Sun & shadow',
  wind: 'Climate & wind',
  objects: 'Objects',
  layers: 'Layers',
  views: 'Views',
  style: 'Style',
  settings: 'Settings',
}
export type Panel = keyof typeof panels
export type Tool = 'select' | 'multi' | 'move' | 'rotate' | 'scale' | 'hide' | 'line' | 'area'
export type Modal = 'map' | 'location' | 'styles' | 'project' | 'export' | 'board' | 'help' | 'find' | null
type AssetTarget = 'object' | 'texture' | 'maskImage' | 'background'
export const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Unable to finish that action.')

function useAssets(assets: Project['assets']) {
  const [media, setMedia] = useState<Media>(() => new Map())
  const current = useRef(media)
  const [failure, setFailure] = useState('')
  const staged = useRef<Media | null>(null)
  function stage(media: Media) {
    if (staged.current) releaseMedia(staged.current, current.current)
    staged.current = media
  }
  useEffect(() => {
    let active = true
    const cache = current.current
    const prepared = staged.current
    staged.current = null
    resolveMedia(assets, prepared ?? cache).then(
      (next) => {
        if (!active) {
          releaseMedia(next, cache)
          return
        }
        current.current = next
        setMedia(next)
        setFailure('')
        releaseMedia(cache, next)
      },
      (error) => {
        if (active) setFailure(errorText(error))
      },
    )
    return () => {
      active = false
    }
  }, [assets])
  useEffect(
    () => () => {
      if (staged.current) releaseMedia(staged.current, current.current)
      releaseMedia(current.current)
    },
    [],
  )
  const pending = Object.entries(assets).some(([id, url]) => media.get(id)?.url !== url)
  return { media, pending, failure, stage }
}
export function useDiagram() {
  const light = usePictureLight()
  const [params] = useSearchParams()
  const [stored, setStored] = useAtom(historyAtom)
  const [camera, remember] = useAtom(cameraAtom)
  const [selected, select] = useAtom(selectionAtom)
  const [example] = useState(() => requestedExample(params))
  const [initial] = useState(() =>
    start(example ? example.build() : withTurbine(newProject(light, params), params.get('turbine'))),
  )
  const [handoff] = useState(
    () => !!example || params.has('centre') || params.has('point') || params.get('blank') === '1',
  )
  const initialized = useRef(false)
  const history = stored ?? initial
  const p = history.present
  const viewer = useRef<DiagramViewer | null>(null)
  const [modal, show] = useState<Modal>(null)
  const [panel, panelTo] = useState<Panel>('express')
  const [tool, setTool] = useState<Tool>('select')
  const [playing, play] = useState(false)
  const [orbit, spin] = useState(false)
  const [animate, move] = useState(false)
  const [flat, setFlat] = useState(false)
  const [message, report] = useState('')
  const [busy, setBusy] = useState(false)
  const [collection, setCollection] = useState<'symbols' | 'import'>('symbols')
  const [groupId, chooseGroup] = useState('default')
  const [sketch, dispatch] = useReducer(sketchReducer, IDLE_SKETCH)
  const [folded, fold] = useState(false)
  const [ready, setReady] = useState(false)
  const source = useSite(p)
  const assets = useAssets(p.assets)
  const library = useRead(libraryAtom)
  const [autosave, enableRecovery] = useState(false)
  const [recovery, archive] = useOwnedRun(draftAtom)
  const { retry: refresh } = library
  const savedDraft = settledSuccess(recovery)
  const recoveryError = readStatus(recovery).error
  // Coalesce changes and skip animation ticks. Opening a different file always ends this session.
  useEffect(() => {
    if (!autosave) {
      archive(Atom.Reset)
      return
    }
    if (!playing && !busy && !assets.pending) archive(inUse({ ...p, camera: viewer.current?.getPose() ?? p.camera }))
  }, [archive, autosave, p, playing, busy, assets.pending])
  useEffect(() => {
    if (savedDraft && !library.data?.hasDraft) refresh()
  }, [savedDraft, library.data?.hasDraft, refresh])
  const write = useAtomSet(saveAtom, { mode: 'promise' })
  const open = useAtomSet(openAtom, { mode: 'promise' })
  const bytes = useAtomSet(readFileAtom, { mode: 'promise' })
  const group = p.groups.find((g) => g.id === groupId) ?? p.groups[0]
  const ids = selected?.kind === 'items' ? selected.ids : []
  const picked = p.items.filter((i) => ids.includes(i.id) && editable(p, i))
  const item = picked[0]
  const building = selected?.kind === 'building' ? source.data.buildings.find((b) => b.id === selected.id) : undefined
  const tree = selected?.kind === 'tree' ? source.data.trees.find((t) => t.id === selected.id) : undefined
  const { clock } = p
  const day = useMemo(
    () => solarDay(p.site, { date: clock.date, minute: 0, offset: clock.offset, dst: clock.dst }),
    [p.site, clock.date, clock.offset, clock.dst],
  )
  const sun = day.at(clock.minute)
  const draft = useMemo(() => sketch.points.map(([lng, lat]) => localPoint(p.site, lng, lat)), [p.site, sketch.points])
  const canFinish = canFinishSketch(sketch.shape, sketch.points)
  const drawing = sketch.mode === 'drawing'
  useLayoutEffect(() => {
    if (initialized.current) return
    initialized.current = true
    if (!stored || handoff) {
      setStored(stored ? edit(stored, initial.present) : initial)
      select(null)
      remember(null)
    }
  }, [initial, stored, setStored, handoff, select, remember])
  const paper = useRef(light)
  useEffect(() => {
    if (paper.current === light) return
    paper.current = light
    setStored((h) => {
      if (!h) return h
      const { present } = h
      const previous = preset(light ? 1 : 7)
      if (present.style.preset !== previous.id || inkKeys.some((key) => present.style.ink[key] !== previous.ink[key]))
        return h
      const next = preset(light ? 7 : 1)
      const style = { ...present.style, preset: next.id, ink: { ...next.ink } }
      return { ...h, present: { ...present, style } }
    })
  }, [light, setStored])
  useEffect(() => {
    if (!playing) return
    let previous = 0
    const loop = frameLoop((time) => {
      if (time - previous >= 95) {
        previous = time
        setStored((h) =>
          h
            ? {
                ...h,
                present: { ...h.present, clock: { ...h.present.clock, minute: (h.present.clock.minute + 6) % 1440 } },
                merge: undefined,
              }
            : h,
        )
      }
      loop.request()
    })
    loop.request()
    return loop.stop
  }, [playing, setStored])
  function change(next: Project | ((old: Project) => Project), merge?: string) {
    const time = performance.now()
    setStored((prev) => {
      const h = prev ?? initial
      return edit(h, typeof next === 'function' ? next(h.present) : next, merge, time)
    })
  }
  function patch(values: Partial<Project>, merge?: string) {
    change((old) => ({ ...old, ...values }), merge)
  }
  function style(values: Partial<Style>, merge?: string) {
    change((old) => ({ ...old, style: { ...old.style, ...values } }), merge)
  }
  function toggle(key: Layer) {
    style({ show: { ...p.style.show, [key]: !p.style.show[key] } })
  }
  function shadows() {
    const on = !p.style.groundShadows && !p.style.faceShadows
    style({ groundShadows: on, faceShadows: on })
  }
  function showGroups(only?: string) {
    change((old) => ({
      ...old,
      style: { ...old.style, show: { ...old.style.show, objects: true } },
      groups: old.groups.map((g) => ({ ...g, visible: !only || g.id === only })),
    }))
    if (only) chooseGroup(only)
  }
  function selectGroup(id: string) {
    const ids = p.items.filter((i) => i.group === id && editable(p, i)).map((i) => i.id)
    if (!ids.length) return
    chooseGroup(id)
    if (!p.style.show.objects) toggle('objects')
    select({ kind: 'items', ids })
    mode('multi')
    panelAt('objects')
  }
  function time(values: Partial<Clock>) {
    play(false)
    patch({ clock: { ...p.clock, ...values } }, 'time-' + Object.keys(values)[0])
  }
  function pickPreset(id: number) {
    style(applyPreset(p.style, preset(id)))
  }
  function panelAt(next: Panel) {
    if (next !== 'objects' && tool !== 'select' && !(next === 'context' && tool === 'hide')) mode('select')
    panelTo(next)
    fold(false)
  }
  function stop() {
    play(false)
    spin(false)
    move(false)
  }
  function dialog(next: Modal) {
    if (next) stop()
    show(next)
  }
  function mode(next: Tool) {
    setTool(next)
    if (next === 'line' || next === 'area') {
      dispatch({ type: 'start', shape: next === 'area' ? 'polygon' : 'line' })
      select(null)
    } else dispatch({ type: 'clear' })
  }
  function reset() {
    stop()
    select(null)
    mode('select')
  }
  function undo(dir: 'undo' | 'redo') {
    if (drawing) {
      dispatch({ type: dir })
      return
    }
    reset()
    setStored((h) => (h ? step(h, dir) : h))
  }
  function site(next: Site, radius = p.radius) {
    reset()
    change((old) => ({ ...relocate(old, next), radius }))
    show(null)
  }
  function install(next: Project) {
    enableRecovery(false)
    reset()
    change(next)
    chooseGroup(next.groups[0].id)
    panelAt('express')
    show(null)
  }
  function newPage(blank: boolean) {
    install(newProject(light, new URLSearchParams(blank ? 'blank=1' : '')))
    if (blank) panelAt('objects')
  }
  function modify(values: Partial<Item>, merge?: string) {
    change((old) => updateItems(old, ids, (i) => ({ ...i, ...values })), merge)
  }
  function editBuilding(values: BuildingChange, merge?: string) {
    if (!building) return
    const changes = { ...p.changes, [building.id]: { ...p.changes[building.id], ...values } }
    patch({ changes }, merge)
  }
  function hide(target: Selection) {
    if (!target || target.kind === 'items') return
    const key = target.id
    if (p.hiddenOrder.includes(key)) return
    const hiddenOrder = [...p.hiddenOrder, key]
    if (target.kind === 'tree') patch({ hideTrees: [...p.hideTrees, key], hiddenOrder })
    else patch({ changes: { ...p.changes, [key]: { ...p.changes[key], hidden: true } }, hiddenOrder })
    select(null)
  }
  function unhide(all: boolean) {
    const restored = all ? p.hiddenOrder : p.hiddenOrder.slice(-1)
    const changes = { ...p.changes }
    for (const id of restored) if (changes[id]) changes[id] = { ...changes[id], hidden: false }
    patch({
      hiddenOrder: all ? [] : p.hiddenOrder.slice(0, -1),
      changes,
      hideTrees: p.hideTrees.filter((id) => !restored.includes(id)),
    })
  }
  function pick(hit: Selection, multiple = false) {
    if (hit?.kind === 'items') {
      const value = hit.ids[0]
      if (!p.items.some((i) => i.id === value && editable(p, i))) return
      const merge = tool === 'multi' || multiple
      const next = merge ? (ids.includes(value) ? ids.filter((id) => id !== value) : [...ids, value]) : hit.ids
      select(next.length ? { kind: 'items', ids: next } : null)
      if (next.length) panelAt('objects')
    } else if (hit && tool === 'hide') hide(hit)
    else {
      select(hit)
      if (hit) panelAt('context')
    }
  }
  function canAdd() {
    if (!group.visible || group.locked) {
      report('Choose a visible, unlocked layer before adding an object.')
      panelAt('layers')
      return false
    }
    if (p.items.length >= MAX_ITEMS) {
      report('A diagram can contain up to ' + MAX_ITEMS + ' objects.')
      return false
    }
    return true
  }
  function add(objects: Item[], other: Partial<Project> = {}) {
    if (!objects.length || !canAdd()) return
    const batch = objects.slice(0, MAX_ITEMS - p.items.length)
    change((old) => ({
      ...old,
      ...other,
      items: [...old.items, ...batch],
      style: { ...(other.style ?? old.style), show: { ...(other.style ?? old.style).show, objects: true } },
    }))
    select({ kind: 'items', ids: batch.map((i) => i.id) })
    mode('move')
    panelAt('objects')
  }
  function insert(kind: Kind, replace = false) {
    const next = createItem(p, kind, group.id, nextId())
    if (replace && picked.length === 1 && item)
      change((old) => updateItems(old, [item.id], (previous) => replaceItem(previous, next)))
    else add([next])
  }
  function duplicate() {
    add(copies(p, ids, p.radius * 0.045))
  }
  function remove() {
    if (picked.length) change((old) => updateItems(old, ids, () => null))
    else if (building || tree) hide(selected)
    select(null)
    if (picked.length) mode('select')
  }
  function vertex(at: XY) {
    if (draft.length >= 5000) {
      report('Finish this drawing before adding more points.')
      return
    }
    dispatch({ type: 'add', point: geographic(p.site, at) })
  }
  function finish() {
    if (!canFinish) return
    add([drawnItem(p, sketch.shape === 'polygon' ? 'area' : 'line', group.id, nextId(), draft)])
  }
  const actions = drawing ? { canUndo: sketch.points.length > 0, canRedo: sketch.redo.length > 0 } : status(history)
  const loading = source.loading || assets.pending || busy
  const available = ready && !loading && !source.error && !assets.failure && day.actualDate === clock.date
  async function run(action: () => Promise<void>) {
    if (busy) return
    report('')
    setBusy(true)
    try {
      await action()
    } catch (error) {
      report(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  function snapshot() {
    return inUse({ ...p, camera: viewer.current?.getPose() })
  }
  async function save(name: string, project?: Project) {
    await write({ name, project })
    if (project) void keepStoragePersistent()
    library.retry()
  }
  async function saveStyles(styles: SavedStyle[]) {
    await write({ styles })
    void keepStoragePersistent()
    library.retry()
  }
  async function load(next: Project) {
    const checked = await resolveMedia(next.assets, assets.media)
    assets.stage(checked)
    install(next)
  }
  async function readJson(file: File) {
    if (file.size > MAX_PROJECT_BYTES) throw Error('Choose a diagram or style file up to 50 MB.')
    return JSON.parse(new TextDecoder().decode(await bytes(file))) as unknown
  }
  function openFile(file: File) {
    return run(async () => load(parseProject(await readJson(file))))
  }
  function openSaved(name: string | null) {
    return run(async () => load(await open(name)))
  }
  function recover(enabled: boolean) {
    if (enabled) void keepStoragePersistent()
    enableRecovery(enabled)
  }
  function deleteDraft() {
    return run(async () => {
      await write({ dropDraft: true })
      refresh()
    })
  }
  function attach(id: string, target: AssetTarget, entry = assets.media.get(id), name?: string, part?: Part) {
    if (!entry || (target === 'object' && !canAdd())) return false
    const library = { ...p.assets, [id]: entry.url }
    if (
      Object.keys(library).length > 400 ||
      Object.values(library).reduce((size, url) => size + url.length, 0) > MAX_PROJECT_BYTES - 2_000_000
    )
      throw Error('There is not enough room in this project. Remove unused media or choose a smaller file.')
    if (target === 'background') patch({ assets: library, background: id })
    else if (target === 'object') {
      const kind = entry.model ? 'model' : 'image'
      const obj = createItem(p, kind, group.id, nextId())
      const [w, h, d] = entry.size
      const factor = entry.model ? 1 : (p.radius * 0.22) / Math.max(w, d)
      add(
        [
          {
            ...obj,
            name: (name || obj.name).slice(0, 100),
            asset: id,
            w: sizeLimit(w * factor),
            h: entry.model ? sizeLimit(h) : obj.h,
            d: sizeLimit(d * factor),
            cast: !!entry.model && (entry.triangles ?? 0) < 100000,
          },
        ],
        { assets: library },
      )
    } else
      change((old) => ({
        ...editSurface(old, ids, target === 'maskImage' ? { maskImage: id, mask: 'image' } : { texture: id }, part),
        assets: library,
      }))
    return true
  }
  function importFile(file: File, target: AssetTarget, part?: Part) {
    return run(async () => {
      if (file.size > MAX_ASSET_BYTES) throw Error('Please choose a file up to 10 MB.')
      if (target !== 'object' && /\.gl(?:tf|b)$/i.test(file.name)) throw Error('Choose an image for this field.')
      const url = await mediaUrl(file.name, await bytes(file))
      const duplicate = Object.keys(p.assets).find((id) => p.assets[id] === url)
      if (duplicate) {
        attach(duplicate, target, assets.media.get(duplicate), file.name, part)
        return
      }
      const entry = await loadMedia(url)
      const id = nextId()
      let staged = false
      try {
        if (attach(id, target, entry, file.name, part)) {
          assets.stage(new Map(assets.media).set(id, entry))
          staged = true
        }
      } finally {
        if (!staged) releaseMedia(new Map([[id, entry]]))
      }
    })
  }
  return {
    p,
    light,
    source,
    assets,
    library,
    viewer,
    remember,
    camera: handoff ? null : camera,
    selected,
    select,
    clock,
    day,
    sun,
    group,
    chooseGroup,
    ids,
    picked,
    item,
    building,
    tree,
    change,
    patch,
    style,
    toggle,
    shadows,
    showGroups,
    selectGroup,
    time,
    pickPreset,
    site,
    editBuilding,
    hide,
    unhide,
    pick,
    modify,
    insert,
    duplicate,
    add,
    remove,
    canAdd,
    panel,
    panelAt,
    collection,
    setCollection,
    modal,
    dialog,
    tool,
    mode,
    orbit,
    spin,
    animate,
    move,
    playing,
    play,
    stop,
    flat,
    setFlat,
    message,
    report,
    drawing,
    draft,
    canFinish,
    vertex,
    finish,
    folded,
    fold,
    undo,
    ...actions,
    loading,
    available,
    busy,
    setReady,
    snapshot,
    newPage,
    openExample: (build: () => Project) => install(build()),
    save,
    saveStyles,
    run,
    readJson,
    openFile,
    openSaved,
    importFile,
    attach,
    autosave,
    recover,
    savedDraft,
    recoveryError,
    deleteDraft,
  }
}
export type Diagram = ReturnType<typeof useDiagram>
