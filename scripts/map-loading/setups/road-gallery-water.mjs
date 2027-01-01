// The road plan's water rights licences, read through the retry protocol (`pgmaps-wms-retry://`, because DataBC
// serves the layer from only some of its servers), then a change of style (a hand-off).
//   --url 'http://127.0.0.1:42320/dev/forestry/road-design?interface=ribbon&example=training'
//   --map '[data-testid="road-plan-view"] .maplibregl-map' --center -122.75,53.92 --zoom 13
//   --layer road-gallery-water-licences --layer road-gallery-water-licences-handoff --host openmaps.gov.bc.ca
import { addGalleryLayer, chooseGalleryStyle } from './road-gallery-shared.mjs'

export const setup = ({ page }) => addGalleryLayer(page, 'water licence', 'Water licences (points of diversion)')

export const actions = [
  { name: 'waterworks', run: ({ page }) => chooseGalleryStyle(page, 'water-licences', 1), holdMs: 4500 },
  { name: 'status', run: ({ page }) => chooseGalleryStyle(page, 'water-licences', 0), holdMs: 4500 },
]
