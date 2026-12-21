import type { StoryChapter } from '@/lib/mapApps/insights'
import {
  identifyScenes,
  localizeStory,
  readStoryLanguages,
  storyLocale,
} from '@pgmaps/geo-toolkit/stories/storyLanguage'
import { recipeBoundaryLabel } from '@/maps/scorebuilder/lib/recipeCatalogue'
import { validCamera } from '@/lib/mapApps/links'
import type { Place } from '@/lib/mapApps/places'
import { projectFile } from '../maps/projects'
import { site, withBase } from '../maps/source'
import type { Reader } from '../maps/source'

import { linkedBook } from '../projects/documents'
import { projectBook, factorWeights, isGlobeProject, type Package } from '../projects/book'

type ProjectRequest = {
  project?: string
  locale?: string
  facts?: { story?: string; guide?: { file: string; kind: string; revision?: string } }
}

// Only cache validated, versioned definitions in the interactive reader. Do
// not retain feature collections, computed models or offline version reads.
export function projectReader() {
  const recent = new Map<string, Package>()
  return (r: Reader, p: ProjectRequest) => readProject(r, p, recent)
}

export const readPublishedProject = projectReader()

export async function readProject(r: Reader, p: ProjectRequest, recent?: Map<string, Package>) {
  const guide = p.facts?.guide
  const file = guide?.file ?? p.facts?.story
  if (!file || !projectFile(file)) throw Error('Unknown story.')
  const path = '/data/projects/' + file + (guide?.revision ? '?v=' + guide.revision : '')
  const cached = guide?.revision && recent?.get(path)
  const raw = cached || (await r.json<Package>(path))
  if (r.signal.aborted) throw Error('Cancelled')
  if (
    !p.project ||
    raw.slug !== p.project ||
    (guide && guide.kind !== raw.kind) ||
    !Array.isArray(raw.scenes) ||
    (p.facts?.story && raw.workspace?.type !== 'story-map' && !isGlobeProject(raw))
  )
    throw Error('The guide does not match this project. Open the project on the web.')
  // Keep the revision cache in the original language. The toolkit translates
  // authored text and label properties without changing IDs or source URLs.
  let data = raw.workspace?.type === 'story-map' ? { ...raw, scenes: identifyScenes(raw.scenes) } : raw
  let language
  if (raw.workspace?.type === 'story-map' && raw.translations) {
    const languages = readStoryLanguages(data, raw)
    const current = storyLocale(languages, p.locale ?? Intl.DateTimeFormat().resolvedOptions().locale)
    const choices = [languages.defaultLocale ?? 'en', ...Object.keys(languages.translations ?? {})]
    language = { current, choices }
    data = localizeStory({ ...data, ...languages }, current)
  }
  const book = await linkedBook(r, data, projectBook(data))
  const { details, links, owner, status, files } = data
  const scenes = guideChapters(data, book?.scenes, book?.document)
  if (r.signal.aborted) throw Error('Cancelled')
  if (guide?.revision && recent) {
    recent.delete(path)
    recent.set(path, raw)
    if (recent.size > 12) recent.delete(recent.keys().next().value!)
  }
  return {
    book,
    language,
    title: data.title,
    // Generated preset chapters repeat the title. Keep those chapters intact
    // for the full reader and use the project's description on its first card.
    presetOverview:
      data.lab?.presetKey && data.slug.startsWith('score-preset-') && data.summary?.trim()
        ? { description: data.summary, boundary: recipeBoundaryLabel(data.lab.boundaryLevel) }
        : undefined,
    resources: {
      details,
      links: links?.flatMap(({ label, href }) => {
        const safe = projectLink(href)
        return safe ? [{ label, href: safe }] : []
      }),
      owner: owner ?? '',
      status: status ?? '',
      files: files ?? [],
    },
    scenes,
    weights: factorWeights(data.lab),
  }
}
export async function chapters(r: Reader, p: Place) {
  return (await readProject(r, p)).scenes
}
export function projectLink(href: string) {
  if (typeof href !== 'string') return
  try {
    const url = new URL(href, site)
    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return
    if (href.startsWith('/data/') && url.origin === new URL(site).origin) return withBase(href)
    if (url.protocol === 'https:' || url.origin === new URL(site).origin) return url.href
  } catch {
    return
  }
}
function guideChapters(data: Package, scenes = data.scenes, document?: string[][]): StoryChapter[] {
  if (!scenes.length) throw Error('This project has no guide available.')
  return scenes.map((s, i) => {
    if (!s || typeof s.text !== 'string' || typeof s.label !== 'string' || !s.label)
      throw Error('Missing project chapter.')
    const camera =
      s.camera && Array.isArray(s.camera.center)
        ? { lng: s.camera.center[0], lat: s.camera.center[1], z: s.camera.zoom }
        : undefined
    const callout = [s.callout?.label, s.callout?.value, s.callout?.detail]
      .filter((v) => typeof v === 'string' || typeof v === 'number')
      .join(' · ')
    return {
      kicker: s.kicker,
      document: document?.[i],
      title: s.title || s.label,
      label: s.label,
      text: s.text,
      paragraphs: s.paragraphs,
      focus: s.focus,
      callout,
      camera: camera && validCamera(camera) ? camera : undefined,
    }
  })
}

export function readingLines(scene: StoryChapter) {
  const lines = [
    scene.kicker,
    scene.label,
    scene.title,
    scene.text,
    ...(scene.paragraphs ?? []),
    scene.callout,
    scene.focus,
    ...(scene.document ?? []),
  ]
  return [...new Set(lines.filter((v): v is string => typeof v === 'string' && !!v.trim()))]
}
