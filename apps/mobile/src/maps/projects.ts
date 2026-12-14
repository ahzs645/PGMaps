import { exampleCatalogue } from '@/maps/scorebuilder/lib/recipeCatalogue'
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
    sceneCount?: number
    region: string
    summary: string
    updated: string
    sourceNote: string
    catalogMetrics?: { label: string; value: string }[]
  }
}
export const exampleLayer = 'Index Lab examples'
const examples = new Map(exampleCatalogue.map((item) => [item.slug, item]))
const groups = new Map([
  ['map-story', 'Map stories'],
  ['index-preset', 'Index Lab presets'],
  ['research-pack', 'Research packs'],
  ['raster-story', 'Climate maps'],
])
// A title match should stay above incidental matches in the question and metadata.
export function orderProjects(matches: Place[], query: string) {
  const phrase = query.trim().toLowerCase()
  if (!phrase) return matches
  const byName = (p: Place) => Number(p.title.toLowerCase().includes(phrase))
  return matches.sort((a, b) => byName(b) - byName(a))
}

export const projectFile = (file: string) =>
  typeof file === 'string' && /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.json$/i.test(file)
export async function projects(r: Reader): Promise<Dataset> {
  const index = await r.json<{ projects: Entry[] }>('/data/projects/index.json')
  const places: Place[] = []
  for (const { catalog: c, file, revision } of index.projects) {
    if (!c || typeof c.slug !== 'string' || !/^[a-z0-9_-]+$/i.test(c.slug) || !projectFile(file)) continue
    const metrics = (c.catalogMetrics ?? []).map((m) => m.label + ' · ' + m.value)
    const recipe = c.kind === 'index-preset' ? examples.get(c.slug) : undefined
    places.push({
      title: c.title,
      project: c.slug,
      layer: recipe ? exampleLayer : (groups.get(c.kind) ?? c.kind),
      detail: [c.region, c.updated, c.summary, ...metrics, ...(recipe?.keywords ?? [])].filter(Boolean),
      facts: {
        story: c.kind === 'map-story' && c.sceneCount !== 0 ? file : undefined,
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
    note: 'Open a project to explore its map and guide. Save the guide to read offline.',
  }
}
