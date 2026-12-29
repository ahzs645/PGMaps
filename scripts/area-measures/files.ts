import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AreaMeasureFile } from '../../src/lib/areaMeasures/areaMeasures'
import { homePoints } from '../../src/lib/areaMeasures/nearHome'
import { bikeParkingMeasures } from '../../src/lib/bikeParking/areaMeasures'
import type { BikeParking } from '../../src/lib/bikeParking/types'
import { cityAreaMeasures } from '../../src/lib/cityAccess/areaMeasures'
import type { CityAccess, LonLat, RideNetwork } from '../../src/lib/cityAccess/types'
import { sidewalkMeasures } from '../../src/lib/sidewalks/areaMeasures'
import type { SidewalkCity } from '../../src/lib/sidewalks/types'
import { treeMeasures } from '../../src/lib/treeChange/areaMeasures'
import type { TreeCity } from '../../src/lib/treeChange/types'
import { readJson, root, type CityConfig } from '../city-access/inputs'
import { cityModel } from '../city-access/model'
import { utm } from '../sidewalks/ground'
import { mainStreets, type Config as SidewalkConfig } from '../sidewalks/streets'

const access = (city: string) => readJson<CityAccess>(`public/data/city-access/${city}.json`)
const homes = (city: string) =>
  homePoints(access(city), readJson<RideNetwork>(`public/data/city-access/${city}-rides.json`))

function write(folder: string, city: string, file: AreaMeasureFile) {
  writeFileSync(join(root, 'public/data', folder, `${city}-areas.json`), `${JSON.stringify(file)}\n`)
  console.log(`  ${file.set}: ${Object.keys(file.levels.da!.values).length} measures for the labs`)
}

/** Writes the labs' file of one page's figures from what the page publishes, for one city. */
export const areaFiles: Record<string, (city: string) => void> = {
  cityAccess: (city) => write('city-access', city, cityAreaMeasures(access(city))),
  sidewalks(city) {
    const config = readJson<SidewalkConfig>(`scripts/sidewalks/cities/${city}.json`)
    const { blocks } = access(city)
    const pieces = readJson<GeoJSON.FeatureCollection<GeoJSON.LineString>>(
      `public/data/sidewalks/${city}-pieces.geojson`,
    )
    const file = sidewalkMeasures(
      readJson<SidewalkCity>(`public/data/sidewalks/${city}.json`),
      pieces.features.map(({ geometry }) => geometry.coordinates as LonLat[]),
      mainStreets(config, blocks, utm(config.utm)).flatMap(({ points }) => points),
      homes(city),
      blocks,
    )
    write('sidewalks', city, file)
  },
  trees(city) {
    write(
      'trees',
      city,
      treeMeasures(readJson<TreeCity>(`public/data/trees/${city}.json`), homes(city), access(city).blocks),
    )
  },
  bikeParking(city) {
    const parking = readJson<BikeParking>(`public/data/bike-parking/${city}.json`)
    const model = cityModel(readJson<CityConfig>(`scripts/city-access/cities/${city}.json`))
    const minutes = Object.fromEntries(
      parking.centres.map(({ id, sites }) => [
        id,
        model.calmRideTo(sites.filter(({ stage }) => stage === 1).map(({ point }) => point)),
      ]),
    )
    write('bike-parking', city, bikeParkingMeasures(parking, minutes, access(city).blocks))
  },
}
