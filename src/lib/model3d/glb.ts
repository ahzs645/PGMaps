// Keep the generator used in existing exports. See NOTICE-GEOLIBRE.md for attribution.
import { writeGlb as encode } from '@pgmaps/geo-toolkit/model3d/glb'
import type { Model3d } from './model'

export const writeGlb = (model: Model3d): Uint8Array => encode(model, 'PGMaps')
