/**
 * Writes the labs' file of each city's figures, `public/data/city-access/<city>-areas.json`, from its
 * published one. The full build does this too; on its own it takes a second.
 *
 *   npm run city-access:areas
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cityAreaMeasures } from '../../src/lib/cityAccess/areaMeasures'
import type { CityAccess } from '../../src/lib/cityAccess/types'

const root = join(import.meta.dirname, '../..')
const data = join(root, 'public/data/city-access')
for (const file of readdirSync(join(import.meta.dirname, 'cities')).filter((name) => name.endsWith('.json'))) {
  const city = JSON.parse(readFileSync(join(data, file), 'utf8')) as CityAccess
  writeFileSync(join(data, file.replace('.json', '-areas.json')), `${JSON.stringify(cityAreaMeasures(city))}\n`)
  console.log(city.name)
}
