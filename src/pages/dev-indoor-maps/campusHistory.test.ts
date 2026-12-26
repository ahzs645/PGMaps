import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bridges } from './bridgeDecks'
import ground from './campus-history-ground.json'
import raw from './campus-history.json'
import marksFile from './campus-marks.json'
import siteFile from './campus-site.json'
import {
  campusThen,
  FIRST_YEAR,
  historySteps,
  LAST_YEAR,
  openedIn,
  openings,
  PLANNED,
  readCampusHistory,
  risingOutlines,
} from './campusHistory'
import { readMarks } from './campusMarks'
import { readCampusSite } from './campusSite'
import { notStanding } from './campusHistoryGround'
import { shelters, standingPieces } from './outdoorPieces'

const history = readCampusHistory(raw)
const site = readCampusSite(siteFile)
const standing = (year: number) => {
  const { buildings } = campusThen(history, year)
  return site.buildings.map(({ id }) => id).filter((id) => !buildings.has(id))
}

describe('campus history', () => {
  it('dates every building, parking lot, shelter and bridge on the map', () => {
    const on = (pick: (item: (typeof history.opened)[number]) => readonly string[]) =>
      history.opened.flatMap(pick).sort()
    expect(on(({ building }) => (building ? [building] : []))).toEqual(site.buildings.map(({ id }) => id).sort())
    expect(on(({ lots }) => lots ?? [])).toEqual(site.lots.map(({ id }) => id).sort())
    expect(on(({ pieces }) => pieces ?? [])).toEqual(
      [...shelters, ...bridges, { id: 'fire-circle' }, { id: 'dome' }].map(({ id }) => id).sort(),
    )
  })
  it('shows each building and lot by its mark once it is there', () => {
    const dated = history.opened.flatMap(({ marks }) => marks ?? [])
    const known = readMarks(marksFile)
    for (const { id, kind } of known)
      if (kind === 'campus-building' || kind === 'parking-lot') expect(dated).toContain(id)
    for (const id of dated) expect(known.some((mark) => mark.id === id)).toBe(true)
    expect(campusThen(history, FIRST_YEAR).marks).toEqual(new Set(['power-plant']))
  })
  it('dates the lights and stairs from the ground beside them', () => {
    const counts = [1994, 1997, 2003, 2007, 2026].map((year) => standingPieces.length - notStanding(year).size)
    expect(counts).toEqual([...counts].sort((a, b) => a - b))
    expect(counts[0]).toBeGreaterThan(0)
    expect(counts.at(-1)).toBe(standingPieces.length)
    // Keyoh opened in 2003, and its court with it.
    expect(notStanding(1998)).toContain('keyoh-court')
    expect(notStanding(2004)).not.toContain('keyoh-court')
    expect(campusThen(history, 1998, notStanding(1998)).pieces).toContain('keyoh-court')
    // These two are newer than the ground beside them.
    expect(notStanding(2023)).toContain('cabin')
    expect(notStanding(2006)).toContain('building-10-west-upper')
  })
  it("draws today's walks, each from its own year", () => {
    const today: { id: string }[] = JSON.parse(
      readFileSync(new URL('./campus-roads.json', import.meta.url), 'utf8'),
    ).features
    const walks = ground.features.filter(({ properties }) => properties.kind === 'walk')
    expect(walks.length).toBeGreaterThan(50)
    // `walk-lab-court-3` is a part of `lab-court`.
    for (const { properties } of walks)
      expect(
        today.some(({ id }) => ('walk-' + properties.id.slice(5) + '-').startsWith(`walk-${id}-`)),
        properties.id,
      ).toBe(true)
    const from = (id: string) => walks.find(({ properties }) => properties.id === id)?.properties.from
    expect(from('walk-conference-ramp')).toBeGreaterThan(2024)
  })
  it('opens on the first campus and ends on the one of today', () => {
    expect(standing(FIRST_YEAR)).toEqual(['02', '03', '04', '05', '06', '07'])
    expect(standing(2003)).not.toContain('09')
    expect(standing(2004)).toContain('09')
    for (const year of [LAST_YEAR, PLANNED]) {
      const { buildings, lots, pieces: missing } = campusThen(history, year)
      expect([buildings.size, lots.size, missing.size]).toEqual([0, 0, 0])
    }
  })
  it('outlines a building while it goes up, until it opens', () => {
    const rising = (year: number) =>
      risingOutlines(history, site, year).features.map(({ properties }) => properties!.id)
    expect(rising(2005)).toEqual(['10'])
    expect(rising(2006)).toEqual(['10', '14'])
    expect(rising(2007)).toEqual([])
  })
  it('has a step for each year and one for the plan', () => {
    expect(historySteps).toHaveLength(LAST_YEAR - FIRST_YEAR + 2)
    expect(historySteps.at(-1)!.label).toBe('Planned')
    expect(openings(history).get('2007')).toBe(openedIn(history, 2007).length)
  })
  it('gives sources as links and no years that do not fit', () => {
    for (const { source } of [...history.opened, ...history.planned])
      if (source) expect(new URL(source.url).protocol).toBe('https:')
    expect(() => readCampusHistory({ ...raw, opened: [{ id: 'x', name: 'X', year: 2030 }] })).toThrow('does not fit')
    expect(() => readCampusHistory({})).toThrow('could not be read')
  })
  it('draws ground with years in order', () => {
    for (const { properties } of ground.features as { properties: { from?: number; until?: number } }[])
      expect(properties.until ?? PLANNED).toBeGreaterThan(properties.from ?? 0)
  })
})
