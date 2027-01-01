import { describe, expect, it } from 'vitest'
import type { RoomStat, StatPlace } from '../campusStatsTypes'
import { roomId } from '../campusStatsView'
import { stats } from './campus.testing'
import { roomUse, roomUsesData } from './roomUsesData'

describe('paired walks by room use', () => {
  it('returns only generic labels and gives a mixed use one home', () => {
    expect(roomUse('Alex Example')).toBe('Other')
    expect(roomUse('Lab Office')).toBe('Offices')
    expect(roomUse('Chem Lab · Office')).toBe('Labs')
    expect(roomUse('Collaborative space')).toBe('Other')
    expect(roomUse('Tiered Classroom')).toBe('Teaching')
  })

  it('matches by storey and key, keeps zero, and excludes rooms missing either route from both medians', () => {
    const one: StatPlace = { name: 'Office', building: '03', storey: '1', key: 'same', at: [0, 0] }
    const two: StatPlace = { ...one, storey: '2' }
    const three = { ...one, key: 'three' }
    const four = { ...one, key: 'four' }
    const walk = (room: StatPlace, metres: number): RoomStat => ({ room, metres, seconds: metres })
    const result = roomUsesData(
      {
        rooms: [one, two, three, four],
        field: (kind) =>
          kind === 'washroom'
            ? [walk(one, 0), walk(two, 10), walk(three, 100), { room: four }]
            : [walk(four, 100), { room: three }, { ...walk(two, 20), unconfirmedLift: true }, walk(one, 10)],
      },
      'exit',
      'walk',
    )
    expect(result).toMatchObject({
      paired: 2,
      total: 4,
      unconfirmed: 1,
      rows: [{ label: 'Offices', count: 2, total: 4, washroom: 5, exit: 15 }],
    })
  })

  it.each(['walk', 'nosteps'] as const)(
    'accounts for the campus and links each use to its nearest example for %s',
    (profile) => {
      for (const target of ['washroom', 'exit'] as const) {
        const { rows, total, paired } = roomUsesData(stats, target, profile)
        expect(total).toBe(stats.rooms.length)
        expect(paired).toBe(profile === 'walk' ? 875 : 870)
        expect(rows.reduce((sum, row) => sum + row.count, 0)).toBe(paired)
        expect(rows.reduce((sum, row) => sum + row.total, 0)).toBe(total)
        const offices = rows.find((row) => row.label === 'Offices')!
        const labs = rows.find((row) => row.label === 'Labs')!
        expect(offices.washroom).toBeLessThan(labs.washroom)
        expect(offices.exit).toBeGreaterThan(labs.exit)
        const eligible = new Set(
          stats
            .field(target === 'washroom' ? 'exit' : 'washroom', profile)
            .filter((r) => r.metres !== undefined)
            .map((r) => roomId(r.room)),
        )
        const field = stats.field(target, profile).filter((r) => r.metres !== undefined && eligible.has(roomId(r.room)))
        rows.forEach((row, index) => {
          if (index) expect(row[target]).toBeLessThanOrEqual(rows[index - 1][target])
          const group = field.filter(({ room }) => roomUse(room.name) === row.label)
          const distance = (r: RoomStat) => Math.abs(r.metres! - row[target])
          const sample = group.find(({ room }) => roomId(room) === roomId(row.example))!
          expect(distance(sample)).toBe(Math.min(...group.map(distance)))
        })
      }
    },
  )

  it('retains a building when a route setting leaves none of its rooms with both walks', () => {
    expect(roomUsesData(stats, 'exit', 'nosteps', '11')).toMatchObject({ total: 5, paired: 0, rows: [] })
    const { rows, paired, total } = roomUsesData(stats, 'washroom', 'walk', '11')
    expect(paired).toBe(total)
    expect(rows).toHaveLength(1)
    expect(rows[0].example.building).toBe('11')
  })
})
