import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { campusJourney, type Request } from './campusJourney'
import approaches from './approaches.json'
import checks from './route-checks.json'
import { sortNotes } from './tripNotes'
import { campus, graph, view } from './visitorNetwork.testing'

const files = unzipSync(new Uint8Array(readFileSync('scripts/indoor-maps/visitor.zip')))
const worker = strFromU8(files[Object.keys(files).find((name) => name.includes('route.worker'))!])
/** Words that only make sense to somebody checking the drawings. */
const surveyor =
  /threshold|\bsill|landing|model|\bdoor \d|confirm|verify|unresolved|\btrace\b|check (that|for low|both)|on site|\d mm\b|source|routed|established/i
const go = (from: Request['from'], to: Request['to'], more: Partial<Request> = {}) =>
  campusJourney({ campus, view, from, to, profile: 'walk', outside: false, ...more }, new AbortController().signal)

describe('the notes of a trip', () => {
  it('keep what the packaged directions doubt away from visitors', () => {
    const doubts = [
      'The west entrance to Building 09 has a 50 mm threshold.',
      'Confirm passage through 03-1101 before using this door.',
      'Check for low obstructions and raised thresholds.',
    ]
    for (const text of doubts) expect(worker).toContain(text)
    expect(sortNotes(doubts)).toEqual({ warnings: [], checks: doubts })
  })
  it('drop what has been checked against the drawings', () => {
    const done = [
      'Check the west steps and both landings in Building 09.',
      'Check both landings on the six curved steps into Building 08. The ramp is beside the stairs.',
      'Check that door 1948987 opens at the foot of the six side steps into 08-S101. Both landings are on Floor 1.',
    ]
    for (const text of done) expect(worker).toContain(text)
    expect(sortNotes(done)).toEqual({ warnings: [], checks: [] })
    const flights = graph.t.filter(({ id }) => ['1644499', '1620957', '1949419'].includes(id))
    expect(flights.map((t) => t as unknown as { up: number; steps: number })).toMatchObject(
      Array(3).fill({ up: 1, steps: 6 }),
    )
    for (const flight of flights) {
      const edges = graph.e.filter((e) => e.change !== undefined && graph.t[e.change] === flight)
      expect(edges).toHaveLength(1)
      for (const end of [edges[0].a, edges[0].b])
        expect(graph.e.some((e) => e !== edges[0] && (e.a === end || e.b === end))).toBe(true)
    }
  })
  it('tell a visitor what is of use, in plain words', () => {
    const shutter = 'Check that the cafeteria shutter is open.'
    const shared = ' is a point in a shared area. No separate room door is required.'
    for (const text of [shutter, shared]) expect(worker).toContain(text)
    expect(sortNotes([shutter, '07-300' + shared, 'Something new.'])).toEqual({
      warnings: [
        'This way goes through the cafeteria. Its shutter may be closed.',
        '07-300 is part of an open area, with no door of its own.',
      ],
      checks: ['Something new.'],
    })
  })
  it('warn of vehicles at an entrance, without the rest of its review', () => {
    const at = (room: string) => {
      const row = approaches.candidates.find((entry) => entry.room === room)!
      return sortNotes([room + ' · ' + row.review]).warnings
    }
    expect(at('10-B500')).toEqual(['Watch for vehicles on the service drive.'])
    expect(at('08-156')).toEqual(['Stay clear of the service drive.'])
    expect(at('10-1300')).toEqual(['Stay clear of the service drive.'])
    expect(at('09-270')).toEqual([])
  })
  it('leave no doubt about the drawings on any trip, indoors or out', async () => {
    const places = graph.places.filter((p) => p.d.length).map((p) => p.key)
    const rooms = places.map((key) => campus.directory.get(key)!)
    const seen = new Set<string>()
    let hidden = 0
    const read = (trip?: Awaited<ReturnType<typeof go>>) => {
      for (const text of trip?.warnings ?? []) seen.add(text)
      hidden += trip?.checks?.length ?? 0
    }
    for (let i = 0; i < rooms.length; i++)
      for (const profile of ['walk', 'nosteps'] as const)
        read(await go(rooms[i], rooms[(i * 7919 + 31) % rooms.length], { profile }).catch(() => undefined))
    const { anchor, choices } = campus.network
    for (const id of choices.filter((_, i) => i % 5 === 0))
      for (const to of rooms.filter((_, i) => i % 200 === 7))
        read(await go(anchor(id), to, { outside: true }).catch(() => undefined))
    expect(hidden).toBeGreaterThan(500)
    expect([...seen].some((text) => text.startsWith('Watch for vehicles'))).toBe(true)
    expect([...seen].filter((text) => surveyor.test(text))).toEqual([])
  }, 60_000)
  it('are all listed for the editor by the place they are about', () => {
    type Edge = { sillMm?: number; door?: number | string; flags?: (number | string)[] }
    type Stop = { approachSills?: [vertex: number, door: number, mm: number][] }
    const of = (kind: string) => new Set(checks.filter((row) => row.kind === kind).map(({ id }) => id))
    const edges = graph.e as Edge[]
    const sills = [
      ...edges.filter((e) => e.sillMm).map((e) => String(e.door)),
      ...(graph.places as Stop[]).flatMap((p) => (p.approachSills ?? []).map(([, door]) => String(door))),
    ]
    expect(of('sill')).toEqual(new Set(sills))
    expect(of('passage')).toEqual(
      new Set(edges.flatMap((e) => (e.flags ?? []).map(String)).filter((flag) => /^\d\d-/.test(flag))),
    )
    expect(of('ramp')).toEqual(new Set(graph.t.filter(({ k }) => k === 'ramp').map(({ id }) => id)))
  })
})
