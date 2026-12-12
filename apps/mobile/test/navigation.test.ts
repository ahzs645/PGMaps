import { describe, expect, it } from 'vitest'
import { MAP_APPS, findMaps, mapApp, searchable, supportsSnapshot, toolsFor } from '@/lib/mapApps/catalogue'
import { phoneLink } from '@/lib/mapApps/links'
import { incomingLink, enqueue, fromLibrary, type Incoming } from '../src/navigation/inbox'
import { selectedTab, transition, type Route } from '../src/navigation/routes'
import { editFavourites } from '../src/state/favourites'
import { incidents, report } from '../src/features/diagnostics/events'

describe('native navigation', () => {
  it('keeps a record editor open across a late dismissal or a tab request', () => {
    const notes: Route = { kind: 'field', sheet: 'observations' }
    const record: Route = { kind: 'record', target: { coordinate: [1, 2], source: 'map' } }
    const editor = transition(notes, record)
    expect(transition(editor, { kind: 'dismiss', owner: 'field' })).toBe(record)
    expect(transition(editor, { kind: 'map', panel: 'saved' })).toBe(record)
    expect(transition(editor, { kind: 'dismiss', owner: 'record' })).toBeNull()
    expect(selectedTab('maps', true)).toBe('maps')
    expect(selectedTab(null, true)).toBe('field')
    expect(selectedTab('tool', false)).toBe('explore')
  })
  it('deduplicates launch events and accepts only explicit picker files', () => {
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
