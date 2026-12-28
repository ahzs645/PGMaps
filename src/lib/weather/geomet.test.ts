import { describe, expect, it } from 'vitest'
import { legendUrl, tileBbox3857, tileTemplate } from './geomet'

describe('tiles', () => {
  it('builds a GetMap template with a style or an SLD and a time', () => {
    const url = tileTemplate('RADAR_1KM_RRAI', { style: 'Radar-Rain_14colors', time: '2026-12-14T18:00:00Z' })
    expect(url).toContain('LAYERS=RADAR_1KM_RRAI&STYLES=Radar-Rain_14colors&CRS=EPSG:3857&BBOX={bbox-epsg-3857}')
    expect(url).toContain('WIDTH=512&HEIGHT=512')
    expect(url).toMatch(/TIME=2026-12-14T18%3A00%3A00Z$/)
    expect(tileTemplate('X', { sld: '<a b="c"/>' })).toContain('SLD_BODY=%3Ca%20b%3D%22c%22%2F%3E')
    expect(legendUrl('L', '')).not.toContain('STYLE=')
  })

  it('gives a tile’s Web Mercator bounds as MapLibre would', () => {
    expect(tileBbox3857(0, 0, 0)).toBe('-20037508.342789244,-20037508.342789244,20037508.342789244,20037508.342789244')
    expect(tileBbox3857(5, 5, 10)).toBe('-13775786.985667605,6261721.357121639,-12523442.714243278,7514065.628545966')
  })
})
