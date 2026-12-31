import { RegistryContext } from '@effect/atom-react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Mesh, PerspectiveCamera, PlaneGeometry } from 'three'
import { expect, it, vi } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import { DEFAULT_VIEW, type View } from './cityModel'
import { readCompletions } from './completions'
import { AtAddress, PermitKey, usePermitLayer, type PermitMarkers } from './PermitLayer'
import { cityPicking } from './picking'
import type { CityData } from './sceneData'
import { completionSites, permitSites } from './state/permitSites'
import { permitStems } from './stems'
import { makeGround } from './terrain'
import { corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

const city: CityData = {
  asOf: '2026-12-29',
  origin: [-122.746, 53.916],
  bounds: [-2000, -2000, 2000, 2000],
  addresses: [
    { name: '12 West Ave', at: [0, 0] },
    { name: '8 East St', at: [-100, 10] },
  ],
  completions: {
    asOf: '2026-12-29',
    citywide: 24,
    records: [
      { index: 0, year: 2021, type: 'Industrial' },
      { index: 1, year: 2024, type: 'Duplex' },
      { index: 0, year: 2012, type: 'Commercial' },
      { index: 0, year: 2021, type: 'Industrial' },
    ],
  },
  buildings: [],
  mains: [],
  roads: [],
  zones: [],
  flood: [],
  rivers: [],
  parks: [],
  lights: [],
  trees: [],
  places: [],
}

it('keeps duplicate files and orders addresses and completion years consistently as the cutoff advances', () => {
  expect(completionSites({ addresses: city.addresses }, 2026)).toEqual([])
  expect(completionSites(city, 2011)).toEqual([])
  const first = completionSites(city, 2012)
  const more = completionSites(city, 2021)
  expect(more[0].files.map((f) => f.year)).toEqual([2021, 2021, 2012])
  expect(more[0].height).toBe(first[0].height * 3)
  const all = completionSites(city, 2026)
  expect(all.map((s) => s.index)).toEqual([1, 0])
  expect(all[1].height).toBe(more[0].height)
  expect(completionSites(city, 2012)).toEqual(first)
})

it('counts only downtown matches on the actual 2012–2026 extract', () => {
  const base: CityData = corridorJson('city-8km/downtown.json')
  const raw = corridorJson('city-8km/completions/completed.json')
  const completions = readCompletions(base, raw)!
  const data = { ...base, completions }
  expect(completionSites(data, 2012)).toHaveLength(7)
  const sites = completionSites(data, 2026)
  expect(sites).toHaveLength(448)
  expect(sites.reduce((n, site) => n + site.files.length, 0)).toBe(571)
  expect(Math.max(...sites.map((s) => s.files.length))).toBe(29)
  expect(completions.citywide).toBe(2181)
})

it('uses colour and picking for the active permit mode, ignoring stale and hidden stems', () => {
  const ground = makeGround({ origin: city.origin, spacing: 400, side: 2, elevations: [0, 0, 0, 0] })
  const drawing = permitStems(city, ground)
  const completed = completionSites(city, 2021)
  const issued = permitSites(city, [
    { address: '12 WEST AVE', day: '2026-12-28', file: 'A', kind: 'Building', value: 1000 },
  ])
  const camera = new PerspectiveCamera(45, 1, 1, 2000)
  camera.position.set(0, 200, 250)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const plane = new Mesh(new PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2))
  const pick = cityPicking(
    city,
    ground,
    camera,
    plane,
    plane,
    () => -1,
    () => 320,
  )
  pick.resize(500, 500)
  const view: View = {
    ...DEFAULT_VIEW,
    mode: 'surface',
    completed: 2021,
    shown: { ...DEFAULT_VIEW.shown, buildings: false, completions: true },
  }
  drawing.update(completed, false)
  expect(drawing.tips.material.color.getHexString()).toBe('ff91b8')
  expect(drawing.stems.material.color.getHexString()).toBe('ff91b8')
  expect(drawing.tips.geometry.getAttribute('position').getY(0)).toBe(completed[0].height)
  drawing.update(completed, true)
  expect(drawing.tips.material.color.getHexString()).not.toBe('ff91b8')
  const point = pick.project(city.addresses[0].at, completed[0].height)
  const at = pick.locate(point)!
  const hit = (v: View) => pick.hit(point, at, v, [0, 0], false, completed)
  expect(hit(view)).toEqual({ kind: 'addresses', index: 0 })
  expect(hit({ ...view, completed: 2012 })).toBeNull()
  expect(hit({ ...view, shown: { ...view.shown, completions: false } })).toBeNull()
  const current = { ...view, completed: null, shown: { ...view.shown, permits: true } }
  expect(hit(current)).toBeNull()
  drawing.update(issued, false)
  expect(drawing.stems.material.color.getHexString()).toBe('ffffff')
  expect(drawing.tips.material.color.getHexString()).toBe('ffffff')
  expect(pick.hit(pick.project(city.addresses[0].at), at, current, [0, 0], true, issued)).toEqual({
    kind: 'addresses',
    index: 0,
  })
  drawing.update([], false)
  expect(drawing.stems.visible || drawing.tips.visible).toBe(false)
  camera.position.set(0, 20, 200)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const raised = pick.project(city.addresses[0].at, completed[0].height)
  expect(pick.locate(raised)).toBeNull()
  expect(pick.hit(raised, null, view, [0, 0], true, completed)).toEqual({ kind: 'addresses', index: 0 })
  camera.lookAt(0, 20, 300)
  camera.updateMatrixWorld()
  const behind = pick.project(city.addresses[0].at, completed[0].height)
  expect(pick.hit(behind, null, view, [0, 0], true, completed)).toBeNull()
})

it('reads street names only for current issuance and switches the inspector and address picker with the layer', async () => {
  const requests: string[] = []
  const registry = testRegistry({
    now: Date.parse('2026-12-29T21:00:00Z'),
    fetch: async (url) => {
      requests.push(new URL(url).searchParams.get('outFields') ?? '')
      return Response.json({
        features: [
          {
            attributes: {
              ESRI_OID: 1,
              FolderNumber: 'F1',
              DateIssued: 'Dec 28 2026',
              Address: 12,
              StreetName: 'West Avenue',
              Type: 'Fixture',
              Value: 1000,
            },
          },
        ],
      })
    },
  })
  const go = vi.fn()
  function Panel({ year, enabled }: { year: number | null; enabled: boolean }) {
    const report = usePermitLayer(city, enabled, year)
    const selected = report.sites.find((site) => site.index === 0)
    return (
      <>
        <PermitKey data={city} report={report} go={go} />
        {selected && <AtAddress site={selected} />}
      </>
    )
  }
  let screen!: ReactTestRenderer
  const show = (year: number | null, enabled = true) => (
    <RegistryContext.Provider value={registry}>
      <Panel year={year} enabled={enabled} />
    </RegistryContext.Provider>
  )
  const report = () => screen.root.findByType(PermitKey).props.report as PermitMarkers
  const addresses = () => requests.filter((fields) => fields.includes('StreetName')).length
  const facts = () =>
    screen.root
      .findByType(AtAddress)
      .findAllByType('b')
      .map((row) => row.children.join(''))
  try {
    await act(async () => {
      screen = create(show(2021))
    })
    expect(report()).toMatchObject({ count: 3, completed: 2021, total: 24, loading: false, partial: false })
    expect(facts()).toEqual(['2021 · Industrial', '2012 · Commercial'])
    expect(
      screen.root
        .findByType(AtAddress)
        .findAllByType('p')
        .some((p) => p.children.includes(' × 2')),
    ).toBe(true)
    expect(screen.root.findByType('button').children).toEqual(['Inspect an address'])
    await act(async () => screen.update(show(2026)))
    const picker = screen.root.findByType('select')
    expect(picker.props['aria-label']).toBe('Inspect an address')
    expect(picker.findAllByType('option').map((item) => item.children.join(''))).toEqual([
      'Find a permit address',
      '8 East St · 1',
      '12 West Ave · 3',
    ])
    picker.props.onChange({ target: { value: '0' } })
    expect(go).toHaveBeenCalledWith(0)
    expect(addresses()).toBe(0)
    await act(async () => screen.update(show(null)))
    expect(addresses()).toBe(1)
    expect(report()).toMatchObject({ count: 1, total: 1, completed: null })
    expect(facts()).toEqual(['Fixture'])
    await act(async () => screen.update(show(2012)))
    expect(facts()).toEqual(['2012 · Commercial'])
    await act(async () => screen.update(show(2012, false)))
    expect(report().sites).toEqual([])
    expect(addresses()).toBe(1)
  } finally {
    if (screen) await act(async () => screen.unmount())
    registry.dispose()
  }
})
