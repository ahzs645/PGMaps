// Power snapshots on the road plan at Prince George. See docs/map-layer-loading.md.
//   --url 'http://127.0.0.1:5173/dev/forestry/road-design?interface=ribbon&example=training'
//   --map '[data-testid="road-plan-view"] .maplibregl-map' --center -122.727,53.91 --zoom 12
//   --layer road-gallery-power-lines --host /data/bc-power/ --no-isolate
import { addGalleryLayer } from './road-gallery-shared.mjs'

export const setup = ({ page }) => addGalleryLayer(page, 'major power lines', 'Major power lines · OSM')
