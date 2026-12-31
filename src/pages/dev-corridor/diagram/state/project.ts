import { Atom } from 'effect/reactivity'
import { undoStatusOf } from '@/lib/state/undo'
import type { Item, Pose, Project, Site } from '../model'
import { defaultWind } from '../model'

export interface History {
  past: Project[]
  present: Project
  future: Project[]
  merge?: string
  changed?: number
}
export const start = (present: Project): History => ({ past: [], present, future: [] })
export const status = (history: History) => undoStatusOf(history)
export const HISTORY_LIMIT = 50

/** One drag is one edit. Ticks from the playback clock do not push the project onto the stack. */
export function edit(h: History, present: Project, merge?: string, changed = 0): History {
  if (h.present === present) return h
  const join = merge && merge === h.merge && changed - (h.changed ?? 0) < 600
  return { present, past: join ? h.past : [...h.past.slice(1 - HISTORY_LIMIT), h.present], future: [], merge, changed }
}
export function step(h: History, dir: 'undo' | 'redo'): History {
  const back = dir === 'undo'
  const from = back ? h.past : h.future
  const next = from.at(-1)
  if (!next) return h
  return {
    present: next,
    past: back ? from.slice(0, -1) : [...h.past, h.present],
    future: back ? [...h.future, h.present] : from.slice(0, -1),
  }
}
export function relocate(p: Project, site: Site): Project {
  if (p.site.lat === site.lat && p.site.lng === site.lng && p.site.source === site.source) {
    if (site.name === p.site.name) return p
    return { ...p, site, name: p.name === p.site.name ? site.name : p.name }
  }
  const clearMap = site.source === 'blank'
  const restoreMap = p.site.source === 'blank' && !clearMap && p.style.basemap === 'none'
  const style = clearMap
    ? { ...p.style, basemap: 'none' as const, terrain: false, show: { ...p.style.show, contours: false } }
    : restoreMap
      ? { ...p.style, basemap: 'diagram' as const }
      : p.style
  return {
    ...p,
    site,
    style,
    name: p.name === p.site.name ? site.name : p.name,
    clock: { ...p.clock, offset: null, dst: false },
    wind: defaultWind(),
    changes: {},
    hideTrees: [],
    hiddenOrder: [],
    views: [],
    camera: undefined,
  }
}
export function editable(p: Project, item: Item) {
  return p.groups.some((g) => g.id === item.group && g.visible && !g.locked)
}
export function updateItems(p: Project, selected: string[], update: (item: Item) => Item | null) {
  const items = p.items.flatMap((i) => {
    const next = selected.includes(i.id) && editable(p, i) ? update(i) : i
    return next ? [next] : []
  })
  return { ...p, items }
}
/** Undo still holds its own immutable copies. A download contains only the assets it uses. */
export function inUse(p: Project) {
  const used = new Set([
    p.background,
    ...p.items.flatMap((i) => [
      i.asset,
      i.maskImage,
      i.texture,
      ...Object.values(i.parts ?? {}).flatMap((part) => [part.surface?.texture, part.surface?.maskImage]),
    ]),
    ...p.materials.flatMap((m) => [m.surface.texture, m.surface.maskImage]),
  ])
  return { ...p, assets: Object.fromEntries(Object.entries(p.assets).filter(([id]) => used.has(id))) }
}
export type Selection = { kind: 'items'; ids: string[] } | { kind: 'building' | 'tree'; id: string } | null
export const historyAtom = Atom.make<History | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('corridor:diagram-project'),
)
export const cameraAtom = Atom.make<Pose | null>(null).pipe(Atom.keepAlive, Atom.withLabel('corridor:diagram-camera'))
export const selectionAtom = Atom.make<Selection>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('corridor:diagram-selection'),
)
