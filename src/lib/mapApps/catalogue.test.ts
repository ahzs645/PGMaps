import { describe, expect, it } from 'vitest'
import { PG_DATA_TABS } from '@/maps/pgdata/pgDataTabs'
import { MISC_TABS } from '@/maps/pgdata/miscDataTabs'
import { SCORE_LABS } from '@/maps/scorebuilder/lib/labs'
import { MAP_APPS, appAtPath, findMaps, mapApp, mapLabel } from './catalogue'
import { phoneLink, readCamera, readPhoneLink, webPath } from './links'
import { resolveDataPath } from '../resolveDataPath'

describe('public map destinations', () => {
  it('matches every tab, lab and main page exactly once', () => {
    expect(MAP_APPS).toHaveLength(6 + PG_DATA_TABS.length + MISC_TABS.length + SCORE_LABS.length)
    expect(new Set(MAP_APPS.map((a) => a.path)).size).toEqual(MAP_APPS.length)
    for (const [path, tabs] of [
      ['/pgdata', PG_DATA_TABS],
      ['/misc', MISC_TABS],
    ] as const) {
      for (const { id } of tabs) expect(appAtPath(path + '/', '?extra=1&tab=' + id)?.id).toBe(id)
    }
    for (const lab of SCORE_LABS) expect(mapApp(lab.kind).path).toBe(lab.path)
    expect(appAtPath('/parks', '')?.id).toBe('parks')
    expect(appAtPath('/misc/', '')?.id).toBe('canue')
    expect(appAtPath('/pgdata', '')?.id).toBe('crime')
    expect(appAtPath('/dev/lidar', '')).toBeUndefined()
  })
  it.each(MAP_APPS)('round trips $title through the public URL and the phone', ({ id }) => {
    const camera = { lng: -122.74567, lat: 53.91465, z: 12.54 }
    const url = new URL(webPath({ id, camera }), 'https://pgmaps.test')
    expect(appAtPath(url.pathname, url.search)?.id).toBe(id)
    expect(readCamera(url.search)).toEqual(camera)
    expect(readPhoneLink(phoneLink({ id, camera }))).toEqual({ id, camera })
  })
  it('keeps the project when moving from a published page to Field', () => {
    const destination = { id: 'projects' as const, project: 'score-example-air-quality-gaps-ct' }
    const path = webPath(destination)
    expect(path).toBe('/projects/score-example-air-quality-gaps-ct')
    expect(appAtPath(path + '/', '')?.id).toBe('projects')
    expect(readPhoneLink(phoneLink(destination))).toEqual(destination)
    expect(readPhoneLink('pgmaps-field://map/projects?project=..%2Fprivate')).toBeUndefined()
    expect(readPhoneLink('pgmaps-field://map/projects?project=a&project=b')).toBeUndefined()
    expect(readPhoneLink('pgmaps-field://map/food?project=a')).toBeUndefined()
  })
  it('finds all destinations by name, web tab and tool', () => {
    for (const app of MAP_APPS) {
      expect(findMaps(app.title)).toContain(app)
      expect(findMaps(mapLabel(app))).toContain(app)
    }
    expect(findMaps('  restaurant ')).toContain(mapApp('food'))
    expect(findMaps('spinner').map((a) => a.id)).toEqual(['explorer', 'food'])
    expect(findMaps('story maps')).toContain(mapApp('projects'))
  })
  it('only hands off known destinations and valid views', () => {
    expect(readPhoneLink('pgmaps-field://map/file?path=/private')).toBeUndefined()
    expect(readPhoneLink('pgmaps-field-dev://map/food?lng=x&lat=9&z=1')).toEqual({ id: 'food' })
    for (const query of [
      '',
      'lng=1&lat=2',
      'lng=&lat=0&z=1',
      'lng=12&lat=100&z=0',
      'lng=200&lat=0&z=2',
      'lng=0&lat=0&z=25',
    ])
      expect(readCamera(query)).toBeUndefined()
  })
  it('uses the same data hosts for native and web deployments', () => {
    const hosts = [{ name: 'test', baseUrl: 'https://data.test', folders: ['citypg'] }]
    for (const base of ['/app', 'https://example.test/app']) {
      expect(resolveDataPath('/data/citypg/stops.geojson', base, hosts)).toBe('https://data.test/citypg/stops.geojson')
      expect(resolveDataPath('/data/restaurants.json', base, hosts)).toBe(base + '/data/restaurants.json')
    }
  })
})
