import { describe, expect, it } from 'vitest'
import { galleryLayer } from './catalogue'
import { parseGalleryLayer } from './parse'
import { parseGalleryChoices } from './selection'
import { defaultStyle, knownStyle, tileStyle, tileStyleLabel, tilesUrl, tileValues } from './tileChoices'
import type { TilesAccess } from './types'

const layer = galleryLayer('cciss-published')!
const access = layer.access as TilesAccess

describe('tile choices', () => {
  it('starts on each choice’s first option, and fills the url with the picks', () => {
    const style = defaultStyle(access)
    expect(style).toBe('species=Pl&site=C4&period=1961_1990_ref')
    expect(tilesUrl(access, style)).toBe(
      'https://tileserver.thebeczone.ca/data/NewFeas_1961_1990_ref_C4_Pl/{z}/{x}/{y}.webp',
    )
  })

  it('keeps the layer’s order whatever order the picks come in, and labels them as a person reads them', () => {
    const style = tileStyle(access, { period: '2041_2060', species: 'Sx' })
    expect(style).toBe('species=Sx&site=C4&period=2041_2060')
    expect(tileStyleLabel(access, style)).toBe('Hybrid spruce (Sx) · C4 · Medium / mesic · Future (2041–2060)')
  })

  it('reads a pick the layer no longer has as the choice’s first, and does not know that style', () => {
    expect(tileValues(access, 'species=Zz&site=D6')).toEqual({ species: 'Pl', site: 'D6', period: '1961_1990_ref' })
    expect(knownStyle(access, 'species=Zz&site=D6&period=1961_1990_ref')).toBe(false)
    expect(knownStyle(access, 'species=Fd&site=D6&period=2081_2100')).toBe(true)
  })

  it('keeps a stored pick across a reload, and falls back on one that is gone', () => {
    const find = (id: string) => galleryLayer(id)
    const [kept, gone] = [
      { id: 'cciss-published', style: 'species=Fd&site=B2&period=2021_2040' },
      { id: 'cciss-published', style: 'species=Zz' },
    ].map((stored) => parseGalleryChoices([stored], find)[0].style)
    expect(kept).toBe('species=Fd&site=B2&period=2021_2040')
    expect(gone).toBe(defaultStyle(access))
  })
})

describe('parsing a tile layer', () => {
  const file = (patch: Record<string, unknown>) => ({
    ...JSON.parse(JSON.stringify(layer)),
    access: { ...JSON.parse(JSON.stringify(access)), ...patch },
  })

  it('reads the shipped file back as it is', () => {
    expect(parseGalleryLayer(file({})).problems).toEqual([])
  })

  it('refuses a host nobody checked, and a url whose placeholders do not match the choices', () => {
    expect(
      parseGalleryLayer(file({ url: 'https://example.org/{period}/{site}/{species}/{z}/{x}/{y}.png' })).problems[0],
    ).toMatch(/not one of the checked tile hosts/)
    expect(
      parseGalleryLayer(
        file({ url: 'https://tileserver.thebeczone.ca/data/NewFeas_{period}_{species}/{z}/{x}/{y}.webp' }),
      ).problems[0],
    ).toMatch(/one placeholder a choice/)
  })
})
