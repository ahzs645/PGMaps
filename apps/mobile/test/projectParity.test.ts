import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { PROJECT_COLLECTIONS, getCollectionForProject } from '@/lib/projectCollections'
import { sceneLayers, sceneCamera } from '@/lib/mapApps/projectScene'
import { normalizeProjectPackage } from '@/lib/projectPackages'
import { projects, orderProjects } from '../src/maps/projects'
import { reader } from '../src/maps/source'
import { archiveMap, validMap } from '../src/projects/archive'
import { chapterViews, projectBook, type Book } from '../src/projects/book'
import { readProject, projectLink } from '../src/tools/story'
import { computeScores, factorMap, validEdits } from '../src/projects/model'
import { SceneSources, featureDetails, explorerRows } from '../src/projects/sources'

function local(path: string) {
  const file = path
    .split('?')[0]
    .replace('/data/story-documents/prague/', '/../vendor/pgmaps-story-prague/')
    .replace('/data/ecolens/', '/../vendor/bcdatamapper/datascrapers/bc/ecolens/output/')
    .replace('/data/census/', '/../vendor/bcdatamapper/datascrapers/census/output/')
  const bytes = readFileSync(new URL('../../../public' + file, import.meta.url))
  return JSON.parse((file.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8'))
}
const r = { ...reader(new AbortController().signal), json: async <T>(path: string) => local(path) as T }
const read = (file: string) => local('/data/projects/' + file + '.json')
const get = (file: string) => projectBook(read(file))!
const styles = (book: Book) => sceneLayers(book, book.scenes[0], chapterViews(book, 0)[0].ids)
const pins: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

it('cross-checks every indexed web package and nested document against the Field reader', async () => {
  const { places } = await projects(r)
  const report = []
  for (const place of places) {
    const raw = local('/data/projects/' + place.facts!.guide!.file)
    const web = normalizeProjectPackage(raw)
    expect(web, raw.slug).toBeTruthy()
    const value = await readProject(r, place)
    const book = value.book!
    expect(book, raw.slug).toBeDefined()
    expect(book.workspace.layers.length, raw.slug).toBeGreaterThan(0)
    expect(value.scenes.length, raw.slug).toBe(Math.max(1, web!.scenes.length))
    const w = web!.workspace
    if (w?.type === 'story-map' && w.document) expect(book.options, raw.slug).toBeDefined()
    if (web!.lab) {
      expect(book.model?.recipe, raw.slug).toEqual(web!.lab)
      const available = new Set(book.views!.map((v) => v.ids[0].toLowerCase().replace(/^(factor-)|_/g, '')))
      for (const { key } of book.model!.factors)
        expect(available.has(key.toLowerCase().replace(/_/g, '')), raw.slug + ' ' + key).toBe(true)
    }
    const choices = book.scenes.flatMap((scene, i) =>
      chapterViews(book, i).map((choice) => {
        const chapter = choice.scene ?? scene
        const layers = sceneLayers(book, chapter, choice.ids)
        if (layers.length) expect(sceneCamera(book, chapter, choice, 390, 365), raw.slug).toBeDefined()
        if (w?.type === 'story-map') expect(layers.length, raw.slug).toBe(choice.ids.length)
        return layers.length
      }),
    )
    report.push({
      slug: raw.slug,
      title: raw.title,
      kind: web!.kind,
      folder: getCollectionForProject(raw.slug)?.title ?? '',
      workspace: w?.type ?? (web!.lab ? 'Index Lab' : web!.portalMap ? 'Climate portal' : 'Flight globe'),
      layout: w?.type === 'story-map' ? (w.document?.schema ?? w.options?.layout ?? 'default') : '',
      chapters: book.scenes.length,
      actions: web!.scenes.reduce((n, s) => n + (s.mapActions?.length ?? 0), 0),
      comparisons: web!.scenes.filter((s) => s.comparison).length,
      views: choices.length,
      media: book.media?.flat().length ?? 0,
      features: w?.type === 'map-explorer' ? w.features.map((f) => f.type).join(', ') : '',
      sources: book.workspace.layers
        .map((l) => l.format ?? 'geojson')
        .filter((f, i, a) => a.indexOf(f) === i)
        .join(', '),
      region: raw.lab?.boundaryLevel ?? '',
      surface: raw.lab?.mapSurface ?? '',
      points: raw.layers.some((l: { role?: string }) => l.role === 'points'),
      factors: book.model?.factors.length ?? 0,
      matched: book.model?.reference.length ?? 0,
      links: value.resources.links?.length ?? 0,
      files: value.resources.files.length,
    })
  }
  expect(report).toHaveLength(read('index').projects.length)
  if (process.env.PGMAPS_PROJECT_REPORT)
    writeFileSync(process.env.PGMAPS_PROJECT_REPORT, JSON.stringify(report, null, 2))
}, 30000)

it('uses the same folder order, search scope and featured items as the web', async () => {
  const { places } = await projects(r)
  for (const c of PROJECT_COLLECTIONS) {
    const members = orderProjects(places, '', c.slug)
    expect(members.map((p) => p.project)).toEqual(c.projectSlugs)
    expect(orderProjects([members[1]], 'partial', c.slug)).toEqual([members[1]])
  }
  expect(orderProjects(places, '')[0].project).toBe('flight-paths')
  expect(projectLink('javascript:alert(1)')).toBeUndefined()
  expect(projectLink('file:///private')).toBeUndefined()
  expect(projectLink('/projects/flight-paths')).toMatch(/\/projects\/flight-paths$/)
})

it('changes departure and destination and saves a real great circle', async () => {
  const b = get('flight-paths'),
    cache = new SceneSources(b)
  const [all, airports] = await cache.load(r, styles(b))
  expect(all.source?.features.length).toBe(airports.source!.features.length - 1)
  const layers = await cache.load(r, styles(b), undefined, { hub: 'JFK', destination: 'SYD' })
  expect(layers[1].source?.features).toHaveLength(2)
  const line = layers[0].source!.features[0]
  expect(line.geometry.type).toBe('LineString')
  expect(line.properties?.distance).toMatch(/km$/)
  expect(line.properties?.name).toContain('Sydney')
  expect(validMap(archiveMap(0, 'Route', { pins, layers })!)).toBe(true)
})

it('compares the two census values on all areas, swaps the paint and reads the archive only once', async () => {
  const b = get('prince-george-census'),
    cache = new SceneSources(b)
  let loads = 0
  const localReader = {
    ...r,
    json: async <T>(path: string) => {
      loads++
      expect(path).toBe('/data/linked-maps/prince-george.json.gz')
      // The release job installs Field alone. Use the actual atlas builder without writing web assets.
      return (await import('../../../standalone/atlas/scripts/build-census')).source as T
    },
  }
  const [a] = await cache.load(localReader, styles(b))
  const [other] = await cache.load(localReader, styles(b), undefined, { indicator: 'degree', compare: 'income' })
  expect(loads).toBe(1)
  expect(a.source!.features).toHaveLength(135)
  expect(a.controls![0].values.length).toBe(40)
  const p = a.source!.features[0].properties!,
    q = other.source!.features[0].properties!
  expect(p.comparison.split('\n').reverse().join('\n')).toBe(q.comparison)
  expect(p.color).not.toEqual(q.color)
  expect(featureDetails(other, q).detail).toContain('$')
  expect(explorerRows({ explorer: b.explorer, pins, layers: [other] })).toHaveLength(135)
  expect(archiveMap(0, 'Atlas', { pins, layers: [other] })?.frame.layers[0].controls).toBeUndefined()
})

it('joins only the relevant census chunks and recomputes the regional model with edited weights', async () => {
  const b = get('scorebuilder/example-climate-heat-vch-fh')
  const model = b.model!
  expect(model.rows.length).toBe(4347)
  expect(model.chunks!.length).toBeLessThan(21)
  expect(model.settings.climateHealth.region).toBe('vchFh')
  const [layer] = await new SceneSources(b).load(r, styles(b))
  expect(layer.source!.features).toHaveLength(model.rows.length)
  const edit = { weights: {}, categories: { exposure: 100, sensitivity: 0, adaptiveCapacity: 0 } }
  expect(validEdits(edit)).toBe(true)
  expect(validEdits({ ...edit, categories: { ...edit.categories, exposure: 0 } })).toBe(false)
  expect(computeScores(model, edit)[0].score).not.toBe(model.reference[0][1])
  const factor = b.views!.find((v) => v.ids[0].startsWith('factor-'))!
  const style = sceneLayers(b, b.scenes[0], factor.ids)[0]
  const mapped = factorMap(model, { style, source: layer.source })
  expect(mapped.source?.features[0].properties?.factorValue).toBeTruthy()
  expect(layer.source?.features[0].properties?.factorValue).toBeUndefined()
  const pg = get('scorebuilder/example-climate-heat-pg').model!
  expect(pg.settings.climateHealth.region).toBe('princeGeorge')
  expect(pg.reference.some(([, n]) => n > 0)).toBe(true)
}, 20000)

it('filters EcoLens records by title and category, with no silent reset when nothing matches', async () => {
  const b = get('ecolens'),
    cache = new SceneSources(b)
  const [all] = await cache.load(r, styles(b))
  const p = all.source!.features[0].properties!
  const [match] = await cache.load(r, styles(b), undefined, { query: p.name, category: p.dominant })
  expect(match.source!.features.length).toBeGreaterThanOrEqual(1)
  expect(match.source!.features.every((f) => f.properties?.dominant === p.dominant)).toBe(true)
  const [empty] = await cache.load(r, styles(b), undefined, { query: 'no-such-ecolens-item' })
  expect(empty.source!.features).toHaveLength(0)
  expect(empty.controls!.length).toBeGreaterThan(0)
})
it('excludes live operating polygons and portal imagery from offline copies', async () => {
  const b = get('bcts-operating-areas-lidar'),
    style = styles(b)[0]
  expect(archiveMap(0, 'Private', { pins, layers: [{ style, source: pins }] })).toBeUndefined()
  const portal = get('echoscreen-climate-health')
  const rivers = sceneLayers(portal, portal.scenes[0], ['rivers'])
  const layers = await new SceneSources(portal).load(r, rivers)
  expect(layers).toHaveLength(3)
  expect(layers.every((l) => l.raster?.tiles[0].includes('BBOX={bbox-epsg-3857}'))).toBe(true)
  expect(archiveMap(0, 'Streams', { pins, layers })).toBeUndefined()
})

it('restores the original climate settings only for unchanged legacy recipes', () => {
  const pkg = read('scorebuilder/example-climate-heat-pg')
  const expected = pkg.lab.climateHealth
  delete pkg.lab.climateHealth
  expect(normalizeProjectPackage(pkg)?.lab?.climateHealth).toEqual(expected)
  expect(projectBook(pkg)?.model?.settings.climateHealth).toEqual(expected)
  pkg.lab.weights['climateHealth.tmaxMean'] = 3
  expect(projectBook(pkg)?.model).toBeUndefined()
  expect(normalizeProjectPackage(pkg)?.lab?.climateHealth).toBeUndefined()
})
