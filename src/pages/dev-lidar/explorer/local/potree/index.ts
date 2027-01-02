import { isMetricCrs } from '@/lib/geo/projectedCrs'
import { sha256Hex } from '@/lib/sha256'
import { NO_TREES, gridCoordinate, type Cloud, type Segmentation } from '../../cloud'
import type { Opened } from '../detail/serve'
import type { Bounds } from '../../sceneData'
import type { ModelFields } from '../modelFields'
import { decompressNode } from './brotli'
import { columns } from './columns'
import { checkNode, deeperNodes } from './deeper'
import { fieldPlan, type KeyedField } from './fields'
import { focusBox } from './focus'
import { readRoot, type Root, type PotreeFiles, type PotreeFocus, type PotreeOptions } from './header'
import { pointLevels, type LevelPlan } from './levels'

export { describePotree, potreeFiles, type PotreeFiles, type PotreeFocus, type PotreeOptions } from './header'

function coordinateSystem(root: Root, options: PotreeOptions) {
  if (typeof options?.normalized !== 'boolean')
    throw Error('Confirm whether source Z is elevation or normalized height.')
  const tagged = root.description.epsg
  if (tagged && options.epsg !== undefined && tagged !== options.epsg)
    throw Error('The chosen EPSG code conflicts with the Potree metadata.')
  const crs = tagged ?? options.epsg
  if (options.localMetres === true) {
    if (crs !== undefined && crs !== 0) throw Error('Choose either a coordinate system or local metres.')
    return 0
  }
  if (!crs || !isMetricCrs(crs)) throw Error('Choose a known metre-based coordinate system or confirm local metres.')
  return crs
}

type Channel = Uint8Array | Uint16Array | Int32Array | Float32Array | Float64Array

/** A crop can contain only dark returns. Use the overview conversion to avoid
 * changing the colour of a shared point when its neighbours change. */
function colourDivisor(mask: number, focus?: PotreeFocus) {
  const wide = mask > 255
  if (wide && (focus?.rgbBits === 8 || focus?.rgbDivisor === 1))
    throw Error('Detailed RGB values exceed the 8-bit range of this Potree overview.')
  if (focus?.rgbDivisor) return focus.rgbDivisor
  if (!wide && focus?.rgbBits !== 16) return 1
  return mask & 255 ? 257 : 256
}

function buildCloud(
  root: Root,
  plan: LevelPlan,
  data: Uint8Array,
  crs: number,
  normalized: boolean,
  groundId: 0 | -1,
  source: string,
  overview?: Cloud,
): Cloud {
  const { points, name } = root.description
  const count = plan.selected.points
  const { focus } = plan
  const { xyz, rgb, reader, values } = columns(root, data, count)
  const original = reader('originalpointindex', 0, 0xffffffff)
  const flags = reader('classificationflags', 0, 255)
  const rows = new Uint32Array(count)
  let n = 0,
    withheld = 0
  for (const node of plan.nodes) {
    for (let row = node.end - node.count; row < node.end; row++) {
      if (focus) {
        const x = xyz(row, 0, node),
          y = xyz(row, 1, node)
        if (x < focus.west || x >= focus.east || y < focus.south || y >= focus.north) continue
      }
      if (flags && flags(row) & 4) {
        withheld++
        continue
      }
      rows[n++] = row
    }
  }
  if (focus && (!n || rows[n - 1] < focus.overviewRows))
    throw Error('No additional visible Potree returns in this square. Try another return.')
  if (!n && !overview) throw Error('All points at the selected Potree levels are withheld.')

  function channel<T extends Channel>(key: string, ArrayType: new (size: number) => T, max: number, min = 0) {
    if (!root.fields.has(key)) return
    const result = new ArrayType(n)
    const read = reader(key, min, max, !(result instanceof Float32Array || result instanceof Float64Array))!
    for (let i = 0; i < n; i++) result[i] = read(rows[i])
    return result
  }

  const ids = new Uint32Array(n)
  const seen = new Set<number>()
  const xy = new Float64Array(n * 2)
  const z = new Float64Array(n)
  const colours = rgb && new Uint16Array(n * 3)
  let rgbMask = root.rgbMask
  let west = root.min[0],
    south = root.min[1],
    east = root.max[0],
    north = root.max[1]
  let minZ = Infinity,
    maxZ = -Infinity
  let nodeIndex = 0,
    foundPick = false
  for (let i = 0; i < n; i++) {
    const row = rows[i]
    while (row >= plan.nodes[nodeIndex].end) nodeIndex++
    const bounds = plan.nodes[nodeIndex]
    const id = original ? original(row) : bounds.sourceStart + row - (bounds.end - bounds.count)
    if (seen.has(id)) throw Error('Duplicate Potree source index.')
    ids[i] = id
    seen.add(id)
    const x = xyz(row, 0, bounds),
      y = xyz(row, 1, bounds),
      h = xyz(row, 2, bounds)
    if (focus && row < focus.overviewRows) {
      if (!normalized && h < focus.originZ) throw Error('The Potree overview Z reference does not match this source.')
      // Reconstructing absolute XY from the overview can round once.
      if (id === focus.id && Math.abs(x - focus.x) <= 1e-7 && Math.abs(y - focus.y) <= 1e-7) foundPick = true
    }
    xy[2 * i] = x
    xy[2 * i + 1] = y
    z[i] = h
    west = Math.min(west, x)
    south = Math.min(south, y)
    east = Math.max(east, x)
    north = Math.max(north, y)
    minZ = Math.min(minZ, h)
    maxZ = Math.max(maxZ, h)
    if (colours && rgb)
      for (let k = 0; k < 3; k++) {
        const value = rgb(row, k)
        colours[3 * i + k] = value
        rgbMask |= value
      }
  }

  if (focus && !foundPick) throw Error('The selected return was not found in this Potree overview.')
  const origin: [number, number] =
    overview?.origin ?? (focus ? [focus.west, focus.south] : [Math.floor(west), Math.floor(south)])
  const size = overview?.size ?? focus?.width ?? Math.max(1, Math.ceil(Math.max(east - origin[0], north - origin[1])))
  if (size > 100000) throw Error('Use a metre-based Potree crop up to 100 km.')
  const originZ = normalized ? 0 : (overview?.local?.originZ ?? focus?.originZ ?? minZ)
  const positions = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    xy[2 * i] -= origin[0]
    xy[2 * i + 1] -= origin[1]
    positions[3 * i] = gridCoordinate(xy[2 * i])
    positions[3 * i + 1] = gridCoordinate(xy[2 * i + 1])
    positions[3 * i + 2] = gridCoordinate(z[i] - originZ)
  }

  function model({ id, label, classes, ...from }: ModelFields<KeyedField>): Segmentation {
    const readId = reader(from.instance.key, -Infinity, 0x7fffffff)!
    const instance = new Int32Array(n)
    const species = from.species && channel(from.species.key, Uint8Array, 255)
    const probability = from.probability && channel(from.probability.key, Float32Array, 1, -1)
    // Preserve FM scores slightly above one as stored. These are not species probabilities.
    const score = from.score && channel(from.score.key, Float32Array, 1.01, -1)
    for (let i = 0; i < n; i++) {
      // Normalize negative sentinels before casting wide signed IDs to Int32.
      const value = readId(rows[i])
      instance[i] = value < 0 || value === groundId ? -1 : value
      if (probability && (probability[i] === -1 || species?.[i] === 255)) probability[i] = NaN
      if (score && score[i] === -1) score[i] = NaN
      if ((score && score[i] < 0) || (probability && probability[i] < 0)) throw Error('Invalid Potree model score.')
    }
    return {
      id,
      label,
      instance,
      semantic: from.semantic && channel(from.semantic.key, Uint8Array, 255),
      classes: from.semantic && classes,
      species,
      probability,
      score,
      colorId: from.colorId && channel(from.colorId.key, Uint16Array, 65535),
    }
  }
  const { models: groups, others } = fieldPlan(root.fields)
  const models = groups.map(model)
  const segments = models.length > 0
  if (!segments) models.push({ id: NO_TREES, label: 'Source', instance: new Int32Array(n).fill(-1) })

  const divisor = colours ? (overview?.local?.potreeRgbDivisor ?? colourDivisor(rgbMask, focus)) : 1
  const scanAngle =
    channel('scanangle', Float32Array, 32767, -32768) ?? channel('scananglerank', Float32Array, 127, -128)
  return {
    id: 'local',
    label: name,
    crs,
    origin,
    size,
    source,
    sourceCount: points,
    local: overview?.local ?? {
      normalized,
      originZ,
      format: -1,
      potree: true,
      potreeDepth: plan.selected.depth,
      potreeScanned: count,
      potreeRgbDivisor: colours ? divisor : undefined,
      potreeGroundId: segments ? groundId : undefined,
      segments,
      withheld,
      rgbBits: colours ? (divisor === 1 ? 8 : 16) : undefined,
      rawScanAngle: !!scanAngle,
    },
    ids,
    positions,
    xy,
    heightRange: overview?.heightRange ?? [minZ - originZ, maxZ - originZ],
    elevation: normalized ? undefined : z,
    rgb: colours && Uint8Array.from(colours, (v) => Math.min(255, Math.round(v / divisor))),
    models,
    scanAngle,
    intensity: channel('intensity', Uint16Array, 65535),
    classification: channel('classification', Uint8Array, 255),
    classificationFlags: channel('classificationflags', Uint8Array, 255),
    returnNumber: channel('returnnumber', Uint8Array, 15),
    numberOfReturns: channel('numberofreturns', Uint8Array, 15),
    gpsTime: channel('gpstime', Float64Array, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER),
    userData: channel('userdata', Uint8Array, 255),
    pointSource: channel('pointsourceid', Uint16Array, 65535),
    extras: others.length ? others.map((f) => ({ name: f.name, values: values(f, rows.subarray(0, n)) })) : undefined,
    infrared: channel('nir', Uint16Array, 65535) ?? channel('infrared', Uint16Array, 65535),
  }
}

const digestsOf = async (root: Root, plan: LevelPlan) => [
  await sha256Hex(root.metaBytes),
  await sha256Hex(root.header),
  ...(plan.records.byteLength ? [await sha256Hex(plan.records)] : []),
]

/** Preserve breadth-first row order. DEFAULT stores point records, while each
 * Brotli node stores its own complete columns before the next node begins. */
async function readNodes(
  files: PotreeFiles,
  root: Root,
  plan: Pick<LevelPlan, 'nodes' | 'selected'>,
  digests?: string[],
) {
  const { nodes, selected } = plan
  const stride = root.decodedBytes / root.description.rootCount
  const data = new Uint8Array(selected.decodedBytes)
  for (const node of nodes) {
    const payload = await files.octree.slice(node.start, node.start + node.bytes).arrayBuffer()
    if (payload.byteLength !== node.bytes) throw Error('Truncated Potree node.')
    digests?.push(await sha256Hex(payload))
    const input = new Uint8Array(payload)
    const first = node.end - node.count
    if (root.packed) {
      const decoded = decompressNode(input, node.count * stride)
      for (const field of root.fields.values()) {
        const start = field.at * node.count
        data.set(
          decoded.subarray(start, start + field.stride * node.count),
          field.at * selected.points + first * field.stride,
        )
      }
    } else {
      // The File API returns zeros for sparse holes. A single zero-valued
      // record can be a legitimate point at the coordinate offset. Reject
      // only entirely blank multi-point nodes. Other gaps cannot be reliably
      // identified in raw data without checksums from the original export.
      if (node.count > 1 && !input.some(Boolean))
        throw Error('Empty Potree node. Check the local export or select a coarser level.')
      data.set(input, first * stride)
    }
  }
  return data
}

export async function decodePotree(files: PotreeFiles, options: PotreeOptions): Promise<Cloud> {
  return (await openPotree(files, options)).cloud
}

/** The chosen levels, and every node below them to read when the camera comes near. A focused square has no more. */
export async function openPotree(files: PotreeFiles, options: PotreeOptions): Promise<Opened> {
  const root = await readRoot(files)
  const crs = coordinateSystem(root, options)
  const { groundId = 0 } = options
  if (groundId !== 0 && groundId !== -1) throw Error('Choose zero or −1 for the Potree ground ID.')
  const focus = focusBox(root, options)
  const plan = await pointLevels(files, root, options.depth ?? 0, focus)
  const digests = await digestsOf(root, plan)
  const data = await readNodes(files, root, plan, digests)
  // Keep the default identity stable. A different interpretation of ID zero
  // changes the set of assigned returns, even if the source bytes are identical.
  if (root.description.hasInstances && groundId === -1) digests.push('ground=-1')
  if (focus)
    digests.push(
      JSON.stringify([
        'focus',
        focus.x,
        focus.y,
        focus.width,
        focus.id,
        focus.originZ,
        focus.rgbBits,
        focus.rgbDivisor,
        plan.selected.depth,
      ]),
    )
  const identity = await sha256Hex(new TextEncoder().encode([...digests, crs, options.normalized].join(':')).buffer)
  const cloud = buildCloud(root, plan, data, crs, options.normalized, groundId, identity)
  if (focus) return { cloud }
  const deeper = await deeperNodes(files, root, plan.selected.depth)
  if (!deeper.length) return { cloud }
  const zero = [...cloud.origin, cloud.local!.originZ]
  return {
    cloud,
    detail: {
      nodes: deeper.map(({ min, max, count, depth, parent }) => ({
        box: [...min.map((v, axis) => v - zero[axis]), ...max.map((v, axis) => v - zero[axis])] as Bounds,
        count,
        depth,
        parent,
      })),
      count: deeper.reduce((sum, node) => sum + node.count, 0),
      async read(index, signal) {
        const node = deeper[index]
        checkNode(files, root, node)
        const selected = {
          ...plan.selected,
          points: node.count,
          decodedBytes: (node.count * root.decodedBytes) / root.description.rootCount,
        }
        const single = { ...plan, nodes: [node], selected }
        const payload = await readNodes(files, root, single)
        signal.throwIfAborted()
        return buildCloud(root, single, payload, crs, options.normalized, groundId, identity, cloud)
      },
    },
  }
}
