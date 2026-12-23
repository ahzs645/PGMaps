import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { drawnRoute, linesOf } from './exposure'
import { routeLength } from './lines'
import { buildTwin, type TwinData } from './sites'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const twin = buildTwin({
  shuswap: read('./data/shuswap.json'),
  coldwater: read('./data/coldwater.json'),
  shelley: read('./data/shelley.json'),
  study: read('../prince-george.json'),
  sample: read('../lidar-sample.json'),
  history: read('../fire-history.json'),
  structures: read('./data/structures.json'),
  robson: read('./data/robson.json'),
  land: read('./data/land.json'),
  forecast: read('./data/forecast.json'),
  storms: read('./data/storms.json'),
  images: {},
} as TwinData)

/** Kilometres a text gives, with how finely it gives them. An operator's own post is called a post, not a km. */
const stated = (text: string) =>
  [...text.matchAll(/\bkm (\d+(?:\.(\d+))?)/g)].map(([, km, digits]) => ({
    km: Number(km),
    slack: 0.55 / 10 ** (digits?.length ?? 0),
  }))

const conditions = twin.sites.flatMap((site) =>
  site.conditions.map((condition) => ({ id: condition.id, site, condition })),
)

// The Shelley rupture once said km 29.8, the operator's post, on a line drawn 23.9 km long.
it.each(conditions)('$id gives its place as the kilometre along its line as drawn', ({ site, condition }) => {
  const places = linesOf(site, condition.asset).map((line) => ({
    km: nearestOnLine(condition.point, drawnRoute(line)).along / 1000,
    length: routeLength(line) / 1000,
  }))
  for (const { km, slack } of stated(condition.place)) {
    const off = Math.min(...places.map((place) => Math.abs(place.km - km)))
    expect(off, `${condition.place}, at km ${places.map((place) => place.km.toFixed(2)).join(' or ')}`).toBeLessThan(
      slack,
    )
    expect(km).toBeLessThanOrEqual(Math.max(...places.map(({ length }) => length)))
  }
  // Letters and requests drafted from it send people to the same kilometre.
  const said = stated(condition.place).map(({ km }) => km)
  if (said.length)
    for (const { km } of stated(JSON.stringify(condition.actions)))
      expect(
        said.some((own) => Math.abs(own - km) < 0.6),
        `${condition.id} sends someone to km ${km}`,
      ).toBe(true)
})

it('names the operator’s post at Shelley as the operator’s', () => {
  const rupture = conditions.find(({ condition }) => condition.kind === 'rupture')!.condition
  expect(rupture.place).toMatch(/km 15\.4$/)
  expect(rupture.clues?.join()).toContain('kilometre post 29.838')
})
