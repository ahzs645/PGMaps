import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { PROJECT_COLLECTIONS, getCollectionForProject } from '@/lib/projectCollections'
import { sceneLayers, sceneCamera } from '@/lib/mapApps/projectScene'
import {
  changeProjectLayer,
  checkedProjectLayers,
  initialPortalOpacity,
  portalStack,
} from '@/lib/mapApps/projectPortal'
import { parseNumericRasterManifest, numericRasterColor } from '@/lib/mapApps/numericRaster'
import { phoneLink, readPhoneLink, readStoryLocation, webPath } from '@/lib/mapApps/links'
import { storyAddress, storyStart } from '../src/projects/storyLink'
import { normalizeProjectPackage } from '@/lib/projectPackages'
import { projects, orderProjects } from '../src/maps/projects'
import { reader } from '../src/maps/source'
import { archiveMap, validMap } from '../src/projects/archive'
import { selectedScene, comparisonViews, chapterViews, projectBook, type Book } from '../src/projects/book'
import { readingLines, readProject, projectLink } from '../src/tools/story'
import { computeScores, factorMap, validEdits, scoreMap } from '../src/projects/model'
import grids from '../src/projects/surfaces.generated'
import { gridInputs, gridRecipe, liveGrid, mobilityGrid } from '../src/projects/walkability'
import { foodTermVisible } from '../src/projects/indexPoints'
import { buildBcEnviroScreenMapView } from '@/maps/scorebuilder/lib/bcEnviroScreenMapView'
import { recordAction, loadRecords } from '../src/projects/explorerData'
import { fitsBuildingQuery } from '../src/projects/arcgis'
import { dividerPosition } from '../src/projects/divider'
import { portalFrame, projectArea, projectFrame } from '../src/projects/projectFrame'
import { climateSummary, ClimateBlocks } from '../src/projects/climate'
import { storyLinks, storyOpeningMode, storyStops, readingChoice } from '../src/projects/reading'
import { visibleRankings } from '@/maps/scorebuilder/lib/visibleRankings'
import { storyKey } from '../src/projects/legend'
import { SceneSources, featureDetails, explorerRows } from '../src/projects/sources'

function local(path: string) {
  const file = path
    .split('?')[0]
    .replace('/data/story-documents/prague/', '/../vendor/pgmaps-story-prague/')
    .replace('/data/ecolens/', '/../vendor/bcdatamapper/datascrapers/bc/ecolens/output/')
    .replace(
      '/data/erstat-hospitals.json',
      '/../vendor/bcdatamapper/data-sources/healthdata/erstat/output/erstat-hospitals.json',
    )
    .replace(
      '/data/bc-wait-specialists.json',
      '/../vendor/bcdatamapper/data-sources/healthdata/bc_wait_times/output/bc-wait-specialists.json',
    )
    .replace('/data/climate-vulnerability/', '/../vendor/bcdatamapper/datascrapers/bc/mhcca-cvi/output/')
    .replace(
      '/data/boundaries/StatCan/bc_fsa_2021.geojson.gz',
      '/../vendor/bcdatamapper/datascrapers/bc/boundaries/output/StatCan/bc_fsa_2021.geojson.gz',
    )
    .replace('/data/bc-power/', '/../vendor/bcdatamapper/datascrapers/bc/power/output/')
    .replace('/data/fallout/', '/../vendor/bcdatamapper/datascrapers/fallout/output/')
    .replace(
      '/data/health/msp-facilities.geojson',
      '/../vendor/bcdatamapper/datascrapers/health/msp-facilities/output/msp-facilities.geojson',
    )
    .replace('/data/census/', '/../vendor/bcdatamapper/datascrapers/census/output/')
  const bytes = readFileSync(new URL('../../../public' + file, import.meta.url))
  return JSON.parse((file.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8'))
}
const r = { ...reader(new AbortController().signal), json: async <T>(path: string) => local(path) as T }
const read = (file: string) => local('/data/projects/' + file + '.json')
const get = (file: string) => projectBook(read(file))!
const styles = (book: Book) => sceneLayers(book, book.scenes[0], chapterViews(book, 0)[0].ids)
const pins: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

it('follows measured tour stops in both directions and reaches a short final step', () => {
  // The first menu item may be an overview without its own paragraph.
  const tops: number[] = []
  tops[1] = 120
  tops[2] = 290
  tops[3] = 640
  expect([0, 60, 300, 500, 200].map((y) => readingChoice(tops, y, 200, 700))).toEqual([-1, 1, 2, 3, 1])
})

it('cross-checks every indexed web package and nested document against the Field reader', async () => {
  const { places } = await projects(r)
  const report = []
  const comparisons: string[] = []
  for (const place of places) {
    const raw = local('/data/projects/' + place.facts!.guide!.file)
    const web = normalizeProjectPackage(raw)
    expect(web, raw.slug).toBeTruthy()
    const destination = { id: 'projects' as const, project: raw.slug }
    expect(webPath(destination)).toBe('/projects/' + raw.slug)
    expect(readPhoneLink(phoneLink(destination))).toEqual(destination)
    const value = await readProject(r, place)
    const book = value.book!
    expect(book, raw.slug).toBeDefined()
    expect(book.workspace.layers.length, raw.slug).toBeGreaterThan(0)
    expect(value.scenes.length, raw.slug).toBe(Math.max(1, web!.scenes.length))
    if (raw.slug.startsWith('score-preset-')) {
      expect(value.presetOverview?.description, raw.slug).toEqual(web!.summary)
      expect(value.presetOverview?.boundary, raw.slug).toBeTruthy()
    } else expect(value.presetOverview, raw.slug).toBeUndefined()
    for (const [idx, scene] of web!.scenes.entries()) {
      const lines = readingLines(value.scenes[idx])
      for (const part of [scene.kicker, scene.title, scene.label, scene.text, scene.focus, ...(scene.paragraphs ?? [])])
        if (part?.trim()) expect(lines, raw.slug).toContain(part)
      for (const part of [scene.callout?.label, scene.callout?.value, scene.callout?.detail])
        if (part !== undefined && part !== null) expect(value.scenes[idx].callout, raw.slug).toContain(String(part))
    }
    const w = web!.workspace
    if (w?.type === 'story-map') expect(book.workspace.options, raw.slug).toEqual(w.options)
    if (w?.type === 'story-map' && !w.document) {
      for (const [index, scene] of web!.scenes.entries()) {
        const selection = storyAddress(book, index)
        expect(readStoryLocation(selection).scene, raw.slug).toBe(scene.id)
        const received = readPhoneLink(phoneLink({ ...destination, selection }))
        expect(storyStart(book, readStoryLocation(received?.selection)), raw.slug).toEqual({ index })
      }
    }
    if (w?.type === 'story-map' && w.options.layout === 'sidecar' && w.options.storyCover) {
      expect(book.cover, raw.slug).toMatchObject({ title: web!.title, summary: web!.summary })
      expect(storyOpeningMode(book)).toBe('half')
    }
    if (w?.type === 'area-explorer') expect(book.project?.workspace).toEqual(w)
    if (w?.type === 'story-map' && w.document) expect(book.options, raw.slug).toBeDefined()
    if (w?.type === 'story-map' && w.document) {
      expect(book.cover?.poster, raw.slug).toMatch(/^\/data\/story-documents\//)
      expect(storyOpeningMode(book)).toBe('half')
      expect(book.steps?.length, raw.slug).toBe(book.scenes.length)
      expect(
        book.steps!.flat().some((s) => s.type === 'text' && s.follow != null),
        raw.slug,
      ).toBe(true)
      for (const [chapter, flow] of book.steps!.entries()) {
        expect(
          flow.flatMap((s) => (s.type === 'figure' ? [s.item] : [])),
          raw.slug,
        ).toEqual(book.media![chapter])
        for (const step of flow) {
          if (step.type === 'text' && step.follow != null)
            expect(chapterViews(book, chapter)[step.follow], raw.slug).toBeDefined()
          if (step.type !== 'action') continue
          const action = step.action
          if ('choice' in action) expect(chapterViews(book, chapter)[action.choice], raw.slug).toBeDefined()
          else if ('chapter' in action) expect(book.scenes[action.chapter], raw.slug).toBeDefined()
          else if (action.category) expect(book.editorial?.categories.some((c) => c.id === action.category)).toBe(true)
        }
      }
      if (raw.slug === 'bc-rule-of-road') {
        expect(book.media![1].filter((m) => m.type === 'image' && m.expandable)).toHaveLength(2)
        expect(book.steps![2].flatMap((s) => (s.type === 'text' && s.follow != null ? [s.follow] : []))).toEqual([
          0, 1, 2, 3, 4,
        ])
      }
      if (raw.slug === 'example-prague') {
        expect(book.steps!.flat().some((s) => s.type === 'text' && s.credit && s.value.includes('Fleischmann'))).toBe(
          true,
        )
        for (const [i, flow] of book.steps!.entries()) {
          for (const step of flow) {
            if (step.type !== 'action' || !('choice' in step.action)) continue
            expect(chapterViews(book, i)[step.action.choice].label).toBe(step.label)
          }
        }
      }
      if (raw.slug === 'example-native-editorial') {
        expect(book.steps![1]).toContainEqual({ type: 'action', label: 'Select Cariboo', action: { category: '5950' } })
        expect(book.steps![1]).toContainEqual({ type: 'action', label: 'zoom closer', action: { choice: 1 } })
        expect(book.steps![1]).toContainEqual({ type: 'action', label: 'Continue to diagrams', action: { chapter: 2 } })
      }
      expect(
        value.scenes.some((s) => s.document?.length),
        raw.slug,
      ).toBe(true)
      for (const scene of value.scenes)
        expect(scene.document?.join(' ')).not.toMatch(/<\/?(?:a|p|span|div|em|strong)\b/i)
    }
    if (web!.lab) {
      expect(book.model?.recipe, raw.slug).toEqual(web!.lab)
      const available = new Set(book.views!.map((v) => v.ids[0].toLowerCase().replace(/^(factor-)|_/g, '')))
      for (const { key } of book.model!.factors)
        expect(available.has(key.toLowerCase().replace(/_/g, '')), raw.slug + ' ' + key).toBe(true)
    }
    for (const [i, scene] of book.scenes.entries()) {
      for (const pair of comparisonViews(book, i, '5950')) {
        comparisons.push(raw.slug)
        expect(pair[0].label).not.toEqual(pair[1].label)
        for (const view of pair) {
          expect(sceneLayers(book, view.scene, view.ids).length).toBeGreaterThan(0)
          const camera = sceneCamera(book, view.scene, view, 390, 650)
          expect(camera).toBeDefined()
          if (raw.slug === 'example-prague') expect(camera?.z).toBe(view.scene.camera!.zoom)
          if (book.editorial) expect(view.scene.highlights?.[0].values).toEqual(['5950'])
        }
      }
      if (scene.interaction) {
        const links = storyLinks(book.scenes, scene.interaction)
        expect(links, raw.slug).toHaveLength(scene.interaction.items.length)
        expect(
          links.map((link) => link.chapter),
          raw.slug,
        ).toEqual(web!.scenes[i].interaction?.items.map((item) => web!.scenes.findIndex((s) => s.id === item.sceneId)))
      }
    }
    const choices = book.scenes.flatMap((scene, i) =>
      chapterViews(book, i).map((choice) => {
        const chapter = choice.scene ?? scene
        const layers = sceneLayers(book, chapter, choice.ids)
        for (const layer of layers) {
          // The native style bridge rejects undefined entries in expressions.
          for (const paint of [layer.fillColor, layer.lineColor, layer.lineWidth, layer.fillOpacity])
            expect([paint].flat(Infinity), raw.slug + ' · ' + layer.layer.id).not.toContain(undefined)
        }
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
      workspace:
        w?.type ?? web!.researchMap ?? (web!.lab ? 'Index Lab' : web!.portalMap ? 'Climate portal' : 'Flight globe'),
      layout: w?.type === 'story-map' ? (w.document?.schema ?? w.options?.layout ?? 'default') : '',
      chapters: book.scenes.length,
      actions: web!.scenes.reduce((n, s) => n + (s.mapActions?.length ?? 0), 0),
      comparisons: book.scenes.reduce((count, _, i) => count + comparisonViews(book, i, null).length, 0),
      stops: book.scenes.reduce((count, _, i) => count + storyStops(book, i).length, 0),
      actionsInText: book.steps?.flat().filter((step) => step.type === 'action').length ?? 0,
      interactions: book.scenes.filter((s) => s.interaction).length,
      interactionTypes: [...new Set(book.scenes.flatMap((s) => (s.interaction ? [s.interaction.type] : [])))],
      presentation: w?.type === 'story-map' ? w.options : undefined,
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
      overlays: book.workspace.layers
        .filter((l) => ['mobility-grid', 'food-facilities', 'air-monitors'].includes(l.id))
        .map((l) => l.id),
      links: value.resources.links?.length ?? 0,
      files: value.resources.files.length,
    })
  }
  expect(comparisons.filter((slug) => slug === 'example-prague')).toHaveLength(4)
  expect(comparisons).toEqual(
    expect.arrayContaining([
      'example-native-editorial',
      'bc-rule-of-road',
      'example-sidecar-docked',
      'example-sidecar-floating',
      'example-sidecar-slideshow',
      'example-sidecar-mixed',
    ]),
  )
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

it('keeps fallout lines and sites separate and searches the same notes as the web map', async () => {
  const book = get('fallout')
  const cache = new SceneSources(book)
  const [lines, sites] = await cache.load(r, styles(book))
  expect(lines.source?.features).toHaveLength(308)
  expect(sites.source?.features).toHaveLength(1439)
  const layers = await cache.load(r, styles(book), undefined, { province: 'Quebec', query: 'Barrage Bourques' })
  expect(explorerRows({ explorer: book.explorer, pins, layers }).map((row) => row.title)).toEqual([
    'FRP NC2',
    'Radio: Barrage Bourques - Noranda',
  ])
  const empty = await cache.load(r, styles(book), undefined, { province: 'Alberta', query: 'Barrage Bourques' })
  expect(explorerRows({ explorer: book.explorer, pins, layers: empty })).toEqual([])
})

it('matches cumulative and single-year MSP payments for a searched hospital', async () => {
  const book = get('msp')
  const cache = new SceneSources(book)
  const filters = { query: 'Vancouver General Hospital', payeeType: 'hospital' }
  const [all] = await cache.load(r, styles(book), undefined, filters)
  // Two payees match the same provider location. Keep their payments separate.
  expect(all.source?.features).toHaveLength(2)
  expect(all.source?.features[0].properties?.detail).toContain('$285.3M')
  expect(all.summary).toContain('$315.2M')
  const [year] = await cache.load(r, styles(book), undefined, { ...filters, year: '2024' })
  expect(year.source?.features[0].properties?.detail).toContain('$29.5M')
  expect(year.summary).toBe('$33.6M · Fiscal year 2024/2025')
  const [empty] = await cache.load(r, styles(book), undefined, { ...filters, payeeType: 'clinic' })
  expect(empty.source?.features).toEqual([])
})

it('classifies all mapped postal areas before searching and respects the survey minimum', async () => {
  const book = get('climate-vulnerability')
  const cache = new SceneSources(book)
  const [all] = await cache.load(r, styles(book))
  expect(all.source?.features).toHaveLength(191)
  const [area] = await cache.load(r, styles(book), undefined, { query: 'V2L' })
  expect(area.legend).toEqual(all.legend)
  expect(area.source?.features).toHaveLength(1)
  expect(area.source?.features[0].properties?.detail).toContain('6.96')
  const [held] = await cache.load(r, styles(book), undefined, { query: 'V2L', score: 'anxiety', minimum: '10' })
  expect(held.source?.features[0].properties?.detail).toContain('Held back')
  const [input] = await cache.load(r, styles(book), undefined, { query: 'V2L', input: 'pm25_fsa_avg10yr_2020' })
  expect(input.source?.features[0].properties?.value).toBeTypeOf('number')
})

it('opens BC Power with the same layers, voltage bands and tap fields as the gallery', async () => {
  const book = get('bc-power')
  const views = chapterViews(book, 0)
  expect(views[0].ids).toEqual(
    read('bc-power')
      .layers.filter((l: { checked: boolean }) => l.checked)
      .map((l: { id: string }) => l.id),
  )
  const catalogue = local('/data/bc-power/sources.json')
  const ids = catalogue.sources.flatMap((s: { layers: string[] }) => s.layers.map((id) => 'power-' + id))
  expect(
    views
      .slice(1)
      .map((v) => v.ids[0])
      .sort(),
  ).toEqual(ids.sort())
  const cache = new SceneSources(book)
  async function show(id: string) {
    const view = views.find((v) => v.ids.length === 1 && v.ids[0] === id)!
    return (await cache.load(r, sceneLayers(book, book.scenes[0], view.ids)))[0]
  }
  const lines = await show('power-lines')
  expect(lines.style.lineColor).toContain('230000')
  expect(lines.legend?.at(-1)?.label).toBe('Unknown voltage')
  const shared = lines.source!.features.find((f) => f.properties?.VOLTAGE?.includes(';'))!
  expect(featureDetails(lines, shared.properties!).detail).toContain(shared.properties!.VOLTAGE)
  const city = await show('power-pg-poles')
  expect(city.source?.features.length).toBeGreaterThan(2500)
  expect(featureDetails(city, { ASSETID: '123', HOLDER: 'private' }).detail).not.toContain('private')
  const province = await show('power-transmission')
  expect(featureDetails(province, { VOLTAGE: 123 }).detail).not.toContain('123')
})
it('keeps ER and surgery records in separate views and only requests the selected snapshot', async () => {
  const book = get('wait-times')
  const cache = new SceneSources(book)
  const paths: string[] = []
  const source = {
    ...r,
    json: async <T>(path: string) => {
      paths.push(path)
      return r.json<T>(path)
    },
  }
  const [all] = await cache.load(source, styles(book))
  expect(all.source?.features).toHaveLength(822)
  const [er] = await cache.load(source, styles(book), undefined, { province: 'BC', query: 'Prince George' })
  expect(er.source?.features[0].properties?.name).toBe('Prince George Regional Hospital')
  expect(paths).toEqual(['/data/erstat-hospitals.json'])
  const surgery = sceneLayers(book, book.scenes[0], chapterViews(book, 0)[1].ids)
  const [bc] = await cache.load(source, surgery)
  expect(bc.source?.features).toHaveLength(59)
  const [pg] = await cache.load(source, surgery, undefined, { query: 'Prince George' })
  expect(pg.source?.features).toHaveLength(2)
  expect(pg.source?.features[0].properties?.detail).toContain('Median P90')
  expect(paths).toEqual(['/data/erstat-hospitals.json', '/data/bc-wait-specialists.json'])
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
  const [shared] = await cache.load(localReader, styles(b), undefined, { datasets: 'degree,income' })
  expect(shared.controls!.map((choice) => choice.selected)).toEqual(['degree', 'income'])
  expect(shared.legend).toEqual(other.legend)
  const { source } = await import('../../../standalone/atlas/scripts/build-census')
  const { prepareComparison } = await import('@pgmaps/atlas/model')
  const { linkedColumns } = await import('@/maps/project-linked/linkedAreas')
  const model = prepareComparison(source, 'degree,income')
  const columns = linkedColumns(model.metrics, model.selection)
  expect(columns.map((c) => c.metric.id)).toEqual(['degree', 'income'])
  expect(columns.map((c) => c.exportHeader.slice(-3))).toEqual(['(%)', '($)'])
  const row = model.tracts.find((t) => t.name === '59530059')!
  expect(columns.map((c) => c.value(row))).toEqual([0, null])
  expect(prepareComparison(source, 'unknown,degree').selection).toEqual(model.defaults)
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

it('reads an IEA snapshot and filters by market without matching substrings in other markets', async () => {
  const book = get('iea-data-centres')
  const base = { hub_name: 'Port', longitude: 1, latitude: 3, type: 'less', value: null }
  const input = {
    hubs: [
      { ...base, market: 'US' },
      { ...base, market: 'Australia' },
    ],
  }
  const source = {
    ...r,
    json: async <T>(path: string) => {
      expect(path).toBe('/data/projects/iea-data-centres/hubs.json.gz')
      return input as T
    },
  }
  const [layer] = await new SceneSources(book).load(source, styles(book), undefined, { query: 'US' })
  expect(layer.summary).toBe('1 hub record · 1 market')
  expect(layer.source!.features).toHaveLength(1)
  expect(layer.source!.features[0].properties!.detail).toContain('Capacity unreported')
})

it('filters EcoLens records by title and category, with no silent reset when nothing matches', async () => {
  const b = get('ecolens'),
    cache = new SceneSources(b)
  const [all] = await cache.load(r, styles(b))
  const p = all.source!.features[0].properties!
  const [match] = await cache.load(r, styles(b), undefined, { query: p.name, category: p.dominant })
  expect(match.source!.features.length).toBeGreaterThanOrEqual(1)
  expect(match.source!.features.every((f) => f.properties?.dominant === p.dominant)).toBe(true)
  expect(all.facets?.ranking).toMatchObject({ title: 'Story pins', limit: 15 })
  expect(all.facets?.filtered).toBe(false)
  expect(all.facets?.locations).toHaveLength(all.source!.features.length)
  expect(all.facets?.types.every((t, i, types) => t.count > 0 && (!i || types[i - 1].count >= t.count))).toBe(true)
  const preview = recordAction({}, 'preview', p.id)
  const [pin] = await cache.load(r, styles(b), undefined, preview)
  expect(pin.facets?.preview).toBe(p.id)
  expect(pin.facets?.filtered).toBe(false)
  expect(pin.facets?.locations.find((l) => l.id === p.id)?.selected).toBe(true)
  expect(pin.source?.features).toHaveLength(all.source!.features.length)
  expect(recordAction(preview, 'preview', p.id).preview).toBe('')
  const excluded = recordAction({}, 'exclude', p.id)
  const [reduced] = await cache.load(r, styles(b), undefined, excluded)
  expect(reduced.facets?.filtered).toBe(true)
  expect(reduced.facets?.locations.find((l) => l.id === p.id)?.excluded).toBe(true)
  expect(reduced.source?.features).toHaveLength(all.source!.features.length - 1)
  const focus = { ...excluded, ...recordAction(excluded, 'focus', p.id) }
  const [selected] = await cache.load(r, styles(b), undefined, focus)
  expect(selected.source?.features).toHaveLength(1)
  expect(selected.summary).toContain('1 story ·')
  expect(selected.facets?.locations.find((l) => l.id === p.id)).toMatchObject({ selected: true, excluded: false })
  const [restored] = await cache.load(r, styles(b), undefined, { ...focus, ...recordAction(focus, 'focus', p.id) })
  expect(restored.facets?.filtered).toBe(false)
  expect(restored.source?.features).toHaveLength(all.source!.features.length)
  const [empty] = await cache.load(r, styles(b), undefined, { query: 'no-such-ecolens-item', category: p.dominant })
  expect(empty.source!.features).toHaveLength(0)
  expect(empty.search).toBeTruthy()
  expect(empty.facets!.types).toMatchObject([{ id: p.dominant, count: 0, selected: true }])
  expect(empty.facets!.locations).toHaveLength(0)
})
it('starts the climate portal with its checked heat surface and offers every other grid', () => {
  const pkg = read('echoscreen-climate-health')
  const choices = chapterViews(projectBook(pkg)!, 0)
  expect(choices[0].ids).toEqual(
    pkg.layers.filter((l: { checked: boolean }) => l.checked).map((l: { id: string }) => l.id),
  )
  for (const { id } of pkg.portalMap.rasterLayers) expect(choices.some((v) => v.ids.includes(id))).toBe(true)
})

it('shares the climate stack, pixel colour and opacity with the web and reuses visible blocks', async () => {
  const b = get('echoscreen-climate-health')
  const { layers, portalMap } = b.project!
  const initial = checkedProjectLayers(layers)
  expect(initialPortalOpacity(portalMap)).toBe(100)
  expect(changeProjectLayer(layers, initial, 'topo')).toBe(initial)
  const added = changeProjectLayer(layers, initial, 'precip-change')
  expect(portalStack(portalMap!, added).top?.id).toBe('precip-change')
  expect(portalStack(portalMap!, added).context.filter((l) => l.id === 'rivers')).toHaveLength(3)
  const noRivers = changeProjectLayer(layers, added, 'rivers')
  expect(portalStack(portalMap!, noRivers).context.some((l) => l.id === 'rivers')).toBe(false)
  const visible = (selection: Set<string>) =>
    sceneLayers(
      b,
      b.scenes[0],
      [...selection].filter((id) => ['hot-days-future', 'precip-change', 'rivers'].includes(id)),
    )
  const cache = new SceneSources(b)
  const calls: string[] = []
  const source = {
    ...r,
    geo: async (path: string) => {
      calls.push(path)
      return local(path).features
    },
  }
  const frame = { layers: await cache.load(source, visible(initial)), pins }
  const cell = frame.layers[0].source!.features[0].properties!
  const manifest = parseNumericRasterManifest(local(frame.layers[0].style.layer.data))
  const [red, green, blue, alpha] = numericRasterColor(manifest.style, cell.value)
  expect(cell.climateColor).toBe('rgba(' + [red, green, blue, alpha / 255].join(',') + ')')
  const faded = portalFrame(frame, portalMap!, 35)
  expect(faded.layers[0].style.fillOpacity).toBe(0.35)
  expect(faded.layers[0].source).toBe(frame.layers[0].source)
  expect(faded.layers[1]).toBe(frame.layers[1])
  const both = await cache.load(source, visible(added))
  expect(both[0].source).toBe(frame.layers[0].source)
  expect((await cache.load(source, visible(noRivers)))[1].source).toBe(both[1].source)
  expect(calls.length).toBe(new Set(calls).size)
})

it('guards the authored snow zoom before any request and identifies the displayed period and cell size', async () => {
  const project = read('index').projects.find(
    (entry: { catalog: { slug: string } }) => entry.catalog.slug === 'bc-climate-precipitation-as-snow',
  )
  const book = projectBook(local('/data/projects/' + project.file))!
  const layer = styles(book)[0]
  const view = {
    camera: { lng: -122, lat: 53, z: 6.9 },
    bounds: [-123, 52, -121, 54] as [number, number, number, number],
  }
  const blocked = {
    ...r,
    get: async () => {
      throw Error('unexpected request')
    },
  }
  await expect(new ClimateBlocks().surface(blocked, layer, view)).rejects.toThrow(/level 7/)
  const cache = new ClimateBlocks()
  const next = { ...view, camera: { ...view.camera, z: 7 } }
  let requests = 0
  const retry = {
    ...r,
    get: async () => new Response(++requests === 1 ? '{' : JSON.stringify({ products: [] })),
  }
  await expect(cache.surface(retry, layer, next)).rejects.toThrow(/climate metadata/)
  await expect(cache.surface(retry, layer, next)).rejects.toThrow(/Unknown climate product/)
  expect(requests).toBe(2)
  const summary = climateSummary(layer, {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [0, 0.01],
              [0.01, 0.01],
              [0.01, 0],
              [0, 0],
            ],
          ],
        },
      },
    ],
  })
  expect(summary).toContain('1971-2000')
  expect(summary).toContain('mm · 0.01° × 0.01° · Zoom 7+')
})

it('opens the four published grid recipes with their own web worker surfaces', () => {
  const grids = read('index').projects.flatMap(({ file }: { file: string }) => {
    const pkg = local('/data/projects/' + file)
    if (pkg.lab?.mapSurface !== 'source') return []
    const book = projectBook(pkg)!
    expect(
      styles(book).some((s) => s.layer.id === 'mobility-grid'),
      pkg.slug,
    ).toBe(true)
    const grid = mobilityGrid(pkg.slug)
    expect(grid.features.length).toBeGreaterThan(1000)
    expect(grid.features.every((f) => f.geometry.type === 'Polygon' && f.properties?.band)).toBe(true)
    return [grid.features.length]
  })
  expect(grids.length).toBeGreaterThan(0)
  expect(new Set(grids).size).toBeGreaterThan(1)
})

it('keeps scores available when a facility layer fails and disables the layer for zero weight', async () => {
  const book = get('scorebuilder/preset-food-safety-access')
  expect(foodTermVisible(book.model!, { weights: {} })).toBe(true)
  expect(foodTermVisible(book.model!, { weights: { foodRiskScore: 0 } })).toBe(false)
  const layers = await new SceneSources(book).load(
    {
      ...r,
      raw: async () => {
        throw Error('Unavailable')
      },
    },
    styles(book),
  )
  expect(layers[0].source?.features.length).toBeGreaterThan(0)
  expect(layers.find((l) => l.style.layer.id === 'food-facilities')?.warning).toBeTruthy()
})

it('shares the BC EnviroScreen variable, colour bins and area details with the web', async () => {
  const book = get('scorebuilder/preset-bc-enviro-screen-reconstruction')
  const model = book.model!
  const scores = computeScores(model)
  const expected = buildBcEnviroScreenMapView(scores, 'landscapeBurdenScore', 6)
  const [layer] = await new SceneSources(book).load(r, styles(book))
  const painted = scoreMap(scores, layer.source!, layer.style.layer.idProperty, model, 'landscapeBurdenScore', 6)
  expect(painted.legend.slice(0, 6)).toEqual(expected.bands.map(({ color, label }) => ({ color, label })))
  for (const [id, color] of Object.entries(expected.regionFillColors)) {
    const reading = painted.readings[id.split(':').at(-1)!]
    expect(reading.color).toBe(color)
    expect(reading.detail).toContain(expected.label)
  }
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

it('matches the published grid for every walkability preset and recomputes edited weights', async () => {
  const inputs = gridInputs()
  const signal = new AbortController().signal
  expect(Object.keys(grids.bySlug)).toHaveLength(4)
  for (const slug of Object.keys(grids.bySlug)) {
    const model = get('scorebuilder/' + slug.replace(/^score-/, '')).model!
    const grid = await liveGrid(inputs, gridRecipe(model, { weights: {} }), signal)
    const published = JSON.parse(gunzipSync(Buffer.from(grids.grids[grids.bySlug[slug]], 'base64')).toString())
    expect(JSON.stringify(grid.rle) === JSON.stringify(published.rle), slug).toBe(true)
  }
  const model = get('scorebuilder/preset-pedestrian-network-study-mi').model!
  const recipe = gridRecipe(model, { weights: {} })
  const orig = await liveGrid(inputs, recipe, signal)
  const changed = await liveGrid(inputs, { ...recipe, factorWeights: { ...recipe.factorWeights, A2: 0 } }, signal)
  expect(changed.bandCounts).not.toEqual(orig.bandCounts)
  const abort = new AbortController()
  abort.abort()
  await expect(liveGrid(inputs, recipe, abort.signal)).rejects.toThrow('Cancelled')
}, 30000)

it('uses the same location, category and decade facets for map taps, rings and publication results', async () => {
  const pkg = read('nechako-watershed-research-portal')
  const book = projectBook(pkg)!
  const style = styles(book).find((s) => s.layer.id === 'records')!
  const submissions = [
    {
      title: 'Fish',
      resourceTypeMain: 'report',
      decade: 2020,
      publicationYear: 2021,
      locationIds: ['mackenzie', 'prince_george'],
    },
    {
      title: 'Lake',
      resourceTypeMain: 'journalArticle',
      decade: 2020,
      publicationYear: 2022,
      locationIds: ['mackenzie'],
    },
    {
      title: 'River',
      resourceTypeMain: 'report',
      decade: 1990,
      publicationYear: 1995,
      locationIds: ['nechako_watershed'],
    },
    {
      title: 'Basin',
      resourceTypeMain: 'document',
      decade: 1990,
      publicationYear: 1991,
      locationIds: ['prince_george'],
    },
  ]
  const sites = ['mackenzie', 'prince_george'].map((id, i) => ({
    id,
    name: id,
    coordinates: { lat: 54 + i, lon: -122 },
  }))
  const paint = await loadRecords(
    { ...r, json: async <T>(path: string) => (path.includes('locations.') ? sites : submissions) as T },
    pkg.workspace,
  )
  const original = paint(style, {})
  expect(original.facets?.ranking).toMatchObject({ title: 'Locations', limit: 30 })
  expect(original.facets?.locations.map((l) => l.count)).toEqual([2, 2])
  const without = recordAction({}, 'exclude', 'prince_george')
  const reduced = paint(style, without)
  expect(reduced.summary).toContain('2 publications · 1 location ·')
  expect(reduced.facets?.locations.find((l) => l.id === 'prince_george')?.excluded).toBe(true)
  expect(paint(style, recordAction(without, 'exclude', 'prince_george')).summary).toBe(original.summary)
  const report = recordAction({}, 'category', 'report')
  expect(paint(style, report).summary).toContain('2 publications')
  const both = recordAction(report, 'category', 'journalArticle')
  const matched = paint(style, { ...both, list: 'all' })
  expect(matched.records?.rows).toHaveLength(3)
  expect(matched.summary).toContain('1 regional only')
  expect(matched.facets?.region?.count).toBe(1)
  expect(matched.records?.rows.find((r) => r.title === 'Fish')?.sites.map((site) => site.id)).toEqual([
    'mackenzie',
    'prince_george',
  ])
  expect(matched.source?.features.find((f) => f.properties?.id === 'mackenzie')?.properties).toMatchObject({
    record0: 1,
    record1: 1,
    count: 2,
  })
  const focus = { ...both, ...recordAction(both, 'focus', 'mackenzie') }
  const row = paint(style, focus)
  const fromMenu = { ...both, ...recordAction(both, 'list', 'at:mackenzie') }
  expect(fromMenu).toEqual(focus)
  expect(paint(style, fromMenu).summary).toContain('2 publications')
  expect(recordAction(fromMenu, 'list', 'at:mackenzie')).toMatchObject({ location: 'mackenzie' })
  const resetList = { ...fromMenu, ...recordAction(fromMenu, 'list', 'all') }
  expect(paint(style, resetList).records?.rows).toHaveLength(3)
  expect(paint(style, resetList).summary).toEqual(matched.summary)
  expect(row.records?.rows).toHaveLength(2)
  expect(row.summary).toContain('2 locations')
  expect(row.summary).toContain('1991–2022')
  expect(
    paint(style, { ...focus, ...recordAction(focus, 'exclude', 'prince_george') }).records?.rows.map((v) => v.title),
  ).toEqual(['Lake'])
  const old = paint(style, { ...both, decade: '1990', list: 'regional' })
  expect(old.records?.rows.map((v) => v.title)).toEqual(['River'])
  expect(old.summary).toContain('1 publication · 0 locations')
  expect(old.facets?.decades.map((v) => v.total)).toEqual([1, 2])
  expect(old.source?.features).toHaveLength(0)
  expect(recordAction(focus, 'focus', 'mackenzie').location).toBe('')
  const timeline = paint(style, { ...both, timeline: 'on', decade: '1990', list: 'all' })
  expect(timeline.records?.rows.map((r) => r.title)).toEqual(['Fish', 'Lake'])
  expect(timeline.facets?.decades.find((d) => d.selected)?.decade).toEqual(2020)
  expect(paint(style, { timeline: 'on', timelineDecade: '1990' }).summary).toContain('2 publications')
  expect(book.initiallyHidden).toEqual(['watershed'])
})

// Opt-in integration run. Exercise the same source joins, colour, legend and tap
// resolution as Field, including non-default view choices. No network in CI.
it('only reloads building details for local, nonempty comparison areas', () => {
  expect(fitsBuildingQuery([14.411, 50.081, 14.423, 50.09])).toBe(true)
  expect(fitsBuildingQuery([14.411, 50.081, 14.511, 50.09])).toBe(false)
  expect(fitsBuildingQuery([14.411, 50.081, 14.411, 50.09])).toBe(false)
})

it('keeps the swipe target within the map on narrow screens and after a resize', () => {
  expect(dividerPosition(402, 201)).toBe(201)
  expect(dividerPosition(402, -12)).toBe(22)
  expect(dividerPosition(402, 874)).toBe(380)
  expect(dividerPosition(36, 4)).toBe(18)
  expect(dividerPosition(0, 120)).toBe(0)
})

it.skipIf(process.env.PGMAPS_LIVE_PROJECT_VIEWS !== '1')(
  'loads each configured project view and checks features after a layer toggle',
  async () => {
    const path = process.env.PGMAPS_VIEW_REPORT
    if (path) writeFileSync(path, '')
    const failures: string[] = []
    // A published story can precede the checkout. Never let an absent slug
    // look like a passing run with no views exercised.
    const catalogue = () => (process.env.PGMAPS_PUBLISHED_PROJECTS === '1' ? reader(AbortSignal.timeout(45000)) : r)
    const { places } = await projects(catalogue())
    const selection: string | undefined = process.env.PGMAPS_VIEW_ONLY
    const requested = selection
      ?.split(',')
      .map((slug) => slug.trim())
      .filter(Boolean)
    const exercised = new Set<string>()
    const cache = new Map<string, string>()
    for (const place of places) {
      const slug = place.project!
      if (requested && !requested.includes(slug)) continue
      const { book } = await readProject(catalogue(), place)
      if (!book) throw Error(slug)
      const results = book.model ? visibleRankings(computeScores(book.model)) : undefined
      const sources = new SceneSources(book)
      for (const [index] of book.scenes.entries()) {
        for (const [choice, view] of chapterViews(book, index).entries()) {
          const id = [slug, index + 1, choice + 1].join('/')
          const scene = selectedScene(book, index, view, null)
          const target = sceneCamera(book, scene, view, 402, 380)
          const styles = sceneLayers(book, scene, view.ids)
          const row = {
            id,
            section: scene.label,
            view: view.label,
            layers: styles.length,
            features: 0,
            taps: 0,
            legend: 0,
            tiles: 0,
            zoomed: false,
            error: '',
          }
          try {
            const source = reader(AbortSignal.timeout(45000))
            const live = {
              ...source,
              json: async <T>(url: string) => {
                const hit = cache.get(url)
                if (hit) return JSON.parse(hit) as T
                const data = await source.json<T>(url)
                const text = JSON.stringify(data)
                if (text.length <= 10000000) {
                  if (cache.size > 48) cache.delete(cache.keys().next().value!)
                  cache.set(url, text)
                }
                return data
              },
            }
            const area = projectArea(styles, target)
            if (styles.length && !area) throw Error('No camera')
            const min = Math.max(0, ...styles.map((s) => s.layer.climate?.minZoom ?? 0))
            if (area && area.camera.z < min) {
              area.camera = { ...area.camera, z: min }
              row.zoomed = true
            }
            const layers = await sources.load(live, styles, area)
            if (styles.length && !layers.length) throw Error('Missing map layers')
            const frame = projectFrame(book, scene, layers, results)
            const key = storyKey(frame)
            row.legend = key.length
            if (key.some((e) => !e.label?.trim() || !e.color)) throw Error('Missing legend text or colour')
            const hidden = frame.layers[0]?.style.layer.id
            const reduced = frame.layers.filter((l) => l.style.layer.id !== hidden)
            if (hidden && reduced.length >= frame.layers.length) throw Error('Layer was not hidden')
            if (!reduced.length && storyKey({ ...frame, layers: reduced }).length) throw Error('Stale legend')
            for (const layer of frame.layers) {
              if (layer.warning) throw Error(layer.warning)
              if (layer.raster || layer.style.layer.format === 'pmtiles') {
                row.tiles++
                continue
              }
              if (!layer.source) throw Error('Missing source ' + layer.style.label)
              const features = layer.source.features
              row.features += features.length
              const f = features.find((f) => f.geometry && f.properties)
              if (!f) continue
              const { title, detail } = featureDetails(layer, f.properties!)
              if (!title.trim() || !detail.trim() || /\b(?:undefined|NaN)\b/.test(title + detail))
                throw Error('Invalid feature text in ' + layer.style.label)
              row.taps++
            }
          } catch (e) {
            row.error = String(e).slice(0, 200)
            failures.push(id + ' ' + row.error)
          }
          if (path) appendFileSync(path, JSON.stringify(row) + '\n')
          exercised.add(slug)
        }
      }
    }
    expect(
      (requested ?? places.map((p) => p.project!)).filter((slug) => !exercised.has(slug)),
      'Projects with no views tested',
    ).toEqual([])
    expect(exercised.size).toBeGreaterThan(0)
    expect(failures).toEqual([])
  },
  1800000,
)
