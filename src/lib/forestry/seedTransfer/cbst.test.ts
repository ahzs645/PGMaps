import { describe, expect, it } from 'vitest'
import {
  acceptableSources,
  candidateSeedlots,
  cbstSpeciesFor,
  geneticWorthValue,
  CBST_VARIANTS,
  intersectBySeed,
  minimumShare,
  rankSeedlots,
  seedlotRow,
  transferRow,
  unregisteredSources,
  variantBox,
  type SeedlotRow,
  type TransferRow,
} from './cbst'

const t = (site: string, seed: string, htp: number, suit = '1'): TransferRow =>
  transferRow({ BECvar_site: site, BECvar_seed: seed, HTp_pred: String(htp), Sp_suit_site: '1', Sp_suit_seed: suit })
const s = (site: string, seed: string, htp: number, seedlot = '', cls = 'B', gw = ''): SeedlotRow =>
  seedlotRow({
    BECvar_site: site,
    BECvar_seed: seed,
    MigrationDistance: String(htp),
    Seedlot: seedlot,
    GeneticClass: cls,
    GW: gw,
  })

describe('CBST selection (port of main.js)', () => {
  it('keeps the tool’s variant order for the point-file boxes', () => {
    expect(CBST_VARIANTS).toHaveLength(218)
    expect(variantBox('BAFAun')).toEqual({ minX: -1, minY: -1, maxX: 1, maxY: 1 })
    // SBSmh is id 202 in becStore.js, the value the live tool's select gives it.
    expect(variantBox('SBSmh')).toEqual({ minX: 2009, minY: -1, maxX: 2011, maxY: 1 })
    expect(variantBox('SBSmh_new')).toBeNull()
  })

  it('uses each species’ own minimum', () => {
    expect(minimumShare('PLI')).toBe(0.975)
    expect(minimumShare('BG')).toBe(0.985)
    expect(minimumShare('PW')).toBe(0.96)
  })

  it('accepts seed variants at or over the minimum, inclusive', () => {
    const rows = new Map([['SBSmh', [t('SBSmh', 'A', 0.975), t('SBSmh', 'B', 0.9749), t('SBSmh', 'C', 0.99)]]])
    expect(acceptableSources('PLI', ['SBSmh'], rows).map((r) => r.seed)).toEqual(['A', 'C'])
  })

  it('takes only seed variants acceptable at every site variant, keeping the first site’s row', () => {
    const rows = new Map([
      ['V1', [t('V1', 'A', 0.98), t('V1', 'B', 0.99), t('V1', 'C', 0.99)]],
      ['V2', [t('V2', 'B', 0.976), t('V2', 'C', 0.9)]],
      ['V3', [t('V3', 'B', 0.995), t('V3', 'A', 0.99)]],
    ])
    const out = acceptableSources('SX', ['V1', 'V2', 'V3'], rows)
    expect(out.map((r) => [r.site, r.seed, r.htp])).toEqual([['V1', 'B', 0.99]])
    expect(intersectBySeed([])).toEqual([])
  })

  it('ignores rows of another site that came back in a box', () => {
    const rows = new Map([['V1', [t('V1', 'A', 0.99), t('V9', 'B', 0.99)]]])
    expect(acceptableSources('PLI', ['V1'], rows).map((r) => r.seed)).toEqual(['A'])
  })

  it('lists seedlots by the seed variant’s height at the site, and the variants without one', () => {
    const rows = new Map([
      [
        'V1',
        [
          s('V1', 'A', 0.98, '100', 'A', 'GVO+12'),
          s('V1', 'A', 0.98, '101', 'B'),
          s('V1', 'B', 0.99),
          s('V1', 'C', 0.97, '300'),
          s('V1', 'D', 0.985, '400', 'A', 'GVO+20'),
        ],
      ],
    ])
    const out = candidateSeedlots('PLI', ['V1'], rows)
    expect(out.map((r) => r.seedlot)).toEqual(['100', '101', '', '400'])
    expect(rankSeedlots(out).map((r) => r.seedlot)).toEqual(['400', '100', '101'])
    expect(unregisteredSources(out)).toEqual(['B'])
  })

  it('reads blanks as the tool does', () => {
    const row = s('V1', 'A', 0.98)
    expect(row.gw).toBe('')
    expect(row.gwValue).toBeNull()
    expect(s('V1', 'A', 0.98, '1', 'B', '0')).toMatchObject({ gw: '', gwValue: null })
    expect(s('V1', 'A', 0.98, '1', 'A', 'GVO+14')).toMatchObject({ gw: 'GVO+14', gwValue: 14 })
    expect(geneticWorthValue('GVO+03')).toBe(3)
    expect(geneticWorthValue('7.5')).toBe(7.5)
    expect(row.seedlot).toBe('')
    expect(transferRow({ BECvarfut_plantation: 'V2', BECvar_seed: 'A', HTp_pred: 'x' })).toMatchObject({
      site: 'V2',
      htp: Number.NaN,
      suitableAtSeed: false,
    })
  })

  it('maps CCISS species to CBST species by variety', () => {
    expect(cbstSpeciesFor('Pl', 'SBSmh')).toBe('PLI')
    expect(cbstSpeciesFor('Pl', 'CWHxm1')).toBe('PLC')
    expect(cbstSpeciesFor('Fd', 'CDFmm')).toBe('FDC')
    expect(cbstSpeciesFor('Fd', 'IDFdk1')).toBe('FDI')
    expect(cbstSpeciesFor('Fd', null)).toBe('FDI')
    expect(cbstSpeciesFor('Sx', 'SBSmh')).toBe('SX')
    expect(cbstSpeciesFor('Cw', 'ICHmw3')).toBe('CW')
    expect(cbstSpeciesFor('Ac', 'SBSmh')).toBeNull()
    expect(cbstSpeciesFor('Mb', 'CWHxm1')).toBeNull()
  })
})
