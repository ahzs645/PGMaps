/** Where else to look at a place: a map with reviews, pictures and an article. Links only; nothing is sent until one is opened. */
import type { LngLat } from './model'

export interface LinkedPlace {
  name: string
  at: LngLat
  area?: string
  /** What it is. A shop or a restaurant seldom has an article. */
  category?: string
  url?: string
  article?: string
}

const NO_ARTICLE = /^(food|shop|shopping|bath|stay)$/i

export function placeLinks({ name, at: [lng, lat], area, category = '', url, article }: LinkedPlace) {
  // What follows a dot is our own note on it, such as who told us.
  const [own] = name.split(' · ')
  const words = area && !own.toLowerCase().includes(area.toLowerCase()) ? `${own} ${area}` : own
  const q = encodeURIComponent
  const wiki =
    article ?? (NO_ARTICLE.test(category) ? '' : `https://en.wikipedia.org/wiki/Special:Search?search=${q(own)}`)
  return [
    { title: 'Website', url: url ?? '' },
    {
      title: 'Google Maps',
      url: `https://www.google.com/maps/search/${q(own)}/@${lat.toFixed(5)},${lng.toFixed(5)},17z`,
    },
    { title: 'Photos', url: `https://www.google.com/search?udm=2&q=${q(words)}` },
    { title: 'Wikipedia', url: wiki },
  ].filter((link) => link.url)
}
