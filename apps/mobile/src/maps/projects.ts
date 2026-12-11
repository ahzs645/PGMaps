import type { Place } from '@/lib/mapApps/places'
import type { Reader } from './source'
import type { Dataset } from './datasets'

interface Entry {
  file: string
  revision?: string
  catalog?: {
    slug: string
    title: string
    kind: string
    region: string
    summary: string
    updated: string
    sourceNote: string
    catalogMetrics?: { label: string; value: string }[]
  }
}
const groups = new Map([
  ['map-story', 'Map stories'],
  ['index-preset', 'Index Lab presets'],
  ['research-pack', 'Research packs'],
  ['raster-story', 'Climate maps'],
])
export const projectFile = (file: string) =>
  typeof file === 'string' && /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.json$/i.test(file)
export async function projects(r: Reader): Promise<Dataset> {
  const index = await r.json<{ projects: Entry[] }>('/data/projects/index.json')
  const places: Place[] = []
  for (const { catalog: c, file, revision } of index.projects) {
    if (!c || typeof c.slug !== 'string' || !/^[a-z0-9_-]+$/i.test(c.slug) || !projectFile(file)) continue
    const metrics = (c.catalogMetrics ?? []).map((m) => m.label + ' · ' + m.value)
    places.push({
      title: c.title,
      project: c.slug,
      layer: groups.get(c.kind) ?? c.kind,
      detail: [c.region, c.updated, c.summary, ...metrics].filter(Boolean),
      facts: {
        story: c.kind === 'map-story' ? file : undefined,
        guide: {
          file,
          kind: c.kind,
          updated: c.updated,
          source: c.sourceNote,
          metrics,
          revision: revision && /^[a-f0-9]{12}$/i.test(revision) ? revision : undefined,
        },
      },
    })
  }
  return {
    places,
    note: 'Open a project to read its guide or save a copy. Interactive layers and editing open on the web.',
  }
}
