import type { StoryChapter } from '@/lib/mapApps/insights'
import { validCamera } from '@/lib/mapApps/links'
import type { Place } from '@/lib/mapApps/places'
import { projectFile } from '../maps/projects'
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
  return {
    book: await linkedBook(r, data, projectBook(data)),
    scenes: guideChapters(data),
    weights: factorWeights(data.lab),
  }
}
export async function chapters(r: Reader, p: Place) {
  return (await readProject(r, p)).scenes
}
function guideChapters(data: Package): StoryChapter[] {
  if (!data.scenes.length) {
    if (!data.summary || !data.title) throw Error('This project has no guide available.')
    return [
      { title: data.title, label: 'Overview', text: data.summary, callout: '', focus: undefined, camera: undefined },
    ]
  }
  return data.scenes.map((s) => {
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
