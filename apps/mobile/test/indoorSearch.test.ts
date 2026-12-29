/** The Field controller and sheet, with the native host elements reduced to their readable rows. */
import { readFileSync } from 'node:fs'
import { act, createElement, createRef, Fragment, useImperativeHandle, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import '@/lib/testing/reactAct.setup'
import type { Campus } from '@/pages/dev-indoor-maps/campus'
import { campusStats, readStatsPacket } from '@/pages/dev-indoor-maps/campusStats'
import { visitorQueries } from '@/pages/dev-indoor-maps/visitorQueries.testing'
import { room, view } from '@/pages/dev-indoor-maps/visitorNetwork.testing'
import { visitorMap, visitorRouting } from '@/pages/dev-indoor-maps/visitorRouting.testing'
import { campusData, loadCampus, located, itinerary, solve } from '../src/indoor/campus'
import { CampusSheet } from '../src/indoor/CampusSheet'
import { campusMarks } from '../src/indoor/marks'
import { visitorDrawing, visitorNumbers } from '../src/indoor/nativeFloor'
import { campusOffices } from '../src/indoor/offices'
import { useCampus, type CampusController } from '../src/indoor/useCampus'
import { useStudyTimes, type StudyTimes } from '../src/indoor/useStudyTimes'
import { withBase } from '../src/maps/source'
import { visitorModule } from '../src/indoor/visitor'

const host = vi.hoisted(() => ({
  share: vi.fn(async (_: { message: string }) => undefined),
  action: vi.fn(),
  wrap: ({ children }: { children?: ReactNode }) => children ?? null,
  empty: () => null,
  pick: new Map<string, (value: string) => void>(),
  toggle: new Map<string, (value: boolean) => void>(),
}))
vi.mock('react-native', () => ({ Share: { share: host.share } }))
vi.mock('@expo/ui', () => ({
  FieldGroup: { Section: host.wrap },
  Text: host.wrap,
  Picker: Object.assign(
    ({ accessibilityLabel, onValueChange }: { accessibilityLabel: string; onValueChange: (value: string) => void }) => {
      host.pick.set(accessibilityLabel, onValueChange)
      return null
    },
    { Item: host.empty },
  ),
  Switch: ({ label, onValueChange }: { label: string; onValueChange: (value: boolean) => void }) => {
    host.toggle.set(label, onValueChange)
    return null
  },
  ListItem: ({ children, supportingText }: { children: ReactNode; supportingText?: ReactNode }) =>
    createElement(Fragment, null, children, ' ', supportingText, '\n'),
}))
vi.mock('../src/components/haptics', () => ({ haptic: { select: vi.fn(), done: vi.fn() } }))
vi.mock('../src/components/native/Sheet', () => ({
  Sheet: ({ action, children }: { action?: { label: string; onPress(): void }; children: ReactNode }) => {
    host.action(action)
    return children
  },
  useSheetSearch: () => ({ set: vi.fn() }),
}))
vi.mock('../src/components/native/BareRow', () => ({ BareRow: host.wrap }))
vi.mock('../src/components/native/Supporting', () => ({ Supporting: host.wrap }))
vi.mock('../src/components/native/RowIcon', () => ({ RowIcon: host.empty, ROW_ICONS: {} }))
vi.mock('../src/components/native/FilterSearch', () => ({ FilterSearch: host.empty }))
vi.mock('../src/components/native/RowContent', () => ({}))
vi.mock('../src/components/native/SegmentedPicker', () => ({}))
vi.mock('../src/components/ChoiceChips', () => ({}))
vi.mock('../src/widgets/SeriesChart', () => ({}))
vi.mock('../src/indoor/MarkLayer', () => ({ MARK_ICONS: {} }))

const handle = createRef<{ c: CampusController; study: StudyTimes }>()
function Controller({ query }: { query?: string }) {
  const c = useCampus(query ? { query } : undefined, false)
  const study = useStudyTimes(c.panel === 'study', false, query)
  useImperativeHandle(handle, () => ({ c, study }), [c, study])
  return null
}

function sheet() {
  return renderToStaticMarkup(
    createElement(CampusSheet, {
      ...handle.current!,
      home: false,
      makeDefault: vi.fn(),
      choose: vi.fn(),
      showAttribution: vi.fn(),
    }),
  )
}

it('offers the same 31 first results on the Field search, origin and destination sheets', async () => {
  const archive = readFileSync(new URL('../../../scripts/indoor-maps/visitor.zip', import.meta.url))
  const { source, drawings } = visitorModule(archive, () => 'blob:local', 'file:')
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  const data = (await import(/* @vite-ignore */ url)) as { campus: Campus }
  const campus = loadCampus(data.campus)
  const offices = campusOffices(campus, visitorNumbers(campus), located)
  const marks = campusMarks(campus, located)
  const stats = campusStats(
    readStatsPacket(
      readFileSync(new URL('../../../src/pages/dev-indoor-maps/campus-stats.bin', import.meta.url)),
      campus.manifest,
    ),
  )
  const ready = campusData(campus, visitorDrawing(drawings.campus), { marks: marks.marks, offices: offices.browse() })
  let tree: ReactTestRenderer
  act(() => {
    tree = create(createElement(Controller))
  })
  const current = () => handle.current!.c
  try {
    await act(() => current().report({ type: 'ready', data: ready }))
    for (const panel of ['search', 'from', 'to'] as const) {
      act(() => current().open(panel))
      for (const [terms, expected] of visitorQueries) {
        for (const query of terms) {
          act(() => current().search(query))
          const result = offices.lookup(query)
          const found = result.code ? [] : marks.search(result.term)
          await act(() =>
            current().report({
              type: 'results',
              query,
              ...result,
              marks: found.map((mark) => marks.found(mark, stats)),
            }),
          )
          const rows = sheet().trim().split('\n')
          expect.soft(rows[0], panel + ' ' + query).toContain(expected)
          if (query === '04-313' || result.suggestion) expect(rows).toHaveLength(1)
        }
      }
    }
  } finally {
    act(() => tree.unmount())
  }
})

it('reads the lift and both floors in order on the Field instruction list', async () => {
  let tree: ReactTestRenderer | undefined
  const input = {
    from: located(room('10-2014')),
    to: located(room('10-3012')),
    profile: 'walk' as const,
    outside: false,
    lift: false,
  }
  try {
    act(() => {
      tree = create(createElement(Controller))
    })
    act(() => handle.current!.c.route(input))
    const { id } = handle.current!.c.command!
    const route = await solve(visitorMap, view, input, new AbortController().signal, visitorRouting)
    await act(() => handle.current!.c.report({ type: 'route', id, trip: itinerary(route, input) }))
    act(() => handle.current!.c.open('steps'))
    expect(sheet()).toContain('Lift 10 West · Floor 2 to Floor 3')
    expect(sheet()).toContain('46.6 m · 6 steps')
  } finally {
    act(() => tree?.unmount())
    host.action.mockClear()
    host.toggle.clear()
  }
})

it('keeps the Field study sheet, room labels and map badge in sync for a short opening', async () => {
  const slots = [{ itemId: 11258, start: '2026-07-24 09:00:00', end: '2026-07-24 09:40:00' }]
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date('2026-07-24T16:00:00Z'))
  vi.stubGlobal('fetch', async (url: string) =>
    url.includes('api_hours_grid') ? new Response(null, { status: 503 }) : Response.json({ slots }),
  )
  let tree: ReactTestRenderer | undefined
  const map = () => handle.current!.study.map!
  try {
    act(() => {
      tree = create(createElement(Controller, { query: 'view=study&studyFor=30&arriveIn=15' }))
    })
    await act(() => handle.current!.c.report({ type: 'openStudy' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(handle.current!.c.level).toBe('2')
    expect(handle.current!.c.tinted).toBe('study')
    expect(handle.current!.study.options).toMatchObject({ duration: 30, after: 15 })
    expect(sheet()).toContain('No listed times cover this visit')
    expect(map().notes.get('05')).toBe('No matching times')
    act(() => host.pick.get('Room needed for')!('0'))
    expect(sheet()).toContain('1 room free now')
    expect(map().notes.get('05')).toBe('1 room free')
    act(() => host.pick.get('Room needed for')!('30'))
    expect(sheet()).toContain('1 room fits your visit')
    act(() => host.pick.get('Arriving')!('10'))
    expect(sheet()).toContain('05-243')
    expect(map().notes.get('05')).toBe('1 room fits')
    expect([...map().named.keys()]).toEqual(['05-243'])
    act(() => host.toggle.get('Accessible seat')!(true))
    expect(sheet()).toContain('No listed times cover this visit')
    expect(map().named.size).toBe(0)
    // A seat preference is personal. The recipient only receives the visit length and walk time.
    const share = host.action.mock.lastCall?.[0]
    expect(share.label).toBe('Share')
    share.onPress()
    expect(host.share).toHaveBeenCalledWith({
      message: withBase('/dev/indoor-maps/') + '?view=study&studyFor=30&arriveIn=10',
    })
    act(() => host.toggle.get('Accessible seat')!(false))
    expect(map().notes.get('05')).toBe('1 room fits')
    act(() => host.pick.get('Arriving')!('15'))
    expect(sheet()).not.toContain('05-243')
    expect(map().notes.get('05')).toBe('No matching times')
    act(() => host.pick.get('Room needed for')!('0'))
    expect(handle.current!.study.options.after).toBe(0)
    expect(map().notes.get('05')).toBe('1 room free')
  } finally {
    act(() => tree?.unmount())
    host.action.mockClear()
    host.share.mockClear()
    host.pick.clear()
    host.toggle.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
