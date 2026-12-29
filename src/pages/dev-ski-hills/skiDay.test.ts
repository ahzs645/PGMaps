import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gpxFixes } from '@/lib/fieldNotes/gpx'
import { segmentMetres } from '@/lib/routeTools/geometry'
import { seededRandom } from '@/lib/seededRandom'
import { dayAt, dayTrack, readSkiDay } from './skiDay'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { SkiHill } from './skiHill'

const read = (id: string): SkiHill => JSON.parse(readFileSync(new URL(`./data/${id}.json`, import.meta.url), 'utf8'))
const START = Date.parse('2026-12-28T17:00:00Z')

/** A GPX of someone following lines at a speed each, with a phone's error of a few metres. */
function gpx(lines: ReadonlyArray<{ line: readonly GroundPoint[]; speed: number }>, everyS = 4, noiseM = 6) {
  const random = seededRandom(3)
  const out: string[] = []
  let t = START
  const fix = ([lng, lat, z]: GroundPoint) => {
    const off = () => ((random() - 0.5) * 2 * noiseM) / 111_195
    out.push(
      `<trkpt lat="${lat + off()}" lon="${lng + off() * 1.6}"><ele>${z}</ele><time>${new Date(t).toISOString()}</time></trkpt>`,
    )
    t += everyS * 1000
  }
  for (const { line, speed } of lines) {
    for (let i = 0; i < 8; i++) fix(line[0]) // A wait in the queue, or at the top.
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]]
      const n = Math.max(1, Math.round(segmentMetres([a[0], a[1]], [b[0], b[1]]) / (speed * everyS)))
      for (let k = 0; k < n; k++) fix([0, 1, 2].map((q) => a[q] + ((b[q] - a[q]) * k) / n) as unknown as GroundPoint)
    }
  }
  return `<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${out.join('')}</trkseg></trk></gpx>`
}
const day = (hill: SkiHill, text: string) => {
  const { points, fixes } = gpxFixes(text)
  return readSkiDay(points, fixes, hill, hill.id)
}

describe.each(['hart', 'revelstoke', 'troll'])('a day at %s', (id) => {
  const hill = read(id)
  const lifts = hill.lifts.filter(({ kind, runs }) => kind !== 'carpet' && runs.length)

  it('finds the lift ridden and the run skied, in order', () => {
    for (const lift of lifts) {
      const run = hill.runs
        .filter(({ id: each }) => lift.runs.includes(each))
        .reduce((a, b) => (b.lengthM > a.lengthM ? b : a))
      const down = run.profile ?? run.parts[0].line
      const { legs, stats } = day(
        hill,
        gpx([
          { line: lift.line, speed: 4 },
          { line: down, speed: 8 },
          { line: [down[down.length - 1], lift.line[0]], speed: 8 },
          { line: lift.line, speed: 4 },
        ]),
      )
      expect(legs.filter(({ kind }) => kind === 'lift').map((leg) => leg.id)).toEqual([lift.id, lift.id])
      expect(legs.filter(({ kind }) => kind === 'run').map((leg) => leg.id)).toContain(run.id)
      expect(legs.map(({ from }) => from)).toEqual([...legs.map(({ from }) => from)].sort((a, b) => a - b))
      expect(stats.maxSpeed).toBeLessThan(20)
    }
  })

  it('does not take skiing down under a lift for riding it', () => {
    const lift = lifts[0]
    const { legs } = day(hill, gpx([{ line: [...lift.line].reverse(), speed: 8 }]))
    expect(legs.filter(({ kind }) => kind === 'lift')).toEqual([])
  })
})

describe('reading a track', () => {
  const hart = read('hart')
  const up = gpx([{ line: hart.lifts[0].line, speed: 3 }])

  it('turns down a track with no times or from somewhere else, and says why', () => {
    expect(() => day(hart, up.replace(/<time>.*?<\/time>/g, ''))).toThrow('no times')
    expect(() => day(read('revelstoke'), up)).toThrow('not at revelstoke')
  })

  it('is where the track was at a moment, and stays at its ends outside it', () => {
    const { points } = day(hart, up)
    expect(dayAt(points, points[0].t - 5000)).toEqual(points[0].at)
    expect(dayAt(points, points[points.length - 1].t + 5000)).toEqual(points[points.length - 1].at)
    const [a, b] = [points[4], points[5]]
    expect(dayAt(points, (a.t + b.t) / 2)[0]).toBeCloseTo((a.at[0] + b.at[0]) / 2, 9)
  })

  it('breaks the line where the track was lost', () => {
    const at = (t: number, lng: number) => ({ t, at: [lng, 54] as [number, number] })
    expect(dayTrack([at(0, -122.8), at(1, -122.801), at(2, -122.9), at(3, -122.901)]).features).toHaveLength(2)
    const close = [at(0, -122.8), at(1, -122.801), at(2, -122.802), at(3, -122.803), at(4, -122.804)]
    const far = close.map((_, i) => at(i, i * 5))
    expect(dayTrack(close).features).toHaveLength(1)
    expect(dayTrack(close, far).features).toHaveLength(1)
    expect(dayTrack(close, [far[0], far[1], null, far[3], far[4]]).features).toHaveLength(2)
  })
})
