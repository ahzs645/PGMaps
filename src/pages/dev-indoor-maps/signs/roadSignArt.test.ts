import { ROAD_SIGNS } from 'signforge/bc'
import { describe, expect, it } from 'vitest'
import { roadSignArt } from '../../../../scripts/road-sign-art-plugin'

const plugin = roadSignArt() as unknown as {
  resolveId(source: string, importer: string): string | undefined
  load(id: string): string
}
const bc = new URL('../../../../vendor/signforge/src/bc/', import.meta.url).pathname

describe("the province's road signs, a picture at a time", () => {
  it('draws every sign of the catalogue', { timeout: 60_000 }, async () => {
    const without: string[] = []
    for (const sign of ROAD_SIGNS)
      try {
        await sign.load?.()
        if (!/<(path|image|rect|g|polygon|circle)/.test(sign.draw(sign.example))) without.push(sign.id)
      } catch {
        without.push(sign.id)
      }
    expect(ROAD_SIGNS.length).toBeGreaterThan(1800)
    expect(without).toEqual([])
  })
  it('asks for one sign of a section and not for all of it', () => {
    const section = plugin.resolveId('./artwork/additional-service.json', bc + 'loadArtwork.js')!
    const index = plugin.load(section)
    expect(index).toContain(`/additional-service/0').then(`)
    expect(index.length).toBeLessThan(20_000)
    expect(plugin.load(section + '/0').length).toBeLessThan(300_000)
  })
  it('leaves the pictures of the old manuals out, which no campus page shows', () => {
    expect(plugin.load(plugin.resolveId('./plates/2000.json', bc + 'history/plateIndex.js')!)).toBe('export default {}')
    expect(
      plugin.load(plugin.resolveId('../history/plates/2016.json', bc + 'drawings/warning.js')!).length,
    ).toBeLessThan(500_000)
  })
})
