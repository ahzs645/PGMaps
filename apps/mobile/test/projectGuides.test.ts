import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { projects } from '../src/maps/projects'
import { reader, type Reader } from '../src/maps/source'
import { chapters } from '../src/tools/story'
import { selectTool } from '../src/offline/toolSnapshots'
import { validCamera } from '@/lib/mapApps/links'
import type { Place } from '@/lib/mapApps/places'

const view = {
  camera: { lng: -122.75, lat: 53.914, z: 12 },
  bounds: [-123, 53, -122, 54] as [number, number, number, number],
}
function localJson(path: string) {
  return JSON.parse(readFileSync(new URL('../../../public' + path.split('?')[0], import.meta.url), 'utf8'))
}

function fixtureReader(read: (path: string) => unknown): Reader {
  return { ...reader(new AbortController().signal), json: async <T>(path: string) => read(path) as T }
}

async function checkGuide(r: Reader, place: Place) {
  const scenes = await chapters(r, place)
  expect(scenes.length, place.project).toBeGreaterThan(0)
  for (const scene of scenes) {
    expect(scene.label.trim(), place.project).toBeTruthy()
    expect(scene.title.trim(), place.project).toBeTruthy()
    expect(scene.text.trim(), place.project).toBeTruthy()
    if (scene.camera) expect(validCamera(scene.camera), place.project).toBe(true)
  }
  const saved = selectTool(view, 'projects', { kind: 'projects', story: place, chapters: scenes })
  const [offline] = JSON.parse(JSON.stringify(saved.places)) as Place[]
  expect(offline.project).toBe(place.project)
  expect(offline.facts?.chapters).toEqual(scenes)
  expect(offline.facts?.guide).toEqual(place.facts?.guide)
  return scenes
}

it('opens every local package with the correct revision and retains all published scenes offline', async () => {
  const r = fixtureReader(localJson)
  const entries = localJson('/data/projects/index.json').projects
  const { places } = await projects(r)
  expect(places).toHaveLength(entries.length)
  expect(new Set(places.map((p) => p.project)).size).toBe(entries.length)
  for (const [i, p] of places.entries()) {
    const entry = entries[i]
    const guide = p.facts?.guide
    expect(guide?.revision).toEqual(entry.revision)
    expect(p.project).toBe(entry.catalog.slug)
    const scenes = await checkGuide(r, p)
    const raw = localJson('/data/projects/' + entry.file)
    expect(scenes.length).toBe(Math.max(1, entry.catalog.sceneCount))
    if (!raw.scenes.length) expect(scenes[0].text).toBe(raw.summary)
    for (const [j, scene] of raw.scenes.entries()) {
      expect(scenes[j].text).toBe(scene.text)
      if (scene.camera) expect(scenes[j].camera, entry.file).toBeDefined()
    }
  }
})
it('rejects a mismatched guide and never accepts a path outside projects', async () => {
  const r = fixtureReader(() => ({
    projects: [
      { file: '../a.json', catalog: { slug: 'x' } },
      { file: 'x.json', catalog: { slug: '../a' } },
    ],
  }))
  expect((await projects(r)).places).toHaveLength(0)
  await expect(
    chapters(r, { project: 'other', layer: 'Stories', title: 'Other', detail: [], facts: { story: 'x.json' } }),
  ).rejects.toThrow(/match/)
})
it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'loads every published project through the mobile reader',
  async () => {
    const index = await reader(AbortSignal.timeout(30000)).json<{
      projects: { catalog: { slug: string; sceneCount: number } }[]
    }>('/data/projects/index.json')
    const { places } = await projects(fixtureReader(() => index))
    expect(places.map((p) => p.project)).toEqual(index.projects.map((entry) => entry.catalog.slug))
    expect(places.length).toBeGreaterThan(0)
    const problems: string[] = []
    let total = 0
    for (const [i, p] of places.entries()) {
      try {
        const scenes = await checkGuide(reader(AbortSignal.timeout(15000)), p)
        expect(scenes.length).toBe(Math.max(1, index.projects[i].catalog.sceneCount))
        total += scenes.length
      } catch (e) {
        problems.push(p.project + ' · ' + String(e))
      }
    }
    console.log('PGMaps guides', places.length, 'chapters including overviews', total)
    expect(problems).toEqual([])
  },
  300000,
)
