import type { StyleSpecification } from 'maplibre-gl'
import { SATELLITE_TILES } from '@/components/ui/map-satellite-imagery'
import { TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'

const satellite: StyleSpecification = {
  version: 8,
  terrain: { source: 'relief', exaggeration: 1.25 },
  sources: {
    relief: {
      type: 'raster-dem',
      tiles: [TERRARIUM_TILE_URL],
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 12,
      attribution: TERRAIN_ATTRIBUTION,
    },
    imagery: {
      type: 'raster',
      tiles: SATELLITE_TILES,
      tileSize: 256,
      maxzoom: 18,
      attribution:
        'Tiles © Esri — Esri, Vantor, Earthstar Geographics, and the GIS User Community | <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> | Province of BC, Environment Canada, Canada Energy Regulator, NRCan',
    },
  },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': '#0b0e10' } },
    {
      id: 'imagery',
      source: 'imagery',
      type: 'raster',
      paint: { 'raster-saturation': -0.28, 'raster-contrast': 0.12, 'raster-brightness-max': 0.86 },
    },
  ],
}
export const satelliteRelief = { light: satellite, dark: satellite }
const flat: StyleSpecification = { ...satellite, terrain: undefined }
export const satelliteFlat = { light: flat, dark: flat }

const grey: StyleSpecification = {
  version: 8,
  sources: {
    imagery: {
      type: 'raster',
      tiles: SATELLITE_TILES,
      tileSize: 256,
      maxzoom: 18,
      attribution:
        'Tiles © Esri — Esri, Vantor, Earthstar Geographics, and the GIS User Community | <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
    },
  },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': '#0a0a0a' } },
    {
      id: 'imagery',
      source: 'imagery',
      type: 'raster',
      paint: { 'raster-saturation': -1, 'raster-contrast': 0.15, 'raster-brightness-max': 0.42 },
    },
  ],
}
export const satelliteGrey = { light: grey, dark: grey }
