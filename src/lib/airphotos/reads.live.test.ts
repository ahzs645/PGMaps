/**
 * The air photo reads against DataBC and stac-airphoto-bc themselves. Off by default:
 * `AIRPHOTO_LIVE=1 npx vitest run src/lib/airphotos/reads.live` runs it (behind a proxy, Node's fetch
 * needs `NODE_USE_ENV_PROXY=1`). It checks that a made-up point on a forest road north-west of
 * Prince George has frames over it from several decades, and that the New Graph catalogue answers
 * for a point in the Bulkley it has processed and has nothing for Prince George. The figures it
 * prints go in `docs/research/ng-airphoto.md`.
 */
import { describe, expect, it } from 'vitest'
import { readFrames, readPlacedThumbnails } from './reads'
import { bestPerYear, framesOverPoint } from './selection'

const LIVE = process.env.AIRPHOTO_LIVE === '1'
const fetchJson = (url: string, init?: RequestInit) => fetch(url, init)

describe.skipIf(!LIVE)('live air photo reads', () => {
  it('finds frames over a forest road near Prince George, one best a year', async () => {
    const [lon, lat] = [-122.905, 54.2957]
    const read = await readFrames({ fetch: fetchJson, points: [[lon, lat]] })
    const years = bestPerYear(framesOverPoint(read.frames, lon, lat))
    console.log(
      `${read.frames.length} frames read within ${read.reachM} m${read.truncated ? ' (truncated)' : ''}; years over the point:`,
      years.map((y) => `${y.year} ${y.best.frame.tag} ${y.best.frame.scale} (${y.frames.length})`).join('; '),
    )
    expect(read.frames.length).toBeGreaterThan(0)
    expect(years.length).toBeGreaterThan(3)
    expect(
      years.every((y) => y.best.frame.thumbnailUrl === null || y.best.frame.thumbnailUrl.startsWith('https://')),
    ).toBe(true)
  }, 60_000)

  it('finds placed thumbnails in the Bulkley and none at Prince George', async () => {
    const bulkley = await readPlacedThumbnails({ fetch: fetchJson, lon: -126.533, lat: 54.455 })
    const pg = await readPlacedThumbnails({ fetch: fetchJson, lon: -122.905, lat: 54.2957 })
    console.log(
      `stac-airphoto-bc: ${bulkley.items.length} items over the Bulkley point, ${pg.items.length} at Prince George`,
    )
    expect(bulkley.items.length).toBeGreaterThan(0)
    expect(pg.items).toHaveLength(0)
  }, 60_000)
})
