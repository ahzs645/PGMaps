import type { Cloud } from '../cloud'
import { publicPlot } from '../overview/location/site'

/** What lies on the ground: the photo taken closest to the survey, or the application's own map. */
export type Picture = 'imagery' | 'map'

export const linkedPicture = (hash: string): Picture =>
  new URLSearchParams(hash.replace(/^#/, '').slice(0, 2000)).get('ground') === 'map' ? 'map' : 'imagery'

export const pictureCode = (picture: Picture) => (picture === 'map' ? '&ground=map' : '')

/** The part of a link that belongs to this layer. Imagery is the default and is left out. */
export const basemapSettings = (cloud: Cloud, hash: string) =>
  publicPlot(cloud) ? pictureCode(linkedPicture(hash)) : ''
