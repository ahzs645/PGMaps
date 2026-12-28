import { describe, expect, it } from 'vitest'
import { finishSketch } from '@pgmaps/geo-toolkit/editing'
import type { Surface } from '@pgmaps/geo-toolkit/editing'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { projected } from './projection'
import { readMeasures, readWidthOffer, WIDTHS, widthOffer } from './orderWidth'

describe('the width a wildlife order asks for', () => {
  it('uses only numbers the orders themselves give', async () => {
    const { orders } = await readMeasures()
    for (const { id, ref, across, cover } of WIDTHS) {
      const measure = orders.find((o) => o.id === id)?.measures.find((m) => m.ref === ref)
      expect(measure?.quote, id).toContain(String(across ?? cover))
    }
  })
  it('offers it where the unit is under that measure, and nothing elsewhere', async () => {
    const data = await readMeasures()
    expect(widthOffer([{ number: 'u-7-013', unit: 'PGD-001' }], data)).toMatchObject({ metres: 250, order: 'U-7-013' })
    // No harvest at all, so no width.
    expect(widthOffer([{ number: 'u-7-013', unit: 'PGD-005' }], data)).toBeNull()
    expect(widthOffer([{ number: 'u-7-020', unit: '1' }], data)).toBeNull()
    expect(widthOffer([{ number: 'u-7-099', unit: '1' }], data)).toBeNull()
    // The moose order gives metres to cover, so twice that across.
    const moose = widthOffer([{ number: 'u-7-020', unit: '4' }], data)!
    expect(moose.metres).toBe(250)
    expect(moose.says).toMatch(/125 m from a reserve or security cover.*250 m across/)
  })
  it('sends the outline and nothing else', async () => {
    let sent = ''
    const fetch: Fetch = async (_url, init) => {
      sent = String(init?.body)
      return {
        ok: true,
        status: 200,
        json: async () => ({
          features: [{ geometry: null, properties: { UWR_NUMBER: 'u-7-013', UWR_UNIT_NUMBER: 'PGD-012' } }],
        }),
      }
    }
    const block = projected(
      finishSketch(
        [
          [-122.36, 53.97],
          [-122.35, 53.97],
          [-122.35, 53.98],
        ],
        'Polygon',
      ),
    ) as Surface
    expect((await readWidthOffer(block, fetch))?.metres).toBe(250)
    expect(new URLSearchParams(sent).get('CQL_FILTER')).toMatch(/^INTERSECTS\(GEOMETRY,SRID=4326;POLYGON/)
    expect(new URLSearchParams(sent).get('propertyName')).toBe('UWR_NUMBER,UWR_UNIT_NUMBER,OBJECTID')
  })
})
