import type { Cloud } from '../cloud'
import { publicPlot } from '../overview/location/site'

export type Picture = 'imagery' | 'terrain'

export const linkedPicture = (hash: string): Picture =>
  new URLSearchParams(hash.replace(/^#/, '').slice(0, 2000)).get('ground') === 'terrain' ? 'terrain' : 'imagery'

export const pictureCode = (picture: Picture) => (picture === 'terrain' ? '&ground=terrain' : '')

/** The part of a link that belongs to this layer. Imagery is the default and is left out. */
export const basemapSettings = (cloud: Cloud, hash: string) =>
  publicPlot(cloud) ? pictureCode(linkedPicture(hash)) : ''
