import { describe, expect, it } from 'vitest'
import { proposalLink, readProposal, sharedPhoto } from './sharedPhotos'
import { draftOf } from './handPlacing'

const base = { id: 'sample', version: 'v1', pano: false, level: '1' }
const point = { lat: 53.89, lng: -122.81 }
const camera = { ...point, bearing: 85.5, pitch: -2, roll: 1, hfov: 66, altitudeMeters: 761, shiftX: 0.05, shiftY: 0 }
describe('Shared campus photos', () => {
  it('keeps unplaced and approximate photos distinct and passes the lens to the model', () => {
    expect(sharedPhoto(base, 0).spot).toBeUndefined()
    expect(sharedPhoto({ ...base, ...point }, 1).spot).toEqual(point)
    const row = { ...base, ...camera, title: 'private', phone: {}, name: 'private.jpg' }
    const shown = sharedPhoto(row, 2)
    expect(shown.camera).toEqual(camera)
    expect(shown.name).toBe('Photo 3')
    // It says how far the place can be relied on, and never that somebody checked it when nobody did.
    expect(shown.check).toBeUndefined()
    expect(sharedPhoto({ ...row, check: 'checked' }, 2).check).toBe('checked')
    expect(sharedPhoto({ ...row, check: 'surely' }, 2).check).toBeUndefined()
    expect(shown).not.toHaveProperty('title')
    expect(shown).not.toHaveProperty('phone')
  })
  it('shares a position and direction, keeping editor fields out of the link', () => {
    const photo = sharedPhoto({ ...base, ...camera }, 0)
    const draft = { ...draftOf(photo), title: 'secret', building: 'private', pitch: -8, bearing: 0 }
    const link = new URL(proposalLink('https://example.org', draft))
    expect(link.search).toBe('?view=photos&photo=sample')
    expect(link.href).not.toMatch(/private|secret|version/)
    expect(readProposal(photo, link.hash)).toMatchObject({ at: point, pitch: -8, bearing: 0, level: '1' })
    expect(photo.camera).toEqual(camera)
  })
  it('accepts the original links with an unknown floor and rejects invalid cameras', () => {
    const photo = sharedPhoto(base, 0)
    const legacy = '#lat=53.89&lng=-122.81&bearing=180&pitch=0&level='
    expect(readProposal(photo, legacy)).toMatchObject({ at: point, bearing: 180, pitch: 0, level: undefined })
    for (const bad of [
      legacy + 'x',
      legacy + '&pitch=22',
      legacy.replace('180', ''),
      legacy.replace('53.89', '0'),
      legacy.replace('pitch=0', 'pitch=95'),
    ])
      expect(readProposal(photo, bad)).toBeUndefined()
  })
})
