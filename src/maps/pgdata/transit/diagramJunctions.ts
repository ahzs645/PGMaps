import type { Point, RouteInput } from '../lib/transitiveBundling'

const college = ['46', '47', '88', '89']
const ferry = ['5', '55', '161']
const bear = ['12', '88', '161']

// Diagram control points for the Prince George system map. At these
// junctions different trips trace separate ramps or the far corners of
// the same turn. x and y are the half-extents of the approach in metres.
// Keep the areas clear of adjacent turns and limit them to known services
// so nearby routes keep their own paths. Street mode uses the original feed.
const junctions: { point: Point; x: number; y: number; routes: string[] }[] = [
  // N Nechako Road at John Hart Highway, just north of the bridge.
  { point: [-122.77885, 53.93089], x: 148, y: 205, routes: ['88', '89', '91', '96', '97'] },
  // N Nechako Road at Foothills Boulevard.
  { point: [-122.814, 53.95807], x: 45, y: 50, routes: ['91', '96'] },
  // Houghtaling Road. Centre the two halves of the divided highway on the bend.
  { point: [-122.7622, 53.94935], x: 95, y: 245, routes: ['88', '89', '97'] },
  // Croft Road and Cook Crescent.
  { point: [-122.77937, 53.98094], x: 35, y: 40, routes: ['89', '97'] },
  // John Hart Highway at Birchwood Drive.
  { point: [-122.7839, 53.98781], x: 68, y: 70, routes: ['88', '97'] },
  // Weisbrod Road at John Hart Highway.
  { point: [-122.799, 53.99618], x: 49, y: 44, routes: ['91', '97'] },
  // Kelly Road N turns back on itself at Killy Road.
  { point: [-122.801, 54.0106], x: 65, y: 56, routes: ['91'] },

  // Pilot Street at 5th Avenue, west of Tabor Boulevard.
  { point: [-122.81086, 53.92056], x: 41, y: 46, routes: ['1', '11'] },
  // Winnipeg Street at 17th Avenue.
  { point: [-122.76391, 53.90844], x: 55, y: 50, routes: ['12', '46', '47'] },
  // Dominion Street at Patricia Boulevard.
  { point: [-122.74836, 53.91174], x: 55, y: 60, routes: ['10', '15', '46', '47', '161'] },
  // Patricia Boulevard at Queensway.
  { point: [-122.74298, 53.91278], x: 60, y: 50, routes: ['46', '47'] },
  // Victoria Street at 15th Avenue.
  { point: [-122.75495, 53.91049], x: 60, y: 110, routes: ['5', '10', '15', '46', '47', '55', '161'] },

  // South of Nicholson, northbound trips double back from the College Rd
  // stop. Both directions use the same approach between 18th and 22nd.
  { point: [-122.7866, 53.90529], x: 60, y: 105, routes: college },
  { point: [-122.7866, 53.9073], x: 60, y: 185, routes: [...college, '161'] },
  { point: [-122.7866, 53.90362], x: 115, y: 40, routes: college },
  { point: [-122.78181, 53.90362], x: 43, y: 100, routes: [...college, '161'] },
  { point: [-122.78035, 53.90362], x: 49, y: 72, routes: college },
  // Ospika at Massey, then Ferry at Highway 97 and Recplace.
  { point: [-122.78996, 53.89946], x: 120, y: 150, routes: ['5', '55', '46', '47'] },
  { point: [-122.76741, 53.88882], x: 75, y: 80, routes: [...ferry, '12', '46', '47'] },
  { point: [-122.77088, 53.8888], x: 70, y: 70, routes: ferry },
  // East of Pine Centre, both 161 directions use the same mall access.
  { point: [-122.77176, 53.89788], x: 70, y: 80, routes: ['161'] },
  // Keep the westbound St Lawrence turn clear of 16 continuing on Domano.
  { point: [-122.76874, 53.85928], x: 100, y: 90, routes: ['19', '88'] },
  // Bear Road and the parallel highway are one corridor at diagram scale.
  // Retain the turn to Tony Road, the end of the 88 at Kimball and route
  // 12's Park Drive and Bunce Road branches.
  { point: [-122.81586, 53.85806], x: 105, y: 40, routes: bear },
  { point: [-122.80956, 53.85883], x: 80, y: 65, routes: bear },
  { point: [-122.80684, 53.85921], x: 75, y: 50, routes: bear },
  { point: [-122.80449, 53.85984], x: 60, y: 50, routes: bear },
  { point: [-122.80173, 53.86119], x: 115, y: 90, routes: bear },
  { point: [-122.79696, 53.86352], x: 110, y: 65, routes: bear },
  { point: [-122.79331, 53.86455], x: 165, y: 75, routes: bear },
  { point: [-122.82403, 53.84994], x: 180, y: 145, routes: ['12', '161'] },
]

// The short turnaround at 9th and Edmonton and the two approaches
// around UHNBC resolve separately when local streets become visible.
// Keep the four outside arms and the 11/12 terminus in the city view.
const cityOnly: typeof junctions = [
  { point: [-122.75985, 53.9153], x: 125, y: 155, routes: ['11', '12'] },
  { point: [-122.7639, 53.9155], x: 265, y: 210, routes: ['10'] },
  { point: [-122.76355, 53.9135], x: 95, y: 200, routes: ['10'] },
  { point: [-122.75985, 53.9135], x: 125, y: 215, routes: ['10', '12'] },
]
export function diagramJunctions(shapes: RouteInput[], compact = false): RouteInput[] {
  const controls = compact ? [...cityOnly, ...junctions] : junctions
  return shapes.map(({ id, coordinates }) => {
    const turns = controls.filter((j) => j.routes.includes(id))
    if (!turns.length) return { id, coordinates }
    const path: Point[] = []
    for (const p of coordinates) {
      const turn = turns.find(
        ({ point, x, y }) => Math.abs(point[0] - p[0]) * 65400 < x && Math.abs(point[1] - p[1]) * 111320 < y,
      )
      const next = turn?.point ?? p
      if (path.at(-1) !== next) path.push(next)
    }
    return { id, coordinates: path }
  })
}
