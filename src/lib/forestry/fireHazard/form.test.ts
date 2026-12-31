import { describe, expect, it } from 'vitest'
import { abateText, hazardForm, ignitionOf, levelText } from './form'

const wansa = { office: 'Prince George BC Timber Sales Business Area', operatingArea: 'Wansa' }
const row = (rows: { label: string; points?: number; value?: string }[], label: string) =>
  rows.find((r) => r.label === label)!

describe('BC Timber Sales’ fire hazard form', () => {
  it('finds an operating area however its name is written, and guesses at none', () => {
    expect(ignitionOf(wansa.office, wansa.operatingArea)).toBeDefined()
    expect(ignitionOf('Cariboo - Chilcotin BC Timber Sales Business Area', 'Milburn')).toBeDefined()
    expect(ignitionOf(wansa.office, 'Milburn')).toBeUndefined()
    expect(ignitionOf(undefined, 'Wansa')).toBeUndefined()
  })
  it('scores distances, size, slope and aspect by the guide’s bands', () => {
    const { consequence, spread } = hazardForm(
      { community: 400, hydro: 900, watershed: null, slope: 36, aspect: 'SW' },
      41,
      wansa,
    )
    expect(consequence.rows.map((r) => r.points)).toEqual([13, 6, 1, undefined])
    expect(row(spread.rows, 'Size of the block').points).toBe(5)
    expect(row(spread.rows, 'Way it faces').points).toBe(4)
    expect(row(spread.rows, 'Slope of the steepest third').points).toBe(3)
    // 20 points with the planner's own row still open, which can add 7.
    expect(consequence).toMatchObject({ least: 'High', most: 'Extreme' })
  })
  it('leaves what was not read open, and never scores the slash from a desk', () => {
    const { consequence, fuel } = hazardForm({}, 10)
    expect(consequence.rows.every((r) => r.points === undefined)).toBe(true)
    expect(levelText(fuel)).toBe('Low to extreme')
    expect(fuel.rows.every((r) => r.by === 'on site')).toBe(true)
  })
  it('says from which fuel rating slash has to be dealt with', () => {
    const remote = hazardForm({ community: null, hydro: null, watershed: null, slope: 5, aspect: 'N' }, 10, wansa)
    expect(remote.abateFrom.least).toBeNull()
    expect(abateText(remote)).toMatch(/fuel rating or not at all, depending on the rows still open/)
    const town = hazardForm({ community: 0, hydro: 0, watershed: 0, slope: 50, aspect: 'S' }, 70, wansa)
    expect(town.consequence).toMatchObject({ least: 'Extreme', most: 'Extreme' })
    expect(town.abateFrom.most).toBe('Low')
  })
})
