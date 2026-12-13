/* global Buffer, URL, localStorage */
import { encode } from 'fast-png'

// Terrarium elevations in metres. Use world coordinates so adjacent tiles join
// even when the eye map and the scene builder request different zoom levels.
function terrainTile(path, hill) {
  const [z, x, y] = path
    .split('/')
    .slice(-3)
    .map((value) => Number.parseInt(value, 10))
  const side = 256 * 2 ** z
  const data = new Uint8Array(256 * 256 * 3)
  for (let j = 0; j < 256; j++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * 256 + j + 0.5)) / side))) * 180) / Math.PI
    for (let i = 0; i < 256; i++) {
      const lng = ((x * 256 + i + 0.5) / side) * 360 - 180
      // Keep both the Purden road and the opening on the valley floor.
      // Put the ridge beyond the opening so the eye looks across the stand.
      const elevation = hill
        ? 800 + 300 * Math.exp(-(((lng + 122.635) / 0.021) ** 2))
        : 800 + Math.min(300, Math.max(0, Math.abs(lat - 53.906) - 0.029) * 14000)
      const sample = Math.round((32768 + elevation) * 256)
      const offset = (j * 256 + i) * 3
      data[offset] = sample >> 16
      data[offset + 1] = sample >> 8
      data[offset + 2] = sample
    }
  }
  return Buffer.from(encode({ width: 256, height: 256, channels: 3, data }))
}

function inventory(hill) {
  const [w, s, e, n] = hill ? [-122.689, 53.905, -122.65, 53.916] : [-121.926, 53.903, -121.876, 53.919]
  const plot = (a, b, c, d, properties) => ({
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [a, b],
          [c, b],
          [c, d],
          [a, d],
          [a, b],
        ],
      ],
    },
    properties,
  })
  const meadow = { BCLCS_LEVEL_1: 'V', BCLCS_LEVEL_2: 'N', BCLCS_LEVEL_3: 'U', BCLCS_LEVEL_4: 'HE' }
  return [
    plot(w, s, e, n, {
      BCLCS_LEVEL_1: 'V',
      BCLCS_LEVEL_2: 'T',
      SPECIES_CD_1: 'PLI',
      SPECIES_PCT_1: 65,
      PROJ_HEIGHT_1: 21,
      SPECIES_CD_2: 'SX',
      SPECIES_PCT_2: 35,
      PROJ_HEIGHT_2: 26,
      CROWN_CLOSURE: 22,
      VRI_LIVE_STEMS_PER_HA: 65,
      PROJ_AGE_1: 90,
    }),
    plot(-124, 52, w, 55, meadow),
    plot(e, 52, -120, 55, meadow),
    plot(w, 52, e, s, meadow),
    plot(w, n, e, 55, meadow),
  ].map((feature, i) => ({ ...feature, properties: { ...feature.properties, FEATURE_ID: i + 1 } }))
}

export async function roadFixture(page, hill) {
  await page.addInitScript(() => {
    const quality = { resolutionScale: 0.5, maxInFlight: 1 }
    localStorage.setItem(
      'pgmaps.forestryVisuals.engineOptions',
      JSON.stringify({ render: { worldgen: quality, nanite: quality, smartimposter: quality } }),
    )
  })
  const tiles = new Map()
  await page.route(/^https:\/\//, (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'basemaps.cartocdn.com')
      return route.fulfill({
        json: {
          version: 8,
          sources: {},
          layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#96a66f' } }],
        },
      })
    if (url.pathname.includes('/terrarium/')) {
      if (!tiles.has(url.pathname)) tiles.set(url.pathname, terrainTile(url.pathname, hill))
      return route.fulfill({ contentType: 'image/png', body: tiles.get(url.pathname) })
    }
    const features = url.pathname.endsWith('VEG_COMP_LYR_R1_POLY/ows') ? inventory(hill) : []
    return route.fulfill({ json: { type: 'FeatureCollection', features, numberMatched: features.length } })
  })
}
