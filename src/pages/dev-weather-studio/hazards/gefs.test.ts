import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GEFS_BANDS, gefsRecords, gefsTime, MILTON_CYCLE, type GefsTracks } from './gefs'
import { milton, TROPICAL_REPLAY_TIMES } from './milton'
import { HOUR, utc } from './records'

const tracks: GefsTracks = JSON.parse(readFileSync(new URL('./milton-gefs.json', import.meta.url), 'utf8'))

describe('Milton GEFS replay', () => {
  it('retains the 30 perturbations, control and published mean at all 21 six-hour steps', () => {
    const paths = gefsRecords(tracks, MILTON_CYCLE).filter((r) => r.geometry.type === 'LineString')
    expect(paths.filter((p) => p.ensemble === 'member')).toHaveLength(30)
    expect(paths.map((p) => p.ensemble).slice(-2)).toEqual(['control', 'mean'])
    expect(new Set(paths.map((p) => p.title)).size).toBe(32)
    for (let index = 0; index <= 20; index++) {
      const t = MILTON_CYCLE + index * 6 * HOUR
      const current = gefsRecords(tracks, t).filter((r) => r.geometry.type === 'Point')
      expect(current).toHaveLength(32)
      current.forEach((p, i) => {
        const g = paths[i].geometry
        expect(g.type === 'LineString' && g.coordinates.length).toBe(21)
        expect(g.type === 'LineString' && g.coordinates[index]).toEqual(p.geometry.coordinates)
        expect(p.subtitle).toBe(utc(t))
        expect(p.color).toBe(GEFS_BANDS[p.ensemble!].color)
      })
    }
  })
  it('uses the preceding GEFS cycle point for the 15 UTC advisory and displays actual archived intensities', () => {
    const [first] = TROPICAL_REPLAY_TIMES
    expect(gefsTime(first)).toBe(MILTON_CYCLE)
    const record = gefsRecords(tracks, first).find((r) => r.geometry.type === 'Point' && r.title.includes('AP01'))
    expect(record?.geometry.coordinates).toEqual([-88.5, 22.5])
    expect(record?.rows).toContainEqual(['Model wind', '57 kt'])
    const mean = gefsRecords(tracks, MILTON_CYCLE + 120 * HOUR).find(
      (r) => r.geometry.type === 'Point' && r.ensemble === 'mean',
    )
    expect(mean?.geometry.coordinates).toEqual([-65.2, 32.6])
    expect(mean?.rows).toContainEqual(['Pressure', '1006 hPa'])
    expect(gefsRecords(tracks, MILTON_CYCLE - 1)).toEqual([])
    expect(gefsRecords(tracks, NaN)).toEqual([])
    expect(gefsRecords(tracks, MILTON_CYCLE + 120 * HOUR + 1)).toEqual([])
  })
  it('adds only the ensemble overlay and credit, preserving every NHC frame, wind sector and focus', () => {
    for (const t of TROPICAL_REPLAY_TIMES) {
      const original = milton(t)
      const combined = milton(t, tracks)
      expect(original.source).not.toContain('GEFS')
      expect(combined.source).toContain('GEFS')
      expect(combined.asOf).toEqual(t)
      expect(combined.focus).toEqual(original.focus)
      expect(combined.records.filter((r) => !r.ensemble)).toEqual(original.records)
    }
  })
})
