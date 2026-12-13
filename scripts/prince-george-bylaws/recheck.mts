import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { toAlbers, area } from '../../src/lib/geo/albersOverlay.ts'
import { boundsOf, extentsIntersect, type CityFeature } from '../../src/maps/bcassessment/bylaws/cityLayers.ts'
import { measure, checkCadastre, alignmentTolerance } from '../../src/maps/bcassessment/bylaws/measure.ts'
import { baseZone } from '../../src/maps/bcassessment/bylaws/municipal/zoning.ts'
import { evaluate } from '../../src/maps/bcassessment/bylaws/municipal/engine.ts'
import { observation } from '../../src/maps/bcassessment/bylaws/municipal/model.ts'
import { catalogue, read } from './inputs.mts'

interface Difference {
  feature: number
  pid: string | null
  attribute: string[]
  mapped: string[]
  reversal: boolean
}

// Replay the flagged City footprints with the application's overlay code (JSTS).
// The Python sampler calculated the reference areas with GEOS. Both use City data.
export function recheck(
  folder: string,
  source: { records: number; ordered_feature_sha256: string },
  spatial: { feature: CityFeature; extent: ReturnType<typeof boundsOf> }[],
  differences: Difference[],
) {
  const lots = read(join(folder, 'lots.json'))
  assert.equal(lots.metadata.ordered_feature_sha256, source.ordered_feature_sha256)
  assert.equal(lots.features.length, source.records)
  const checks = {
    checked: 0,
    matchingCodes: 0,
    withoutNumericPid: 0,
    planReferences: 0,
    otherIdentifiers: 0,
    suffixOnly: 0,
    reversalsWithPlanReference: 0,
    reversalsWithMinimumsWithheld: 0,
  }
  const mismatches: number[] = []
  for (const d of differences) {
    const lot: CityFeature = lots.features[d.feature]
    const footprint = toAlbers(lot.geometry)
    const extent = boundsOf(lot.geometry)
    const { cityZones } = checkCadastre(footprint, [lot])
    assert.deepEqual(cityZones, d.attribute, 'Cadastral field differs from replay')
    const active = spatial.filter((s) => extentsIntersect(s.extent, extent)).map((s) => s.feature)
    const result = measure(footprint, active, 'ZONECODE')
    const codes = result.labels
      .filter((l) => l.squareMetres > alignmentTolerance(area(footprint)))
      .map((l) => l.name)
      .sort()
    checks.checked++
    if (codes.join('|') === d.mapped.join('|')) checks.matchingCodes++
    else mismatches.push(d.feature)
    const token = String(lot.properties.ParcelID ?? '').trim()
    assert.equal(d.pid, /^\d{9}$/.test(token) ? token : null, 'PID differs from the source')
    if (d.reversal) {
      const plan = String(lot.properties.LegalPlanID ?? '')
      const check = evaluate(
        catalogue,
        {
          pid: d.pid,
          address: '',
          parcelArea: area(footprint),
          outsideCity: false,
          notes: [],
          legal: { lot: '', districtLot: '', plan },
          cityZoning: { attribute: d.attribute, mapped: codes, records: 1 },
          overlays: [
            { id: 'zoning', status: 'mapped', squareMetres: area(footprint), labels: result.labels, notes: [] },
          ],
        },
        { date: observation.observed, work: ['subdivision'], form: 'single', numbers: { area: 1000, width: 25 } },
        { amendments: [], exhibits: [] },
      )
      const held = check.findings.filter((f) => f.id.endsWith('.subdivision.exceptions'))
      if (held.length) {
        for (const f of held) {
          const prefix = f.id.split('.')[0] + '.subdivision.'
          assert(!check.findings.some((v) => v.id.startsWith(prefix) && /\.(width|area)\.min$/.test(v.id)))
        }
        checks.reversalsWithMinimumsWithheld++
      }
    }
    if (!d.pid) {
      checks.withoutNumericPid++
      if (token && token === String(lot.properties.LegalPlanID ?? '').trim()) {
        checks.planReferences++
        if (d.reversal) checks.reversalsWithPlanReference++
      } else checks.otherIdentifiers++
    }
    const bases = (list: string[]) => [...new Set(list.map(baseZone))].sort().join('|')
    if (bases(cityZones) === bases(codes)) checks.suffixOnly++
  }
  assert.equal(mismatches.length, 0, 'Investigate application and sampler overlay differences: ' + mismatches.length)
  return checks
}
