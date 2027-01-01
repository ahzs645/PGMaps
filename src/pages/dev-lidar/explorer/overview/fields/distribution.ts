import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import {
  availableAttributes,
  categoricalColor,
  channelFor,
  type Attribute,
  type Channel,
  type Range,
} from '../../attributes'
import type { Cloud, Segmentation } from '../../cloud'

export interface Bin {
  start: number
  end: number
  count: number
  title?: string
  colour?: string
}

export interface Distribution {
  domain: Range | null
  count: number
  bins: Bin[]
  distinct?: number
  other?: number
  background?: number
  integers?: boolean
  belowZero?: number
  aboveOne?: number
  /** Count an arbitrary ID without keeping the full frequency table alive for every model. */
  lookup?: (id: number) => number
  band?: string
  colour?: string
}

export interface InventoryField {
  key: Attribute
  label: string
  model?: Segmentation
  unit: string
  distributions: Distribution[]
  projected?: Range
  colourDomain: Range
  valid: number
  missing: number
  constant: boolean
}

const BIN_COUNT = 24
const MAX_CATEGORIES = 16

/** Equally spaced from observed minimum to maximum. The final bin includes the upper bound. */
export function histogram(values: ArrayLike<number>, integers = false): Distribution {
  const domain = numericDomain(values)
  if (!domain) return { domain: null, bins: [], count: 0 }
  const [min, max] = domain
  const span = max - min + (integers ? 1 : 0)
  const length = min === max ? 1 : integers ? Math.min(BIN_COUNT, span) : BIN_COUNT
  const edge = (i: number) =>
    integers
      ? min + Math.ceil((span * i) / length)
      : Number.isFinite(span)
        ? min + span * (i / length)
        : min * (1 - i / length) + max * (i / length)
  const bins: Bin[] = []
  for (let i = 0; i < length; i++) {
    const start = Math.min(max, edge(i))
    const previous = bins.at(-1)
    // Adjacent GPS timestamps can be closer than 24 representable values.
    if (previous && start <= previous.start) continue
    if (previous) previous.end = start - (integers ? 1 : 0)
    bins.push({ start, end: max, count: 0 })
  }
  let count = 0,
    belowZero = 0,
    aboveOne = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!Number.isFinite(v)) continue
    if (v < 0) belowZero++
    if (v > 1) aboveOne++
    // Compare with the stored boundaries. Inverting the interpolation can round an
    // exact lower edge into the preceding bin, especially at large GPS offsets.
    let lo = 0,
      hi = bins.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (v < bins[mid].start) hi = mid
      else lo = mid
    }
    bins[lo].count++
    count++
  }
  return { domain, count, bins, integers, belowZero, aboveOne }
}

function countLookup(values: ArrayLike<number>) {
  return (id: number) => {
    let n = 0
    for (let i = 0; i < values.length; i++) if (values[i] === id) n++
    return n
  }
}

function frequencies(channel: Channel): Distribution {
  const { values, key, categories } = channel
  const totals = new Map<number, number>()
  let count = 0,
    min = Infinity,
    max = -Infinity
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    // The Cloud adapter already maps unassigned instances and unknown species to negative codes.
    if (!Number.isFinite(v) || v < 0) continue
    totals.set(v, (totals.get(v) ?? 0) + 1)
    min = Math.min(min, v)
    max = Math.max(max, v)
    count++
  }
  const ranked = Array.from(totals.keys()).sort((a, b) => totals.get(b)! - totals.get(a)! || a - b)
  const bins: Bin[] = ranked.slice(0, MAX_CATEGORIES).map((v) => {
    const category = categories?.find((x) => x.id === v)
    return {
      start: v,
      end: v,
      count: totals.get(v)!,
      title:
        key === 'colorId' && v === 0
          ? '0 · Background'
          : category && category.name !== 'ID ' + v
            ? v + ' · ' + category.name
            : String(v),
      colour:
        category?.color ??
        channel.categoryColor?.(v) ??
        (key === 'instance' || key === 'colorId' ? categoricalColor(key === 'colorId' && v === 0 ? -1 : v) : undefined),
    }
  })
  const rest = ranked.length - bins.length
  return {
    domain: count ? [min, max] : null,
    count,
    bins,
    distinct: totals.size,
    background: key === 'colorId' ? totals.get(0) : undefined,
    other: rest > 0 ? count - bins.reduce((n, b) => n + b.count, 0) : 0,
    lookup: rest > 0 ? countLookup(values) : undefined,
  }
}

function distribution(channel: Channel, cloud: Cloud): Distribution[] {
  const { key, values } = channel
  if (key === 'rgb')
    return ['Red', 'Green', 'Blue'].map((band, k) => {
      const v = new Uint8Array(cloud.ids.length)
      for (let i = 0; i < v.length; i++) v[i] = cloud.rgb![3 * i + k]
      return { ...histogram(v, true), band, colour: ['#e05260', '#18a572', '#478ce2'][k] }
    })
  if (
    channel.categories ||
    ['instance', 'sourceId', 'semantic', 'return', 'returns', 'userData', 'flags', 'colorId'].includes(key)
  )
    return [frequencies(channel)]
  if (key === 'probability' || key === 'score') {
    // Preserve recorded scores above the nominal scale, including the Revelstoke post-thinning product.
    const clean = new Float64Array(values.length)
    for (let i = 0; i < values.length; i++) clean[i] = values[i] >= 0 ? values[i] : NaN
    return [histogram(clean)]
  }
  return [histogram(values, key === 'intensity' || key === 'nearIR')]
}

function field(cloud: Cloud, model: Segmentation, key: Attribute, product = false): InventoryField {
  const channel = channelFor(cloud, model, key)
  const distributions = distribution(channel, cloud)
  const valid = distributions[0].count
  const domain = distributions[0].domain
  const offset = key === 'east' ? cloud.origin[0] : key === 'north' ? cloud.origin[1] : undefined
  const projected: Range | undefined =
    offset !== undefined && domain ? [domain[0] + offset, domain[1] + offset] : undefined
  const localAxis = !cloud.crs && (key === 'east' || key === 'north')
  return {
    key,
    label: localAxis ? (key === 'east' ? 'Local X' : 'Local Y') : channel.label,
    model: product ? model : undefined,
    unit: channel.unit,
    distributions,
    projected,
    colourDomain: channel.domain,
    valid,
    missing: cloud.ids.length - valid,
    constant: valid > 0 && distributions.every((d) => d.domain![0] === d.domain![1]),
  }
}

export interface ProductGroup {
  label: string
  model?: string
  fields: InventoryField[]
}

/** Describe the loaded point arrays independently of render budget, filter state and the active model. */
export function attributeInventory(cloud: Cloud) {
  if (!cloud.ids.length || !cloud.models.length) return { standard: [], products: [], productCount: 0 }
  const first = cloud.models[0]
  const groups = [
    {
      label: cloud.local && !cloud.local.potree ? 'Segment field' : 'Segments',
      keys: ['instance', 'semantic', 'score', 'colorId'],
    },
    { label: 'Species', keys: ['species', 'probability'] },
  ]
  const productKeys = [...groups.flatMap((g) => g.keys), 'agreement']
  const available = availableAttributes(cloud, first)
  const standard = available.filter((key) => !productKeys.includes(key)).map((key) => field(cloud, first, key))
  const products: ProductGroup[] = []
  for (const { label, keys } of groups) {
    for (const model of cloud.models) {
      const fields = availableAttributes(cloud, model)
        .filter((k) => keys.includes(k))
        .sort((a, b) => keys.indexOf(a) - keys.indexOf(b))
        .map((k) => field(cloud, model, k, true))
      if (fields.length) products.push({ label, model: model.label, fields })
    }
  }
  if (available.includes('agreement'))
    products.push({
      label: 'Compare assignments',
      model: cloud.models
        .slice(0, 2)
        .map((m) => m.label)
        .join(' · '),
      fields: [field(cloud, first, 'agreement')],
    })
  const productCount = products.reduce((n, p) => n + p.fields.length, 0)
  return { standard, products, productCount }
}
export type Inventory = ReturnType<typeof attributeInventory>
