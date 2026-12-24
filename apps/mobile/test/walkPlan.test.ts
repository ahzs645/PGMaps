import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { LoopPlanner } from '@/components/map/useLoopPlanner'
import { LoopPlan } from '../src/miniapps/LoopPlan'
import { ParkingSheet } from '../src/miniapps/ParkingSheet'

type Row = { children?: ReactNode; supportingText?: ReactNode; trailing?: ReactNode; onPress?: () => void }
const mock = vi.hoisted(() => ({
  wrapper: ({ children }: { children?: ReactNode }) => children ?? null,
  nil: () => null,
  rows: [] as Row[],
  sheet: undefined as undefined | { title: string; action?: { label: string; disabled?: boolean } },
}))
vi.mock('react-native', () => ({
  View: mock.wrapper,
  useWindowDimensions: () => ({ width: 393, height: 852, fontScale: 1 }),
}))
vi.mock('@expo/ui', () => ({
  Button: mock.nil,
  Collapsible: mock.wrapper,
  Column: mock.wrapper,
  Row: mock.wrapper,
  Slider: mock.nil,
  Spacer: mock.nil,
  Text: mock.wrapper,
  FieldGroup: { Section: mock.wrapper, SectionFooter: mock.wrapper },
  ListItem: (row: Row) => {
    mock.rows.push(row)
    return [row.children, '|', row.supportingText, ';']
  },
}))
vi.mock('@maplibre/maplibre-react-native', () => ({ GeoJSONSource: mock.nil, Layer: mock.nil, Marker: mock.nil }))
vi.mock('../src/components/native/Sheet', () => ({
  Sheet: (props: { title: string; children: ReactNode }) => {
    mock.sheet = props
    return props.children
  },
}))
vi.mock('../src/components/native/SegmentedPicker', () => ({ SegmentedPicker: mock.nil }))
vi.mock('../src/components/native/BareRow', () => ({ BareRow: mock.wrapper }))
vi.mock('../src/components/native/Supporting', () => ({ Supporting: mock.wrapper }))
vi.mock('../src/components/native/RowIcon', () => ({ RowIcon: () => 'icon', ROW_ICONS: {} }))
vi.mock('../src/components/native/directions', () => ({ directions: mock.nil }))

const option = (id: number, metres: number, climb: number) => ({
  id,
  metres,
  climb,
  descent: 5,
  minutes: 60,
  startDistance: 0,
  endDistance: 0,
  names: ['Trail ' + id],
  path: [
    [0, 0],
    [1, 1],
  ],
})
const planned = { kind: 'route', name: '1 km', path: [], forks: [] }
const planner = (more: object) =>
  ({
    mode: 'route',
    start: 'place',
    open: true,
    routes: [],
    choices: [],
    included: [],
    excluded: [],
    from: { point: [0, 0], name: 'Shane Lake parking' },
    walk: () => planned,
    ...more,
  }) as unknown as LoopPlanner
const press = (label: string) => mock.rows.find((row) => row.children === label)?.onPress

beforeEach(() => {
  mock.rows.length = 0
})

it('asks for a destination on the map before finding routes', () => {
  const choosePlace = vi.fn()
  const html = renderToStaticMarkup(
    createElement(LoopPlan, { planner: planner({ missing: 'end', choosePlace }), rating: 'source', onDone: mock.nil }),
  )
  expect(html).toContain('Shane Lake parking')
  expect(html).toContain('Not chosen')
  expect(mock.sheet).toMatchObject({ title: 'Plan a walk', action: { label: 'Find routes', disabled: true } })
  press('Destination')!()
  expect(choosePlace).toHaveBeenCalledWith('end')
  expect(press('Start walk…')).toBeUndefined()
})

it('lists every option with its climb, marks the chosen one and starts recording it', () => {
  const [short, flat] = [option(0, 1000, 90), option(1, 2000, 10)]
  const chooseRoute = vi.fn()
  const startWalk = vi.fn()
  const p = planner({ to: { point: [1, 1], name: 'Lake' }, route: short, routes: [flat, short], chooseRoute })
  const html = renderToStaticMarkup(
    createElement(LoopPlan, { planner: p, rating: 'source', onDone: mock.nil, startWalk }),
  )
  expect(html).toMatch(/10 m up · 5 m down.*90 m up · 5 m down/s)
  // A provider rates single trails, so a whole route gets the effort estimate.
  expect(html).toMatch(/Hiking effort: (Easiest|Moderate)/)
  expect(mock.rows.filter((row) => row.trailing)).toHaveLength(1)
  mock.rows.find((row) => /^2(\.\d+)? km/.test(String(row.children)))!.onPress!()
  expect(chooseRoute).toHaveBeenCalledWith(flat)
  press('Start walk…')!()
  expect(startWalk).toHaveBeenCalledWith(planned)

  // Another recording is open: the walk cannot start, and the sheet says why.
  mock.rows.length = 0
  expect(renderToStaticMarkup(createElement(LoopPlan, { planner: p, rating: 'source', onDone: mock.nil }))).toMatch(
    /Finish the recording/,
  )
  expect(press('Start walk…')).toBeUndefined()
})

it('starts or ends a walk at a parking lot by its exact position', () => {
  const onPlan = vi.fn()
  const row = {
    id: 1,
    layer: 'parking',
    name: 'Otway',
    bounds: [0, 0, 0, 0],
    longitude: -122.9,
    latitude: 53.9,
    parking: [-122.90001, 53.90001],
  } as unknown as Parameters<typeof ParkingSheet>[0]['row']
  renderToStaticMarkup(createElement(ParkingSheet, { row, close: mock.nil, onPlan }))
  press('Start a walk here')!()
  press('Walk here')!()
  expect(onPlan.mock.calls.map(([role, place]) => [role, place.name, place.point])).toEqual([
    ['start', 'Otway', [-122.90001, 53.90001]],
    ['end', 'Otway', [-122.90001, 53.90001]],
  ])
})
