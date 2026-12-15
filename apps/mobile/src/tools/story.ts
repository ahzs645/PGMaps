import type { StoryChapter } from '@/lib/mapApps/insights'
import { validCamera } from '@/lib/mapApps/links'
import type { Place } from '@/lib/mapApps/places'
import { projectFile } from '../maps/projects'
import { site, withBase } from '../maps/source'
import type { Reader } from '../maps/source'

import { linkedBook } from '../projects/documents'
import { projectBook, factorWeights, isGlobeProject, type Package } from '../projects/book'

export async function readProject(r: Reader, p: Place) {
  const guide = p.facts?.guide
  const file = guide?.file ?? p.facts?.story
  if (!file || !projectFile(file)) throw Error('Unknown story.')
  const path = '/data/projects/' + file + (guide?.revision ? '?v=' + guide.revision : '')
  const data = await r.json<Package>(path)
  if (
    !p.project ||
    data.slug !== p.project ||
    (guide && guide.kind !== data.kind) ||
    !Array.isArray(data.scenes) ||
    (p.facts?.story && data.workspace?.type !== 'story-map' && !isGlobeProject(data))
  )
    throw Error('The guide does not match this project. Open the project on the web.')
  const book = await linkedBook(r, data, projectBook(data))
  const { details, links, owner, status, files } = data
  return {
    book,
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
    scenes: guideChapters(data, book?.scenes, book?.document),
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
