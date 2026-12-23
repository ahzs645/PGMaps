/**
 * Reads everything PGMaps can look up for one block without asking: where it is, the orders and
 * stewardship plans mapped on it, neighbouring cutblocks and how tall they have grown, blocks others
 * have published, treated stands, the forest inventory, the watersheds it is in, the provincial
 * viewpoints that might see it, and the roads, bridges and mills round it. The readers are the ones
 * the tools use, so the plan and a tool opened from it work from the same records.
 *
 * Each part fails on its own and says so. Nothing is guessed for a part that failed. Only the
 * block's outline, or a box or point round it, is sent. Names never are.
 *
 * DOM- and network-free: `fetch`, the basin history and the terrain are passed in.
 */
import { area, groundOverlay, intersection, SQ_M_PER_HA, toAlbers, toLngLat, type Shape } from '@/lib/geo/albersOverlay'
import { FUEL_TYPING_VRI_FIELDS } from '@/lib/forestry/fuelTyping/vri'
import { fuelTypeText, summarizeFuelTypes, typeStands } from '@/lib/forestry/fuelTyping/summary'
import { bestAvailable } from '@/lib/forestry/timberVolume/methods'
import { clipVriToArea, readVriForArea, VRI_AREA_FIELDS, vriEstimate } from '@/lib/forestry/timberVolume/vriArea'
import { VRI_BASELINE_RULES } from '@/lib/forestry/vriVolume'
import { wfsRead, type Fetch } from '@/lib/forestry/wfsReads'
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'
import { readGroundInstruments } from '@/lib/legal/ground/groundRead'
import { readBaseline } from '../../block-planning/baselineImport'
import {
  DEFAULT_SIGHTLINE_OPTIONS,
  haversineMeters,
  polygonGridSamples,
  polygonInteriorPoint,
  spacingForSampleBudget,
  testSightline,
} from '../../dev-forestry/visibility'
import { volumePlanSummary } from '../../dev-forestry-volume/exportFiles'
import { footprint, type Basin } from '../../eca/model'
import { basinsToMeasure, findWatersheds } from '../../eca/nearby'
import type { AccessFacts } from './access'
import { readDeferrals } from './deferrals'
import { measureRelief, type Heights } from './relief'
import { STAND_FIELDS, standsOf } from './stands'
import { gapMetres } from './gaps'
import { LEAST_OVERLAP_HA } from './published'
import { readPublished, readTreated, readTrees } from './readBeside'
import { readHazard } from './readHazard'
import { readWater } from './readWater'
import {
  FACTS_VERSION,
  MAX_VIEWPOINTS,
  NEIGHBOUR_METRES,
  VIEW_METRES,
  type BasinFacts,
  neverRead,
  type BlockFacts,
  type Neighbour,
  type Part,
  type Place,
  type Viewpoint,
} from './facts'

export interface BlockToRead {
  blockId: string
  scheduleId: string
  shapeId: string
  footprint: string
  geometry: Shape
  /** An earlier record for the same footprint. Only what it lacks is read. */
  held?: BlockFacts
}
export interface Readers {
  fetch: Fetch
  /** A basin's harvest and fire history, clipped to it. */
  history: (basin: Pick<Basin, 'geometry' | 'name' | 'ref'>, signal?: AbortSignal) => Promise<Basin>
  /** The way in and the haul out, sharing its reads between the blocks of one run. */
  access: (block: Shape, signal?: AbortSignal) => Promise<AccessFacts>
  /** Bare ground covering every point given. */
  terrain: (points: { lng: number; lat: number }[], signal?: AbortSignal) => Promise<ElevationSource>
  /** Ground heights over the block and just past it. */
  heights: (block: Shape, signal?: AbortSignal) => Promise<Heights>
  readOn: string
  signal?: AbortSignal
  onStep?: (part: Part) => void
}

/** Said instead of an answer when most of a block's reads got no reply at all. Nothing is kept. */
export const NO_CONNECTION =
  'The map services could not be reached, so nothing was kept. It is read again once you are online.'

const words = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const plain = (value: unknown) => words(value)?.replace(/ Natural Resource (?:Region|District)$/, '')

async function readPlace(geometry: Shape, { fetch, signal }: Readers): Promise<Place> {
  const at = polygonInteriorPoint(geometry)
  if (!at) throw Error('The block has no measurable area.')
  // One point stands for the block, so a block on a line is placed where it is widest.
  const inside = async (layer: string, field: string, properties: string) => {
    const { features } = await wfsRead({
      fetch,
      signal,
      layer: 'pub:' + layer,
      filter: `INTERSECTS(${field},SRID=4326;POINT(${at.lng.toFixed(5)} ${at.lat.toFixed(5)}))`,
      propertyName: properties,
      sortBy: 'OBJECTID',
      cap: 5,
    })
    return features[0]?.properties ?? {}
  }
  const [region, district, tsa, bcts] = await Promise.all([
    inside('WHSE_ADMIN_BOUNDARIES.ADM_NR_REGIONS_SPG', 'SHAPE', 'REGION_NAME,OBJECTID'),
    inside('WHSE_ADMIN_BOUNDARIES.ADM_NR_DISTRICTS_SPG', 'SHAPE', 'DISTRICT_NAME,OBJECTID'),
    inside('WHSE_ADMIN_BOUNDARIES.FADM_TSA_SV', 'GEOMETRY', 'TSA_NUMBER_DESCRIPTION,OBJECTID'),
    inside(
      'WHSE_FOREST_TENURE.BCTS_OPERATING_AREAS_SP',
      'SHAPE',
      'OPERATING_AREA_NAME,TIMBER_SALES_OFFICE_NAME,OBJECTID',
    ),
  ])
  return {
    region: plain(region.REGION_NAME),
    district: plain(district.DISTRICT_NAME),
    tsa: plain(tsa.TSA_NUMBER_DESCRIPTION),
    operatingArea: plain(bcts.OPERATING_AREA_NAME),
    office: plain(bcts.TIMBER_SALES_OFFICE_NAME),
  }
}

async function readNeighbours(geometry: Shape, { fetch, signal, readOn }: Readers) {
  // Read well past the distance asked about, so an opening near the block keeps its whole size.
  const { disturbances } = await readBaseline({
    unit: geometry,
    marginMetres: 3000,
    sources: ['cutblocks'],
    earliestYear: Number(readOn.slice(0, 4)),
    fetch,
    signal,
    readOn,
  })
  const near = disturbances
    .map((d) => ({
      year: d.year,
      ha: area(toAlbers(d.geometry)) / SQ_M_PER_HA,
      metres: gapMetres(geometry, d.geometry),
      geometry: d.geometry,
    }))
    .filter((d) => d.metres <= NEIGHBOUR_METRES)
    .sort((a, b) => a.metres - b.metres || b.year - a.year)
  // Without the surveys an opening's age still answers, so a failed read costs only the heights.
  const trees = await readTrees(near, fetch, signal).catch(() => {
    signal?.throwIfAborted()
    return undefined
  })
  const own = toAlbers(geometry)
  return near.map(({ geometry: opening, ...n }, i): Neighbour => {
    const shared = n.metres === 0 ? intersection(own, toAlbers(opening)) : null
    const insideHa = area(shared) / SQ_M_PER_HA
    const inside = insideHa >= LEAST_OVERLAP_HA && shared ? toLngLat(shared) : undefined
    return {
      ...n,
      ...(n.metres === 0 ? { insideHa: inside ? insideHa : 0 } : {}),
      ...(inside ? { inside } : {}),
      ...(trees?.[i] ? { trees: trees[i] } : {}),
    }
  })
}

async function readInventory(geometry: Shape, { fetch, signal, readOn }: Readers) {
  const fields = [
    ...new Set<string>([...VRI_AREA_FIELDS, ...FUEL_TYPING_VRI_FIELDS, 'FOR_MGMT_LAND_BASE_IND', ...STAND_FIELDS]),
  ]
  const { features, truncated } = await readVriForArea(geometry, fetch, { signal, fields })
  const { pieces, areaHa } = clipVriToArea(geometry, features)
  const inForest = new Set(
    features.filter((f) => f.properties.FOR_MGMT_LAND_BASE_IND === 'Y').map((f) => String(f.properties.FEATURE_ID)),
  )
  const { estimate } = vriEstimate(pieces, areaHa, VRI_BASELINE_RULES, { truncated })
  const asOfYear = Number(readOn.slice(0, 4))
  const options = { season: 'growing' as const, asOfYear }
  return {
    stands: standsOf(pieces, features),
    land: {
      forestHa: pieces.reduce((sum, p) => sum + (inForest.has(p.featureId) ? p.areaHa : 0), 0),
      mappedHa: pieces.reduce((sum, p) => sum + p.areaHa, 0),
    },
    volumeM3: estimate.totalM3 ?? undefined,
    volumeText: volumePlanSummary(bestAvailable([estimate])) ?? undefined,
    fuelText:
      fuelTypeText(summarizeFuelTypes(geometry, typeStands(features, options)), options, truncated) || undefined,
  }
}

async function readBasins(geometry: Shape, { fetch, signal, history }: Readers, fail: (why: string) => void) {
  const { matches, missing } = await findWatersheds(geometry, fetch, signal)
  if (missing.length) fail(missing.join(', ') + ' could not be searched.')
  const basins: BasinFacts[] = []
  for (const match of basinsToMeasure(matches))
    try {
      const basin = await history({ geometry: match.geometry, name: match.name, ref: match.ref }, signal)
      const share = footprint(basin, geometry)!
      basins.push({
        name: basin.name,
        ...(basin.ref ? { ref: basin.ref } : {}),
        ha: basin.ha,
        blockHa: share.ha,
        history: basin.rows.map((r, i) => ({
          year: r.year,
          fire: r.kind === 'fire',
          ha: r.ha,
          under: share.shares[i] ?? 0,
        })),
      })
    } catch (e) {
      signal?.throwIfAborted()
      fail(`${match.name}: ${e instanceof Error ? e.message : 'history unavailable'}`)
    }
  return basins
}

const VIEWPOINT_KINDS: Record<string, string> = { MAJVP: 'major viewpoint', MINVP: 'minor viewpoint' }

async function readViewpoints(geometry: Shape, { fetch, signal, terrain }: Readers, fail: (why: string) => void) {
  const centre = polygonInteriorPoint(geometry)
  if (!centre) return []
  const dLat = VIEW_METRES / 111_000
  const dLng = dLat / Math.cos((centre.lat * Math.PI) / 180)
  const box = [centre.lng - dLng, centre.lat - dLat, centre.lng + dLng, centre.lat + dLat].map((n) => n.toFixed(5))
  const { features } = await wfsRead({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_VEGETATION.REC_VIEWPOINT_POINT_SVW',
    filter: `BBOX(GEOMETRY,${box.join(',')},'EPSG:4326') AND REC_VIEWPOINT_TYPE_CODE IN ('MAJVP','MINVP')`,
    propertyName: 'GEOMETRY,VIEWPOINT_ID,VIEWPOINT_NUMBER,REC_VIEWPOINT_TYPE_CODE',
    sortBy: 'VIEWPOINT_ID',
    cap: 500,
  })
  const points = features
    .flatMap((f): Viewpoint[] => {
      if (f.geometry?.type !== 'Point') return []
      const [lng, lat] = f.geometry.coordinates
      return [
        {
          name: `Viewpoint ${f.properties.VIEWPOINT_NUMBER ?? f.properties.VIEWPOINT_ID}`,
          kind: VIEWPOINT_KINDS[String(f.properties.REC_VIEWPOINT_TYPE_CODE)] ?? 'viewpoint',
          lng,
          lat,
          metres: haversineMeters(centre, { lng, lat }),
        },
      ]
    })
    .filter((v) => v.metres <= VIEW_METRES)
    .sort((a, b) => a.metres - b.metres)
    .slice(0, MAX_VIEWPOINTS)
  if (!points.length) return points
  try {
    const samples = polygonGridSamples(geometry, spacingForSampleBudget(geometry, 80, 25))
    const ground = await terrain([...points, ...samples], signal)
    const onGround = (p: { lng: number; lat: number }) => ({
      ...p,
      groundElevationMeters: ground.elevationAt(p.lng, p.lat),
    })
    const targets = samples.map(onGround)
    return points.map((point) => {
      const eye = onGround(point)
      const tested = targets
        .map((t) => testSightline(ground, eye, t, DEFAULT_SIGHTLINE_OPTIONS))
        .filter((r) => r.status === 'visible' || r.status === 'occluded')
      return tested.length < targets.length / 2
        ? point
        : { ...point, seen: (100 * tested.filter((r) => r.visible).length) / tested.length }
    })
  } catch {
    signal?.throwIfAborted()
    fail('Terrain was unavailable, so lines of sight were not tested.')
    return points
  }
}

/** This many requests in a row with no reply is a lost connection, not one service that is down. */
const LOST_IN_A_ROW = 4

/**
 * One block's records. Throws `NO_CONNECTION` when the connection was not there or was lost on the way:
 * a record full of holes would pass for a block that was read, and would not be asked for again.
 */
export async function readBlockFacts(block: BlockToRead, given: Readers): Promise<BlockFacts> {
  let [answered, lost, inARow, longest] = [0, 0, 0, 0]
  const facts = await readParts(block, {
    ...given,
    fetch: async (...ask) => {
      try {
        const reply = await given.fetch(...ask)
        answered++
        inARow = 0
        return reply
      } catch (e) {
        lost++
        longest = Math.max(longest, ++inARow)
        throw e
      }
    },
  })
  if (lost > answered || longest >= LOST_IN_A_ROW) throw Error(NO_CONNECTION)
  return facts
}

async function readParts(block: BlockToRead, readers: Readers): Promise<BlockFacts> {
  const { geometry } = block
  const { signal, readOn, onStep, fetch } = readers
  const facts: BlockFacts = {
    version: FACTS_VERSION,
    blockId: block.blockId,
    footprint: block.footprint,
    readOn,
    hectares: area(toAlbers(geometry)) / SQ_M_PER_HA,
    missing: [],
  }
  const fail = (part: Part) => (why: string) => void facts.missing.push({ part, why })
  async function part<T>(name: Part, read: () => Promise<T>, keep: (value: T) => void) {
    try {
      signal?.throwIfAborted()
      onStep?.(name)
      keep(await read())
    } catch (e) {
      signal?.throwIfAborted()
      // A browser words an unanswered request its own way, and always as a TypeError.
      fail(name)(e instanceof Error && !(e instanceof TypeError) ? e.message : 'It could not be reached.')
    }
  }
  const { held } = block
  const older = held ? neverRead(held) : []
  const readAccess = () =>
    part(
      'access',
      () => readers.access(geometry, signal),
      (v) => (facts.access = v),
    )
  const readBeside = () =>
    Promise.all([
      part(
        'neighbours',
        () => readNeighbours(geometry, readers),
        (v) => (facts.neighbours = v),
      ),
      part(
        'published',
        () => readPublished(geometry, fetch, signal),
        (v) => (facts.published = v),
      ),
      part(
        'treated',
        () => readTreated(geometry, fetch, signal),
        (v) => (facts.treated = v),
      ),
    ])
  const readStands = () =>
    part(
      'inventory',
      () => readInventory(geometry, readers),
      (v) => Object.assign(facts, v),
    )
  const readOnIt = async (wanted: (part: Part) => boolean) => {
    if (wanted('water'))
      await part(
        'water',
        () => readWater(geometry, fetch, signal),
        (v) => (facts.water = v),
      )
    if (wanted('deferrals'))
      await part(
        'deferrals',
        () => readDeferrals(geometry, fetch, signal),
        (v) => (facts.deferrals = v),
      )
    if (wanted('hazard'))
      await part(
        'hazard',
        () => readHazard(geometry, readers, fail('hazard')),
        (v) => (facts.hazard = v),
      )
    if (wanted('relief'))
      await part(
        'relief',
        async () => measureRelief(geometry, facts.water?.lines ?? [], await readers.heights(geometry, signal)),
        (v) => (facts.relief = v),
      )
  }
  if (held && older.length) {
    const wanted = (name: Part) => older.includes(name)
    Object.assign(facts, held, { missing: held.missing.filter((m) => !wanted(m.part)) })
    await Promise.all([
      wanted('access') && readAccess(),
      wanted('neighbours') && readBeside(),
      wanted('inventory') && readStands(),
      readOnIt(wanted),
    ])
    return facts
  }
  // Two lanes: each part makes its own few requests, and a browser allows six to one host.
  await Promise.all([
    (async () => {
      await part(
        'place',
        () => readPlace(geometry, readers),
        (v) => (facts.place = v),
      )
      await part(
        'ground',
        () =>
          readGroundInstruments({
            footprint: geometry,
            block: block.blockId,
            schedule: block.scheduleId,
            shape: block.shapeId,
            signature: block.footprint,
            fetch,
            signal,
            overlay: groundOverlay,
            readOn,
            withPrecedent: false,
          }),
        (v) => (facts.ground = v),
      )
      const visual = facts.ground?.instruments.filter((i) =>
        ['visual-quality-objective', 'scenic-area'].includes(i.instrument),
      )
      // Lines of sight only matter where the province manages the view.
      if (visual?.some((i) => i.features.length))
        await part(
          'views',
          () => readViewpoints(geometry, readers, fail('views')),
          (v) => (facts.viewpoints = v),
        )
    })(),
    (async () => {
      await readStands()
      await readOnIt(() => true)
      await readBeside()
      await part(
        'basins',
        () => readBasins(geometry, readers, fail('basins')),
        (v) => (facts.basins = v),
      )
      // Not after the ground, whose slowest layer can take ten seconds on its own.
      await readAccess()
    })(),
  ])
  return facts
}
