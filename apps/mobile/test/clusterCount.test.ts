import { createExpression } from '@maplibre/maplibre-gl-style-spec'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clusterCount } from '../src/maps/clusterCount'

const parsed = createExpression(clusterCount, 'layers[0].layout.text-field')
const label = (point_count: number) => {
  if (parsed.result !== 'success') throw Error(parsed.value.map(String).join())
  return parsed.value.evaluate({ zoom: 9 }, { type: 'Point', properties: { point_count } } as never)
}

describe('cluster counts', () => {
  it('stay short at every size', () => {
    expect([2, 999, 1000, 1234, 9949, 9960, 10_443, 28_665, 120_400].map(label)).toEqual([
      '2',
      '999',
      '1k',
      '1.2k',
      '9.9k',
      '10k',
      '10k',
      '29k',
      '120k',
    ])
  })

  it("never use the native map's own abbreviation", () => {
    const root = join(__dirname, '../src')
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f))
    const using = files.filter((f) => readFileSync(join(root, f), 'utf8').includes("'point_count_abbreviated'"))
    expect(using).toEqual([])
  })
})
