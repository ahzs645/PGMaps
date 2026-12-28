import { expect, it } from 'vitest'
import { CLOSED_MILLS, readLogMills } from './mills'

it('leaves out a mill whose owner has announced it closed, whatever the province’s list says', async () => {
  const mill = (MILL_ID: string, LOCALITY: string) => ({
    type: 'Feature',
    geometry: null,
    properties: {
      MILL_ID,
      LOCALITY,
      COMPANY_NAME: 'A company',
      LATITUDE: 54,
      LONGITUDE: -122.7,
      STATUS: 'Op',
      PRODUCT_CODE: 'LBR',
      EST_AN_CAP_MLN_BOARD_FT: 200,
    },
  })
  const fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      type: 'FeatureCollection',
      features: [mill('160', 'Bear Lake'), mill('9001', 'Prince George')],
    }),
  })
  expect(Object.keys(CLOSED_MILLS)).toContain('160')
  const mills = await readLogMills(fetch as unknown as Parameters<typeof readLogMills>[0])
  expect(mills.map((m) => m.town)).toEqual(['Prince George'])
})
