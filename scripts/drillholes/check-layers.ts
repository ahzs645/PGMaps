/**
 * Run with npx tsx scripts/drillholes/check-layers.ts /path/to/bc-drillholes-package.zip.
 * Hides each hole of each report in turn and prints how far its layers were missed by. Reads the user's file locally
 * and prints only aggregates by report. No elevation or fault requests.
 */
import { readFileSync } from 'node:fs'
import { placeHoles } from '../../src/lib/drillholes/geometry'
import { isLayerBorneOut, layerHoles, layerModel, usualLayerReach } from '../../src/lib/drillholes/layers'
import { readPackage } from '../../src/lib/drillholes/package'
import { readHole, readSites, type Site } from '../../src/lib/drillholes/sites'

const path = process.argv[2]
if (!path) throw new Error('Provide the path to the drillhole package zip.')
const data = readPackage(readFileSync(path))
const reports = new Map<string, Site[]>()
for (const site of readSites(data))
  if (site.view === 'holes') reports.set(site.report, [...(reports.get(site.report) ?? []), site])
const round = (metres: number) => (Number.isNaN(metres) ? null : Number(metres.toFixed(1)))
const results = [...reports].flatMap(([report, sites]) => {
  const holes = layerHoles(placeHoles(sites.map((site) => ({ site, ...readHole(data, site) }))))
  if (holes.length < 3) return []
  const reach = usualLayerReach(holes)
  const { layers } = layerModel(holes, reach)
  return layers.map(({ name, cover, check }) => ({
    report,
    layer: cover ? 'loose ground' : name,
    reach,
    holes: check.holes,
    tested: check.tested,
    miss: round(check.miss),
    flatMiss: round(check.flatMiss),
    borneOut: isLayerBorneOut(check),
  }))
})
console.log(JSON.stringify({ made: data.made, reports: reports.size, results }, null, 2))
