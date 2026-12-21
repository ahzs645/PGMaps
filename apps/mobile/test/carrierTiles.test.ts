import { expect, it } from 'vitest'
import {
  availableCarriers,
  carrierGroups,
  carrierControls,
  carrierProviders,
  carrierStyles,
  carrierTileUrl,
} from '@/maps/networks/carrierTiles'
import { networkSourceLevels } from '@/maps/pgdata/networkSourceLevels'
const url = 'https://example.test/coverage/'
it('restricts provider controls and saved levels to the current catalogue on both platforms', () => {
  const visible = { telus: ['telus-lte'], bell: [], rogers: [] }
  const telus = carrierControls(carrierStyles(url, ['telus']), visible)
  expect(telus).toMatchObject({ raster: false, levels: [0, 1, 2, 3, 4, 5, 6], action: 'Hide carrier coverage' })
  expect(telus.groups).toMatchObject([{ id: 'telus', count: 1, action: 'Hide TELUS' }])
  const bell = carrierControls(carrierStyles(url, ['bell']), visible)
  expect(bell).toMatchObject({ raster: true, levels: [4, 5, 6, 7, 8, 9, 10], action: 'Show default coverage' })
  expect(bell.groups).toMatchObject([{ id: 'bell', count: 0, action: 'Show Bell' }])
  expect(carrierControls([], visible).groups).toEqual([])
})
it('offers only available carriers and uses the same zooms, defaults and tile paths as the web layers', () => {
  expect(availableCarriers(['rogers', 'other', 'rogers'])).toEqual(['rogers'])
  expect(() => availableCarriers('<html>')).toThrow()
  expect(carrierStyles(url, [])).toEqual([])
  const all = carrierStyles(url, carrierProviders)
  expect(new Set(all.map((s) => s.id)).size).toBe(22)
  for (const provider of carrierProviders) {
    const group = carrierGroups[provider]
    const styles = carrierStyles(url, [provider])
    expect(styles.filter((s) => s.standard)).toHaveLength(group.defaults.size)
    for (const [i, layer] of group.layers.entries()) {
      const row = styles[i]
      const levels = networkSourceLevels(provider, layer.id)!
      expect(row.source).toMatchObject({ minzoom: levels.min, maxzoom: levels.max })
      const path = carrierTileUrl(url, provider, layer.id, { z: 5, x: 5, y: 10 })
      expect(path).toBe(
        url + provider + '/output/tiles/' + layer.id + '/5/5/10.' + (provider === 'telus' ? 'mvt' : 'png'),
      )
      expect(row.source.tiles[0].replace('{z}/{x}/{y}', '5/5/10')).toBe(path)
      expect(row.standard).toBe(group.defaults.has(layer.id))
    }
  }
})
