import type { StyleSpecification } from 'maplibre-gl'
import { assetBase, type CityConfig } from './cities'

/** A local hillshade with no tile-service dependency. Streets are separate layers. */
export function mapStyle(dark: boolean, city: CityConfig): StyleSpecification {
  const DATA = city.data
  const [[south, west], [north, east]] = DATA.hillshade.bounds
  return {
    version: 8,
    sources: {
      'flatten-hillshade': {
        type: 'image',
        url: assetBase(city.id) + DATA.hillshade.url.split('/').pop(),
        coordinates: [
          [west, north],
          [east, north],
          [east, south],
          [west, south],
        ],
      },
    },
    layers: [
      { id: 'flatten-background', type: 'background', paint: { 'background-color': dark ? '#141b24' : '#f5f6f7' } },
      {
        id: 'flatten-hillshade',
        type: 'raster',
        source: 'flatten-hillshade',
        paint: { 'raster-opacity': dark ? 0.23 : 0.8, 'raster-resampling': 'linear' },
      },
    ],
  }
}
