// The road plan's CCISS published suitability tiles (`tiles` kind), then a change of species and of period (each a
// hand-off between two pictures that both fill the view).
//   --url 'http://127.0.0.1:42320/dev/forestry/road-design?interface=ribbon&example=training'
//   --map '[data-testid="road-plan-view"] .maplibregl-map' --center -122.6,54.0 --zoom 9
//   --layer road-gallery-cciss-published --layer road-gallery-cciss-published-handoff --host tileserver.thebeczone.ca
import { addGalleryLayer, chooseGalleryStyle } from './road-gallery-shared.mjs'

const LABEL = 'Tree species climate suitability, any species (CCISS)'

export const setup = ({ page }) => addGalleryLayer(page, 'CCISS any species', LABEL)

export const actions = [
  // Hybrid spruce, the second species.
  { name: 'species', run: ({ page }) => chooseGalleryStyle(page, 'cciss-published', 1, 0), holdMs: 4500 },
  // 2041–2060, the fifth period.
  { name: 'period', run: ({ page }) => chooseGalleryStyle(page, 'cciss-published', 4, 2), holdMs: 4500 },
]
