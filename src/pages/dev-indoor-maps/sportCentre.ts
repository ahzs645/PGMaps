import { sportRoom } from './presentation'
import terrain from './trail-terrain.json'
import { groundDistance } from '../dev-georeference/transforms'
import type { Stop, Walking, XY } from './walking'

// A separate, reversible approach outside the visitor graph. The City polygon
// includes the canopy. Its edge is not the threshold. See docs/indoor-maps.md.
export { sportRoom }
export const sportName = 'Northern Sport Centre'
export const sportLabels = [
  '14',
  'Building 14',
  sportRoom,
  sportName,
  'Charles Jago Northern Sport Centre',
  'NSC',
  'Northern Sports Center',
  'Northern Sports Centre',
  'Northern Sport Center',
]
export const approach: XY[] = [
  [-122.81308225200482, 53.889008055129985],
  [-122.81309995980945, 53.88895886365734],
  [-122.81309807489161, 53.888923119737726],
]
export const sportGap = approach.slice(1).reduce((sum, p, i) => sum + groundDistance(approach[i], p), 0)
export const sportStop: Stop = {
  id: sportRoom,
  node: 'n0009',
  name: sportName + ' · ' + sportRoom,
  coordinate: approach[2],
}
export function sportTrail(network: Walking) {
  const { node } = sportStop
  const coordinate = network.walks.nodes[node]?.coordinate
  if (
    !coordinate ||
    terrain.trails !== network.walks.sourceSha256 ||
    !(groundDistance(coordinate, approach[0]) < 0.1) ||
    !network.walks.edges.some((e) => e.sourceRoute === 'L02' && (e.from === node || e.to === node))
  ) {
    throw Error('Check the Sport Centre approach against the updated trails.')
  }
  return { ...sportStop, id: node, coordinate }
}

// Metres below the Lower level. Terrain clips the walls at grade.
export const SPORT_SKIRT = 2
