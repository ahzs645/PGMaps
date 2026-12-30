import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FORECAST_LAYERS } from '@/lib/weather/forecastLayers'
import { NEXRAD_SITES } from '@/lib/weather/nexrad'
import { ALL_NEXRAD_SITES } from '@/lib/weather/nexradSites'
import { IMAGERY_LAYERS } from './imagery/catalogue'

const root = import.meta.dirname
const repository = join(root, '../../..')
const files = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map((name) => join(folder, name))
    .filter((path) => statSync(path).isFile())

describe('sources shared with the weather page (docs/agent-rules/weather-studio.md)', () => {
  it('names no service that src/lib/weather already describes', () => {
    const owned = [
      'geo.weather.gc.ca/geomet', // geomet.ts
      'opengeo.ncep.noaa.gov', // nexrad.ts
      'unidata-nexrad-level3', // nexrad.ts
      'collections/swob', // observations.ts
      'collections/citypageweather', // cityForecasts.ts
      'collections/weather-alerts', // alerts.ts
      'WXO-DD/radar', // ecccSites.ts
    ]
    const copies = files(root)
      .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
      .flatMap((path) => {
        const text = readFileSync(path, 'utf8')
        return owned.filter((host) => text.includes(host)).map((host) => path.slice(root.length + 1) + ': ' + host)
      })
    expect(copies).toEqual([])
  })

  it('keeps a layer for every field and Canadian model it offers', () => {
    const layers = new Map(IMAGERY_LAYERS.map((layer) => [layer.id as string, layer.source]))
    const pairs = [
      ['temperature', 'temperature'],
      ['wind', 'windSpeed'],
      ['arrows', 'windArrows'],
      ['gusts', 'gusts'],
      ['cloud', 'cloud'],
      ['precip24', 'precip24h'],
      ['precip', 'precipTotal'],
      ['snow24', 'snowfall24h'],
      ['snowDepth', 'snowDepth'],
      ['snowLevel', 'snowLevel'],
    ] as const
    for (const model of ['HRDPS', 'RDPS', 'GDPS'] as const)
      for (const [field, key] of pairs)
        expect(layers.get(model.toLowerCase() + '-' + field)).toMatchObject({
          layer: FORECAST_LAYERS[key].sources[model]?.layer,
        })
  })

  it('reads one radar directory', () => {
    expect(ALL_NEXRAD_SITES).toHaveLength(157)
    expect(NEXRAD_SITES).toHaveLength(11)
    for (const site of NEXRAD_SITES)
      expect(ALL_NEXRAD_SITES.find(({ id }) => id === site.id)).toMatchObject({ latitude: site.latitude })
    expect(NEXRAD_SITES.find(({ id }) => id === 'KATX')?.name).toBe('Seattle, Washington')
  })
})

it('keeps the bundled replays within 20 MB; a larger one goes to a data host', () => {
  const total = [...files(root), ...files(join(repository, 'public/weather-studio'))]
    .filter((path) => /\.(bin|gz|png)$/.test(path))
    .reduce((sum, path) => sum + statSync(path).size, 0)
  expect(total / 1e6).toBeLessThan(20)
})
