// The port against the live CBST Seedlot Selection Tool. Network: runs only with
// SEED_TRANSFER_LIVE=1 (`SEED_TRANSFER_LIVE=1 npx vitest run src/lib/forestry/seedTransfer`).
// `fixtures/cbst-live-tool.json` holds what the tool's own page listed for four cutblock queries
// (captured with Playwright, see its `how`); this reads the same published files with PGMaps' reader
// and selection and must list the same seed variants and seedlots.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isCbstSpecies } from './cbst'
import { cachedRanges, CBST_VARIANT_MAP, cbstFiles, httpRanges, selectForCutblock, variantAt } from './source'

interface LiveQuery {
  species: string
  sites: string[]
  sources: [string, number, string][]
  seedlots: string[]
}
const live = JSON.parse(readFileSync(new URL('./fixtures/cbst-live-tool.json', import.meta.url), 'utf8')) as {
  queries: LiveQuery[]
}

const run = process.env.SEED_TRANSFER_LIVE === '1'

describe.runIf(run)('CBST port against the live tool', () => {
  for (const query of live.queries) {
    it(`${query.species} at ${query.sites.join(' + ')}`, { timeout: 120_000 }, async () => {
      if (!isCbstSpecies(query.species)) throw new Error(query.species)
      const files = cbstFiles(query.species)
      const result = await selectForCutblock(
        { transfers: httpRanges(fetch, files.transfers), seedlots: httpRanges(fetch, files.seedlots) },
        query.species,
        query.sites,
      )
      const sources = result.sources
        .map((row) => [row.seed, row.htp, row.suitableAtSeed ? 'Suitable' : 'Not Suitable'])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || Number(a[1]) - Number(b[1]))
      const expected = [...query.sources].sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1])
      expect(sources).toEqual(expected)
      const seedlots = result.seedlots
        .map((row) => `${row.seedlot === '' ? '0' : row.seedlot}|${row.seed}|${row.geneticClass}`)
        .sort()
      expect(seedlots).toEqual([...query.seedlots].sort())
    })
  }

  it('finds the BEC variant at points from the tool’s own map', { timeout: 120_000 }, async () => {
    const read = cachedRanges(httpRanges(fetch, CBST_VARIANT_MAP))
    // The CCISS test point in Prince George; CCISS's reference BGC raster reads SBSmh there.
    expect(await variantAt(read, -122.7497, 53.9171)).toBe('SBSmh')
    // DataBC's current BEC map (WHSE_FOREST_VEGETATION.BEC_BIOGEOCLIMATIC_POLY, 20 December 2026)
    // agrees at these three ...
    expect(await variantAt(read, -120.35, 50.68)).toBe('BGxh2')
    expect(await variantAt(read, -127.17, 54.78)).toBe('SBSdk')
    expect(await variantAt(read, -123.7, 48.78)).toBe('CDFmm')
    // ... and not here: BEC 10 (the tool's tables) calls it CWHxm2, the current map CWHdm2, a variant
    // the tables do not have. Hence the tool's own map, not DataBC's.
    expect(await variantAt(read, -125.5, 50.1)).toBe('CWHxm2')
    // Open water off Vancouver Island: no variant.
    expect(await variantAt(read, -131, 49)).toBeNull()
  })
})
