import { describe, expect, it, vi } from 'vitest'
import { MAP_APPS, findMaps, mapApp, searchable, supportsSnapshot, toolsFor } from '@/lib/mapApps/catalogue'
import { phoneLink } from '@/lib/mapApps/links'
import { incomingGpx, incomingLink, enqueue, fromLibrary, nextIncoming, type Incoming } from '../src/navigation/inbox'
import { createTabActivity, destinations, nativeTab } from '../src/components/native/MapNavigation.types'
import { pageContext, pageHistory, returnLabel, selectedTab, transition, type Route } from '../src/navigation/routes'
import { editFavourites } from '../src/state/favourites'
import { incidents, report } from '../src/features/diagnostics/events'

vi.mock('expo-constants', () => ({ default: {} }))

describe('native navigation', () => {
  it.each(['maps', 'search'] as const)('opens UNBC from %s like a mini map, off the route chain', (panel) => {
    // The indoor map is workspace state, not a panel: opening it dismisses the catalogue page,
    // so the tab bar stays and shows Explore, and closing it opens Maps again as a mini map's close does.
    const parent = transition(null, { kind: 'map', panel })
    if (parent?.kind !== 'map') throw Error('Missing catalogue')
    const open = transition(parent, { kind: 'dismiss', owner: 'map' })
    expect(open).toBeNull()
    expect(selectedTab(pageHistory(undefined, false), false)).toBe('explore')
    const closed = transition(open, { kind: 'map', panel: 'maps' })
    if (closed?.kind !== 'map') throw Error('Missing Maps')
    expect(selectedTab(pageHistory(closed, false), false)).toBe('maps')
    expect(closed.previous).toBeUndefined()
  })

  it('updates the bar once per change across gestures, reselection and unmount', () => {
    const activity = createTabActivity()
    const sizes: boolean[] = []
    expect(activity.snapshot()).toBe(false)
    const unsubscribe = activity.subscribe(() => sizes.push(activity.snapshot()))
    activity.compact()
    activity.compact()
    activity.expand()
    activity.expand()
    unsubscribe()
    activity.compact()
    expect(sizes).toEqual([true, false])
    expect(activity.snapshot()).toBe(true)
  })

  it('keeps a record editor open across a late dismissal or a tab request', () => {
    const notes: Route = { kind: 'field', sheet: 'observations' }
    const record: Route = { kind: 'record', target: { coordinate: [1, 2], source: 'map' } }
    const editor = transition(notes, record)
    expect(transition(editor, { kind: 'dismiss', owner: 'field' })).toBe(record)
    expect(transition(editor, { kind: 'map', panel: 'saved' })).toBe(record)
    expect(transition(editor, { kind: 'dismiss', owner: 'record' })).toBeNull()
  })
  it('accepts only the four registered native tab destinations', () => {
    expect(destinations.map(({ id }) => nativeTab(id))).toEqual(['explore', 'maps', 'saved', 'field'])
    expect(nativeTab('downloads')).toBeUndefined()
  })
  it('selects the tab that opened a page and keeps results over the current map', () => {
    for (const root of ['maps', 'saved'] as const) {
      const from = { kind: 'map', panel: root } as const
      const manager = transition(from, { kind: 'map', panel: 'downloads' })
      if (manager?.kind !== 'map') throw new Error('No manager')
      expect(selectedTab(pageHistory(manager, false), true)).toBe(root)
    }
    expect(selectedTab(undefined, true)).toBe('field')
    expect(selectedTab(undefined, false)).toBe('explore')
    const header = { kind: 'map', panel: 'results' } as const
    expect(selectedTab(pageHistory(header, true), false)).toBe('explore')
    expect(transition(header, { kind: 'popPage', from: header, depth: 0 })).toBeNull()
  })
  it('keeps map-dependent controls in sheets and uses the actual catalogue parent', () => {
    expect(pageHistory({ kind: 'map', panel: 'search' }, true)).toBeUndefined()
    expect(pageHistory({ kind: 'map', panel: 'results' }, true)).toEqual({ root: 'map', path: ['results'] })
    for (const panel of ['tool', 'table', 'detail', 'download', 'legend', 'matches', 'results'] as const)
      expect(pageHistory({ kind: 'map', panel }, false)).toBeUndefined()
    expect(pageHistory(undefined, true)).toBeUndefined()
  })
  it('keeps Settings in the Maps tab and returns to the same catalogue', () => {
    const maps = { kind: 'map', panel: 'maps' } as const
    const settings = transition(maps, { kind: 'map', panel: 'settings' })
    if (settings?.kind !== 'map') throw new Error('No settings page')
    const history = pageHistory(settings, false)
    expect(history).toEqual({ root: 'maps', path: ['settings'] })
    expect(selectedTab(history, true)).toBe('maps')
    expect(pageContext(settings).maps).toBe(true)
    expect(transition(settings, { kind: 'popPage', from: settings, depth: 0 })).toEqual(maps)
  })
  it.each(['downloads', 'results', 'settings'] as const)('only accepts Back for the same visit to %s', (panel) => {
    const from = { kind: 'map', panel, previous: { kind: 'map', panel: 'maps' } } as const
    const back = { kind: 'popPage', from, depth: 0 } as const
    const root = transition(from, back)
    expect(root).toEqual({ kind: 'map', panel: 'maps' })
    expect(transition(root, back)).toBe(root)
    for (const route of [
      null,
      { ...from },
      { kind: 'map', panel: 'saved' },
      { kind: 'map', panel: 'tool' },
      { kind: 'field', sheet: 'packs' },
    ] as const)
      expect(transition(route, back)).toBe(route)
  })
  it.each(['maps', 'saved', 'search'] as const)('keeps %s under the manager and its detail', (panel) => {
    const source = {
      kind: 'map',
      panel,
    } as const
    const root = panel === 'search' ? 'map' : panel
    const manager = transition(source, { kind: 'map', panel: 'downloads' })
    const from = transition(manager, { kind: 'showDownload', id: 'area' })
    if (from?.kind !== 'map' || manager?.kind !== 'map') throw new Error('No download pages')
    const path = ['downloads', 'downloadInfo']
    expect(pageHistory(from, false)).toEqual({ root, path })
    const back = { kind: 'popPage', from, depth: path.length - 1 } as const
    expect(transition(from, back)).toEqual(manager)
    expect(transition(manager, back)).toBe(manager)
    expect(transition(from, { ...back, depth: 0 })).toEqual(source)
    expect(transition(manager, { ...back, from: manager, depth: path.length - 2 })).toEqual(source)
    expect(transition(from, { ...back, depth: path.length })).toBe(from)
    expect(transition(from, { ...back, depth: -1 })).toBe(from)
    const form = transition(source, { kind: 'map', panel: 'download' })
    expect(transition(form, { kind: 'map', panel: 'downloads' })).toEqual(manager)
  })
  it('returns to Layers when it opened Downloads', () => {
    const direct = transition({ kind: 'field', sheet: 'layers' }, { kind: 'map', panel: 'downloads' })
    expect(pageHistory(direct?.kind === 'map' ? direct : undefined, false)).toEqual({
      root: 'map',
      path: ['downloads'],
    })
    if (direct?.kind === 'map')
      expect(transition(direct, { kind: 'popPage', from: direct, depth: 0 })).toEqual({
        kind: 'field',
        sheet: 'layers',
      })
  })
  it('restores the selected record from its tool and the matching table or search from the record', () => {
    for (const panel of ['results', 'matches', 'table', 'search'] as const) {
      const source = { kind: 'map', panel } as const
      const detail = transition(source, { kind: 'map', panel: 'detail' })!
      const tool = transition(detail, { kind: 'map', panel: 'tool' })!
      const form = transition(tool, { kind: 'map', panel: 'download' })!
      if (tool.kind === 'map' && detail.kind === 'map') {
        expect(returnLabel(tool)).toBe('Details')
        expect(pageContext(tool).search).toBe(panel === 'search')
        expect(returnLabel(detail)).toBe(panel[0].toUpperCase() + panel.slice(1))
      }
      expect(transition(form, { kind: 'back', from: form })).toBe(tool)
      expect(transition(tool, { kind: 'back', from: tool })).toBe(detail)
      expect(transition(detail, { kind: 'back', from: detail })).toBe(source)
      expect(transition(tool, { kind: 'back', from: detail })).toBe(tool)
    }
  })
  it.each(MAP_APPS)('uses the same favourite detail and catalogue rule for $title', (app) => {
    const saved = { kind: 'map', panel: 'saved' } as const
    const item = { title: app.title, mode: app.id, camera: { lng: 2, lat: 3, z: 5 } }
    const action = { kind: 'showFavourite', item } as const
    const from = transition(saved, action)
    if (from?.kind !== 'map') throw new Error('No favourite page')
    expect(from.favourite).toBe(item)
    expect(pageHistory(from, false)).toEqual({ root: 'saved', path: ['favourite'] })
    expect(transition(from, { kind: 'popPage', from, depth: 0 })).toEqual(saved)
    expect(transition(saved, { kind: 'showDownload', id: 'missing' })).toBe(saved)
    const results = { kind: 'map', panel: 'results' } as const
    expect(transition(results, action)).toBe(results)
    expect(pageHistory(results, 'openResults' in app)?.root).toBe('openResults' in app ? 'map' : undefined)
  })
  it('opens an iOS GPX copy once and waits for the current sheet to close', () => {
    const documents = 'file:///app/Documents/'
    for (const folder of ['Documents/Inbox', 'tmp/com.pgmaps.mobile.dev-Inbox']) {
      const url = `file:///app/${folder}/Day%20walk%20%C3%A9.GPX`
      const copy = incomingGpx(url, documents)!
      expect(copy).toEqual({ kind: 'gpx', url, name: 'Day walk é.GPX' })
      expect(incomingLink(url)).toBeUndefined()
      const queue = [copy]
      expect(enqueue(queue, incomingGpx(url, documents)!)).toBe(queue)
      expect(nextIncoming(queue, true, true)).toBeUndefined()
      expect(nextIncoming(queue, true, false)).toBe(copy)
    }
  })

  it('rejects other files and paths outside the iOS Inbox', () => {
    const documents = 'file:///app/Documents'
    for (const url of [
      'https://example.org/Documents/Inbox/route.gpx',
      'file:///other/Documents/Inbox/route.gpx',
      'file:///app/Documents/route.gpx',
      'file:///app/tmp/route.gpx',
      'file:///app/Documents/Inbox/../route.gpx',
      'file:///app/Documents/Inbox/%2E%2E%2Froute.gpx',
      'file:///app/Documents/Inbox/dir%5Croute.gpx',
      'file:///app/Documents/Inbox/%00route.gpx',
      'file:///app/Documents/Inbox/bad%zz.gpx',
      'file:///app/Documents/Inbox/file.txt?name=route.gpx',
      'file:///app/Documents/Inbox/route.gpx#share=v1.x',
      'file:///app/Documents/Inbox/route.geojson',
    ])
      expect(incomingGpx(url, documents)).toBeUndefined()
  })

  it('deduplicates launch events and keeps file paths out of deep links', () => {
    const first = incomingLink('pgmaps-field://map/food')!
    const field = incomingLink('pgmaps-field-preview://field#field=v1.abc')!
    const picked: Incoming = { kind: 'notes', url: 'file:///cache/example.geojson', name: 'example.geojson' }
    const queue = [first, field, picked]
    expect(enqueue(queue, first)).toBe(queue)
    expect(queue.find(fromLibrary)).toBe(picked)
    expect(incomingLink(picked.url)).toBeUndefined()
    expect(incomingLink('pgmaps-field://map/unknown')).toBeUndefined()
    expect(incomingLink('pgmaps-field-dev://expo-development-client/?url=http://localhost')).toBeUndefined()
  })
  it('opens a second location in the same story without consuming pending files or other maps', () => {
    const ready = { story: 'example-prague' }
    const story = 'pgmaps-field-dev://map/projects?project=' + ready.story
    const picked: Incoming = { kind: 'notes', url: 'file:///cache/example.geojson', name: 'example.geojson' }
    const unrelated = incomingLink('pgmaps-field://map/projects?project=example-slides&scene=scene-2')!
    const first = incomingLink(story + '&section=n-iIeE6e')!
    const second = incomingLink(story + '&section=n-IVQYSN')!
    const queue = [picked, unrelated, incomingLink(story)!, incomingLink(story + '&section=../private')!]
    expect(nextIncoming(queue, ready, false)).toBeUndefined()
    expect(nextIncoming([...queue, first, second], ready, false)).toBe(first)
    expect(nextIncoming([...queue, second], ready, false)).toBe(second)
    expect(nextIncoming([...queue, second], ready, true)).toBeUndefined()
    expect(nextIncoming(queue, true, true)).toBe(picked)
  })
  it.each(MAP_APPS)('routes $title in all builds and declares each tool once', (app) => {
    const { id } = app
    for (const scheme of ['pgmaps-field', 'pgmaps-field-dev', 'pgmaps-field-preview']) {
      expect(incomingLink(phoneLink({ id }).replace('pgmaps-field', scheme))).toMatchObject({
        kind: 'map',
        destination: { id },
      })
    }
    const tools = toolsFor(app)
    expect(new Set(tools.map((t) => t.id)).size).toBe(tools.length)
  })
  it('finds tools and uses the same declarations for selective downloads', () => {
    expect(findMaps('spinner').map((a) => a.id)).toEqual(['explorer', 'food'])
    expect(toolsFor(mapApp('food')).map((t) => t.id)).toEqual(['food-spinner', 'inspections'])
    expect(supportsSnapshot('explorer', 'transit')).toBe(true)
    expect(supportsSnapshot('transit', 'parks')).toBe(false)
    expect(searchable(mapApp('parcelmap'))).toBe(false)
  })
  it('keeps different saved cameras distinct', () => {
    const p = { title: 'Place', mode: 'food' as const, camera: { lng: 2, lat: 3, z: 5 } }
    const other = { ...p, camera: { ...p.camera, z: 6 } }
    const items = editFavourites([other, p], p, 'save')
    expect(items).toEqual([p, other])
    expect(editFavourites(items, p, 'remove')).toEqual([other])
  })
  it('limits incident history and never forwards raw log data', () => {
    const rows = incidents(
      JSON.stringify([{ at: 1, category: 'secret' }, ...Array(40).fill({ at: 1, category: 'save', note: 'secret' })]),
    )
    expect(rows.length).toBeLessThanOrEqual(20)
    expect(rows[0]).toEqual({ at: 1, category: 'save' })
    expect(report(rows, '1')).not.toContain('secret')
    expect(incidents('{')).toEqual([])
  })
})
