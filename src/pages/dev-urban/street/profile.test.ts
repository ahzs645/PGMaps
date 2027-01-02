import { describe, expect, it } from 'vitest'
import { layoutStreetBands } from '@pgmaps/geo-toolkit/planning'
import { initialHistory, streetReducer } from './history'
import { parseStreetProfile } from './parse'
import {
  fitProfile,
  locateUtility,
  makeZone,
  mirrorStreet,
  nextBlock,
  presetProfile,
  presets,
  shiftDivider,
  streetBands,
  utilityWarnings,
} from './profile'

describe('street profiles', () => {
  it('round-trips every preset and reports its actual occupied width for the map', () => {
    for (const key of Object.keys(presets)) {
      const profile = presetProfile('River Road', key)
      const parsed = parseStreetProfile(JSON.parse(JSON.stringify(profile)))
      expect(parsed).toEqual(profile)
      const placed = streetBands(parsed)
      expect(placed).toHaveLength(parsed.bands.length)
      if (placed.length) expect(layoutStreetBands(placed).width).toBeCloseTo(profile.width)
      for (const item of placed) {
        expect(item.label).toBeTruthy()
        expect(item.color).toMatch(/^#[0-9a-f]{6}$/)
      }
    }
    const custom = { ...presetProfile(), width: 18 }
    expect(layoutStreetBands(streetBands(custom), custom.width).remaining).toBe(-6)
  })

  it('fits to centimetres without moving a locked band or silently accepting infeasible widths', () => {
    const profile = presetProfile()
    profile.bands[0].locked = true
    profile.width = 19.67
    const fitted = fitProfile(profile)!
    expect(fitted[0]).toEqual(profile.bands[0])
    expect(layoutStreetBands(fitted).width).toBeCloseTo(19.67)
    expect(parseStreetProfile({ ...profile, bands: fitted })).toBeTruthy()
    expect(fitProfile({ ...profile, width: 1 })).toBeNull()
    expect(fitProfile({ ...profile, width: 18 })).toBeNull()
    expect(shiftDivider(profile.bands, 0, 1)).toEqual(profile.bands)
    const moved = shiftDivider(profile.bands, 1, 12)
    expect(layoutStreetBands(moved).width).toBeCloseTo(24)
    expect(moved[2].width).toBe(0.25)
  })

  it('mirrors traffic, buildings and underground positions reversibly', () => {
    const profile = presetProfile()
    profile.utilities = [{ kind: 'sewer', depth: 2, fraction: 0.185602 }]
    profile.bands[1].blocks = [{ kind: 'parklet', start: 2, length: 3 }]
    const reversed = mirrorStreet(profile)
    expect(reversed.right).toEqual(profile.left)
    expect(reversed.bands[5].direction).toBe(1)
    expect(reversed.utilities[0].fraction).toBeCloseTo(1 - 0.185602)
    expect(mirrorStreet(reversed)).toEqual(profile)
  })

  it('places a new block in the first gap and checks continuity and bounds on import', () => {
    const band = makeZone('parking')
    const profile = { ...presetProfile(), bands: [band], length: 16 }
    band.blocks = [
      { kind: 'trees', start: 0, length: 4 },
      { kind: 'furniture', start: 6, length: 10 },
    ]
    expect(nextBlock(band.blocks, 16)).toEqual({ kind: 'parklet', start: 4, length: 2 })
    expect(parseStreetProfile(profile)).toEqual(profile)
    expect(() => parseStreetProfile({ ...profile, length: 15 })).toThrow()
    band.blocks[1].start = 2
    expect(() => parseStreetProfile(profile)).toThrow()
    band.blocks = [{ kind: 'trees', start: 1, length: 2 }]
    band.kind = 'drive'
    expect(() => parseStreetProfile(profile)).toThrow()
  })

  it('flags insufficient cover and conflicts without inventing available space', () => {
    const profile = presetProfile()
    profile.utilities.push({ kind: 'sewer', fraction: locateUtility(profile, 'sewer')!, depth: 1.3 })
    expect(utilityWarnings(profile, 0)).toEqual([])
    profile.utilities.push({ ...profile.utilities[0], depth: 0.4 })
    expect(utilityWarnings(profile, 1)).toHaveLength(2)
    profile.utilities[1].fraction = locateUtility(profile, 'sewer', 1)!
    expect(utilityWarnings(profile, 0)).toEqual([])
    expect(utilityWarnings(profile, 1)).toHaveLength(1)
    expect(locateUtility({ ...profile, width: 0.5 }, 'water')).toBeNull()
  })

  it('measures utility cover from the local surface, including a depressed garden', () => {
    const profile = presetProfile()
    profile.bands = [makeZone('walk'), makeZone('rain')]
    profile.width = 5.5
    profile.utilities = [{ kind: 'water', fraction: 0.7, depth: 0.7 }]
    expect(utilityWarnings(profile, 0)).toEqual(['Less than 0.5 m of cover'])
    profile.utilities[0].fraction = 0.2
    expect(utilityWarnings(profile, 0)).toEqual([])
  })

  it('rejects unbounded, nonfinite, unknown and nonserializable project inputs', () => {
    const profile = presetProfile()
    for (const patch of [
      { name: '' },
      { name: 'a'.repeat(81) },
      { width: NaN },
      { width: 6.001 },
      { length: Infinity },
      { crosswalk: 1 },
      { extra: 1 },
      { left: { ...profile.left, floors: 1.5 } },
      { bands: Array(21).fill(profile.bands[0]) },
      { bands: [{ ...profile.bands[0], kind: '__proto__' }] },
      { bands: [{ ...profile.bands[0], width: -1 }] },
      { utilities: [{ kind: 'water', depth: 1, fraction: 2 }] },
      { utilities: [{ kind: 'constructor', depth: 1, fraction: 0.5 }] },
    ])
      expect(() => parseStreetProfile({ ...profile, ...patch })).toThrow()
  })
})

describe('street history', () => {
  it('groups a drag and clears redo after a new edit or imported project', () => {
    const start = initialHistory()
    const selected = streetReducer(start, { type: 'select', index: 1 })
    const dragged = [10, 12, 13].reduce(
      (s, width) => streetReducer(s, { type: 'edit', patch: { width }, drag: true }),
      selected,
    )
    const finish = streetReducer(dragged, { type: 'finish' })
    expect(finish.past).toHaveLength(1)
    const undo = streetReducer(finish, { type: 'undo' })
    expect(undo.current).toEqual(selected.current)
    expect(streetReducer(undo, { type: 'redo' }).current.profile.width).toBe(13)
    expect(streetReducer(undo, { type: 'edit', patch: { width: 15 } }).future).toHaveLength(0)
    const replacement = streetReducer(undo, { type: 'restore', profile: presetProfile('New') })
    expect(replacement.future).toHaveLength(0)
    expect(replacement.current.selected).toBe(0)
    expect(replacement.current.profile.name).toBe('New')
  })
})
