import { describe, expect, it } from 'vitest'
import {
  areaLiesInside,
  areaMatches,
  areaPath,
  areaPathText,
  levelCoverage,
  levelLiesInside,
  levelReaches,
  levelRelation,
  levelsInside,
  levelSteps,
  shortLevelLabel,
  versionLabel,
} from './hierarchy'
import { BOUNDARY_EXPLORER_SOURCE_OPTIONS, getLevelOptionsForSource } from './options'

// The properties each source really publishes, cut to the ones that matter.
const chsa = {
  source: 'bcHealth',
  level: 'chsa',
  code: '1440',
  properties: {
    CMNTY_HLTH_SERV_AREA_CODE: '1440',
    LOCAL_HLTH_AREA_CODE: '144',
    LOCAL_HLTH_AREA_NAME: '100 Mile House',
    HLTH_SERVICE_DLVR_AREA_CODE: '14',
    HLTH_SERVICE_DLVR_AREA_NAME: 'Thompson Cariboo Shuswap',
    HLTH_AUTHORITY_CODE: '1',
    HLTH_AUTHORITY_NAME: 'Interior',
  },
} as const

describe('study-area hierarchy', () => {
  it('lists every level of every source once, as a step or as a variant of one', () => {
    for (const { value: source } of BOUNDARY_EXPLORER_SOURCE_OPTIONS) {
      const listed = levelSteps(source).flatMap((step) => [step.level, ...step.variants])
      expect(listed.sort(), source).toEqual(
        getLevelOptionsForSource(source)
          .map((option) => option.value)
          .sort(),
      )
    }
  })

  it('tells a real hierarchy from a choice and from areas that overlap', () => {
    expect(levelRelation('bcHealth')).toBe('nested')
    expect(levelRelation('cityPG')).toBe('choice')
    expect(levelRelation('namedWatershed')).toBe('overlapping')
    expect(levelRelation('regionalDistrict')).toBe('single')
    expect(levelsInside('cityPG', 'elementarySchoolCatchment')).toEqual([])
  })

  it('reads the path of an area, largest first', () => {
    expect(areaPathText(areaPath(chsa))).toBe('Interior › Thompson Cariboo Shuswap › 100 Mile House')
    expect(areaPath({ source: 'postal', level: 'fsa', code: 'V2N', properties: {} }).map((ref) => ref.code)).toEqual([
      'V',
      'V2',
    ])
  })

  it('falls back to the code where a parent has no name, and leaves out a parent that is not recorded', () => {
    const csd = { source: 'census', level: 'csd', code: '5953023', properties: { CDUID: '5953', CSDUID: '5953023' } }
    expect(areaPath(csd as never)).toEqual([{ level: 'cd', code: '5953', name: '5953' }])
    // An NR Region does not say which Area it is in.
    expect(areaPath({ source: 'nrAdmin', level: 'nrRegion', code: 'RCB', properties: {} })).toEqual([])
  })

  it('keeps the areas inside one parent, at any depth and for a variant level', () => {
    expect(areaLiesInside(chsa, { level: 'healthAuthority', code: '1' })).toBe(true)
    expect(areaLiesInside(chsa, { level: 'hsda', code: '42' })).toBe(false)
    const da = { source: 'census', level: 'bcDaSimplified', code: '59530056', properties: { parentCsdId: '5953023' } }
    expect(areaLiesInside(da as never, { level: 'csd', code: '5953023' })).toBe(true)
    expect(levelLiesInside('northSouthCsd', 'cd')).toBe(true)
  })

  it('does not claim that Major River Basins hold Watershed Groups', () => {
    expect(levelsInside('watershed', 'majorWatershed')).toEqual([])
    expect(levelsInside('watershed', 'watershedGroup')).toEqual(['assessmentWatershed'])
  })

  it('offers each level an area can be split into', () => {
    expect(levelsInside('census', 'northSouthCsd')).toEqual(['ct', 'da'])
    expect(levelsInside('bcHealth', 'chsa')).toEqual([])
  })

  it('keeps matched health areas out of a census path', () => {
    const da = {
      source: 'census',
      level: 'da',
      code: '1',
      properties: { parentCdId: '5953', parentChsaId: '5210', parentChsaName: 'Prince George City South' },
    } as const
    expect(areaPath(da).map((ref) => ref.level)).toEqual(['cd'])
    expect(areaMatches(da)).toEqual([{ level: 'chsa', code: '5210', name: 'Prince George City South' }])
  })

  it('says what each census level covers, and nothing where a source covers one place', () => {
    expect(levelCoverage('census', 'cd')).toBe('BC')
    expect(levelCoverage('census', 'csd')).toBe('Canada')
    expect(levelCoverage('census', 'northSouthCsd')).toBe('Canada')
    expect(levelCoverage('census', 'ct')).toBe('BC')
    expect(levelCoverage('bcHealth', 'chsa')).toBeNull()
  })

  it('offers no BC-only level from an area outside BC', () => {
    const toronto = { level: 'csd', code: '3520005' } as const
    const princeGeorge = { level: 'csd', code: '5953023' } as const
    expect(levelReaches(toronto, 'cd')).toBe(false)
    expect(levelReaches(toronto, 'ct')).toBe(false)
    expect(levelReaches(princeGeorge, 'ct')).toBe(true)
    // A tract's code is its metropolitan area's, not its province's, and tracts are published for BC alone.
    expect(levelReaches({ level: 'ct', code: '9150001.00' }, 'da')).toBe(true)
  })

  it('leaves out of a name what its source already says, and names versions by what sets them apart', () => {
    expect(levelSteps('census').map((step) => shortLevelLabel(step.level))).toEqual([
      'Division',
      'Subdivision',
      'Tract',
      'Dissemination Area',
      'Dissemination Block',
    ])
    expect(['da', 'bcDaSimplified'].map((level) => versionLabel(level as never))).toEqual(['Prince George', 'All BC'])
  })
})
