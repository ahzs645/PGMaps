import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { readShareFile, readShareLink, LINK_MAX_CHARS } from '@/lib/share/envelope'
import { readSkiRoute, shareSkiRoute, type SkiPlanCopy } from '@/lib/share/skiRoute'
import { readShareAsList } from '@/lib/trips/share'
import { loadPackage } from '../../../vendor/hart-ski-hill/src/hill/package.fixture'
import { HILLS, hillById } from './hills'
import { hillItems, type SkiHill } from './skiHill'
import { joinWinterHill } from './joinWinterHill'
import { matchesSkiRoute, restorePoint, routeAdvice } from './routePlan'

function load(id: string) {
  const { ride, name } = hillById(id)!
  if (!ride) throw Error('A shared downhill route requires a ride package')
  const map = JSON.parse(readFileSync(new URL(`./data/${id}.json`, import.meta.url), 'utf8')) as SkiHill
  return joinWinterHill(loadPackage(ride.package), hillItems(map, name))
}

it.each(HILLS)('reopens the full trip with its original steps on $id', ({ id, name }) => {
  const hill = load(id)
  const start = restorePoint(hill, 'hill:base')!
  const finish = restorePoint(hill, 'hill:summit')!
  const route = hill.plan(start.point, finish.point)!
  const line = route.geometry.map(hill.placeOf)
  const directions = route.steps.map((s) => s.instruction)
  for (const endpoint of [finish, { ...finish, place: null }]) {
    const share = shareSkiRoute({ hill: id, name, start, finish: endpoint, line, directions })
    expect(share.kind).toBe('link')
    if (share.kind !== 'link') throw Error('Expected a link')
    expect(share.link.length).toBeLessThanOrEqual(LINK_MAX_CHARS)
    const envelope = readShareLink(share.link)
    const read = readSkiRoute(envelope)
    expect(read.hill).toBe(id)
    const rebuilt = hill.plan(restorePoint(hill, read.start)!.point, restorePoint(hill, read.finish)!.point)!
    expect(rebuilt.steps.map((s) => s.instruction)).toEqual(directions)
    expect(matchesSkiRoute(read, rebuilt.geometry.map(hill.placeOf))).toBe(true)
    expect(matchesSkiRoute(read, line.slice(1))).toBe(false)
    const { list } = readShareAsList(envelope)
    expect(list.items).toHaveLength(1)
    expect(list.items[0].geometry?.type).toBe('LineString')
    expect(list.items[0].notes).toContain(directions[0])
    expect(list.items[0]).not.toHaveProperty('id')
  }
})

const copy: SkiPlanCopy = {
  hill: 'hart',
  name: 'Hart',
  start: { place: 'hill:base', label: 'Base', point: { x: 5, z: 2 } },
  finish: { place: null, label: 'Point on the map', point: { x: 22, z: 1 } },
  line: [
    [-122, 54],
    [-122.1, 54.1],
  ],
  directions: ['Take the lift'],
}
it('switches to the same envelope as a file without simplifying a long route', () => {
  const line = Array.from({ length: 4000 }, (_, i) => [-122 + Math.sin(i) / 500, 54 + Math.cos(i) / 500])
  const result = shareSkiRoute({ ...copy, line })
  if (result.kind !== 'file') throw Error('Expected a file')
  expect(result.name).toMatch(/\.pgmaps\.json$/)
  const route = readSkiRoute(readShareFile(result.text))
  expect(route.line).toHaveLength(line.length * 2)
  expect(route.finish).toEqual([22, 1])
})

it('rejects broken points and invalid lines, and never substitutes another hill', () => {
  expect(hillById(null)).toEqual(HILLS[0])
  expect(hillById('missing')).toBeUndefined()
  const result = shareSkiRoute(copy)
  if (result.kind !== 'link') throw Error('Expected a link')
  const share = readShareLink(result.link)
  for (const update of [
    { line: [1, 2, 3] },
    { line: [1, 2, 3, 90000001] },
    { finish: [1, null] },
    { start: '../x' },
    { hill: '../x' },
  ]) {
    expect(() => readSkiRoute({ ...share, data: { ...(share.data as object), ...update } })).toThrow(/invalid/)
  }
})

it('warns before a one-way lift ride, and offers a reverse trip where it exists', () => {
  const hill = load('troll')
  const base = restorePoint(hill, 'hill:base')!
  const destination = (label: string) => restorePoint(hill, hill.places.find((p) => p.label === label)!.id)!
  const black = destination('Black — top')
  expect(routeAdvice(hill, base, black, hill.plan(base.point, black.point))?.message).toMatch(/No mapped return/)
  const picked = { ...black, place: null }
  expect(routeAdvice(hill, base, picked, hill.plan(base.point, picked.point))?.message).toMatch(/No mapped return/)
  expect(routeAdvice(hill, black, base, null)?.message).toMatch(/No mapped return/)
  const glade = destination('Norwegian Wood — top')
  expect(hill.plan(base.point, glade.point)).toBeNull()
  expect(routeAdvice(hill, base, glade, null)?.message).toMatch(/Swap/)
})

it('offers a lower entry only when independently routable, with walking explicit', () => {
  const hill = load('revelstoke')
  const base = restorePoint(hill, 'hill:base')!
  const top = restorePoint(hill, 'run:run-392716055:top')!
  expect(hill.plan(base.point, top.point)).toBeNull()
  const entry = routeAdvice(hill, base, top, null)?.alternative
  expect(entry?.point).not.toEqual(top.point)
  expect(hill.plan(base.point, entry!.point)).not.toBeNull()
  const bowl = restorePoint(hill, 'run:run-1317062114:top')!
  expect(routeAdvice(hill, base, bowl, hill.plan(base.point, bowl.point))?.message).toContain('on foot')
})

// Captured from Share route in the web planner. Keep the original bytes so a
// future change to both reader and writer cannot silently break earlier links.
it('still opens the original Troll base to summit link', () => {
  const fragment =
    '#share=v1.eNrFVUtu2zAQvQqhVQuQhUiRlORlge66igt0UWShVEpN-KNAYlIUQYAeoifsSfoeZTtuYANFHDQLY4bzffOGFu-zu2ymZbYMmzabZeMyqKG_jV0ms7aJTTa7zwIdTXtTXcWmXJRV-820LfyLsFrBE4ceUmYxxFWH8yeexUU39kOciffN2InYi_nteh2iWIXriNgxNkNELEvMrhAC23XYhHGxM44pHuZV2KDqF6WNrq2xupCuyL2vfS5rK3WpZV1MgicYD05b39HI5_qOdniu76WRveKYj1X-Gy9nFnu5rTw1Ohi0VLitUum8lMrhZxwOlZHKWqkKIxlQVxIH4woKRON2K-OtrJJ0Sepcy4KFkIdOSnsjy1oq-AxrlDCjapIH58JJBJkil-VBMVdLTTMyLWt7LwEFf65CVsRTTu6dhFkDNiskN5GzByApnRI97FpzCGKA1JZzcuBDjbgdIsgF1Nozn5qlm-UAMOUbBwU8HiqIfrQwhg1LdE4Ew2scFIBWIFQVLMlQR2w5LZhFF8jBuKCESQnypLHy3qYTtcgBU5iTzAF2xbykcJEewZOyd_1lOeqyZIsNsOw0LEFhO7gTiTW6Jy3NlJZCShJ9BAczidDFdm6Tw42voPIoxJb77TCU6-DC0zbZLV03RiCDmyA2Fk81SVLqRFJ5qyY8Xla4k9g-ru1TYY4ZIU4mnEr_x4Qz87YJp1Cflw5Ovb3EixmG7msM_WbEi5VdhLbDO9iK2xvx--cvod_VWizXeNPmyyDmm_67-LwIsRNvPjTjj7fbGF1OMSl7HlZ33SA-4tXcValsKdbZ5cPDH22voyI'
  const route = readSkiRoute(readShareLink(fragment))
  expect(route).toMatchObject({ hill: 'troll', start: 'hill:base', finish: 'hill:summit' })
  expect(route.list.items[0].notes).toContain('Silver Lift')
})
