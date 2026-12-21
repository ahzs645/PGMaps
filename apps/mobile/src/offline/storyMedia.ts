import type { Place } from '@/lib/mapApps/places'
import type { Book } from '../projects/book'
import { mediaPath, type StoryItem, type StoryStep } from '../projects/documents'

/** The chapter numbers and source step indices are also the resume and
 * comparison addresses. Keep those stable without serializing a live book. */
export type DocumentArchive = {
  v: 1
  steps: StoryStep[][]
  options: { label: string; scene: { placeIds: string[] } }[][]
  places: { id: string; label: string; coordinates: [number, number] }[]
  assets: string[]
  poster?: string
}

// Limit requests independently of the existing 40 MB per-download ceiling.
// Web media crosses the DOM bridge as a data URL, so keep those files small.
export const MAX_STORY_ASSETS = 64
export function assetLimit(src: string) {
  return /\.(?:mp4|svg)$/i.test(src) ? 2_000_000 : 6_000_000
}

export function archiveDocument(book: Book, includeMedia = true): DocumentArchive | undefined {
  if (!book.steps?.length) return
  const paths = new Set<string>()
  const poster = mediaPath(book.cover?.poster) ? book.cover.poster : undefined
  if (poster) paths.add(poster)
  const steps = book.steps.map((chapter) =>
    chapter.map((step): StoryStep => {
      if (step.type === 'figure' && step.item.type !== 'diagram') {
        const { src } = step.item
        if (mediaPath(src)) paths.add(src)
        else return { type: 'text', value: step.item.label, credit: true }
      }
      if (step.type !== 'text' || !step.runs) return step
      return {
        ...step,
        runs: step.runs.map((run) => {
          if (typeof run === 'string') return run
          // No remote links or remote map controls in a saved article. Chapters
          // and diagram selections still work, even without any saved layers.
          const copy = { ...run }
          delete copy.href
          if (copy.action && 'choice' in copy.action) delete copy.action
          return copy
        }),
      }
    }),
  )
  const options = steps.map((_, i) =>
    (book.options?.[i] ?? []).map(({ label, scene }) => ({ label, scene: { placeIds: scene.placeIds ?? [] } })),
  )
  const pins = new Set(options.flatMap((chapter) => chapter.flatMap((view) => view.scene.placeIds)))
  const places = (book.workspace.places ?? [])
    .filter((p) => pins.has(p.id))
    .map(({ id, label, coordinates }) => ({ id, label, coordinates }))
  return { v: 1, steps, options, places, poster, assets: includeMedia ? [...paths].slice(0, MAX_STORY_ASSETS) : [] }
}

function validFigure(item: StoryItem) {
  if (typeof item?.label !== 'string') return false
  if (item.type === 'image' || item.type === 'video') return mediaPath(item.src)
  if (
    item.type !== 'diagram' ||
    !Array.isArray(item.categories) ||
    !item.categories.every((c) => typeof c?.id === 'string' && typeof c.color === 'string')
  )
    return false
  const d = item.diagram
  if (typeof d?.description !== 'string') return false
  if (d.type === 'category-dots')
    return (
      Array.isArray(d.points) &&
      d.points.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)) &&
      Array.isArray(d.steps) &&
      d.steps.every((s) => s && (!s.categoryIds || Array.isArray(s.categoryIds)))
    )
  if (
    d.type !== 'radial-hierarchy' ||
    !Array.isArray(d.nodes) ||
    d.nodes.length > 512 ||
    !d.nodes.every((n) => typeof n?.id === 'string' && typeof n.label === 'string')
  )
    return false
  const parents = new Map(d.nodes.map((n) => [n.id, n.parentId]))
  return (
    parents.size === d.nodes.length &&
    d.nodes.every((n) => {
      let id = n.parentId
      for (let depth = 0; id; depth++) {
        if (depth >= d.nodes.length || !parents.has(id)) return false
        id = parents.get(id)
      }
      return true
    })
  )
}

export function storedDocument(place?: Place): DocumentArchive | undefined {
  const doc = (place as (Place & { savedDocument?: DocumentArchive }) | undefined)?.savedDocument
  if (
    !doc ||
    doc.v !== 1 ||
    !Array.isArray(doc.steps) ||
    doc.steps.length !== place?.facts?.chapters?.length ||
    !Array.isArray(doc.assets) ||
    doc.assets.length > MAX_STORY_ASSETS ||
    !doc.assets.every(mediaPath) ||
    new Set(doc.assets).size !== doc.assets.length ||
    (doc.poster !== undefined && !mediaPath(doc.poster)) ||
    !Array.isArray(doc.options) ||
    doc.options.length !== doc.steps.length ||
    !doc.options.every(
      (list) =>
        Array.isArray(list) &&
        list.every(
          (o) =>
            typeof o?.label === 'string' &&
            Array.isArray(o.scene?.placeIds) &&
            o.scene.placeIds.every((id) => typeof id === 'string'),
        ),
    ) ||
    !Array.isArray(doc.places) ||
    !doc.places.every(
      (p) =>
        typeof p?.id === 'string' &&
        typeof p.label === 'string' &&
        Array.isArray(p.coordinates) &&
        p.coordinates.length === 2 &&
        p.coordinates.every(Number.isFinite) &&
        Math.abs(p.coordinates[0]) <= 180 &&
        Math.abs(p.coordinates[1]) <= 90,
    )
  )
    return
  const valid = doc.steps.every(
    (chapter, i) =>
      Array.isArray(chapter) &&
      chapter.every((step) => {
        if (step?.type === 'figure') return validFigure(step.item)
        if (step?.type === 'action') return typeof step.label === 'string'
        if (
          step?.type !== 'text' ||
          typeof step.value !== 'string' ||
          (step.follow != null && (!Number.isSafeInteger(step.follow) || !doc.options[i][step.follow])) ||
          (step.sectionId != null && typeof step.sectionId !== 'string')
        )
          return false
        return (
          !step.runs ||
          (Array.isArray(step.runs) &&
            step.runs.every((r) => {
              if (typeof r === 'string') return true
              if (
                typeof r?.text !== 'string' ||
                r.href !== undefined ||
                (r.color != null && !/^[0-9a-f]{6}$/i.test(r.color))
              )
                return false
              const a = r.action
              return (
                !a ||
                (typeof a === 'object' &&
                  ('chapter' in a
                    ? Number.isInteger(a.chapter) && !!doc.steps[a.chapter]
                    : 'category' in a && (a.category === null || typeof a.category === 'string')))
              )
            }))
        )
      }),
  )
  return valid ? doc : undefined
}

// A record never authorizes a file path. Only the active local area binds
// verified file readers, after the staging folder has moved to its final id.
type LocalAsset = () => Promise<string | undefined>
const readers = new WeakMap<DocumentArchive, Map<string, LocalAsset>>()
export function bindStoryMedia(doc: DocumentArchive, assets: Map<string, LocalAsset>) {
  readers.set(doc, assets)
}
export function localStoryAsset(doc: DocumentArchive, path: string) {
  return readers.get(doc)?.get(path)
}
