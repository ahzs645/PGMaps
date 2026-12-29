import { validColor, validInk, type Ink } from './markup'

/** A local, already projected photo check. Only visible pieces and their ranges travel with the JPEG.
 * A break between runs must survive a round trip so nothing picks or draws across a hidden ridge. */
export type PhotoVertex = [x: number, y: number, rangeMeters: number]
/** A horizontal interval of the first terrain hit in the feature. The right end is exclusive. */
export type GroundSpan = [row: number, left: number, right: number, feature: number]
export type PhotoMask = { width: number; height: number; spans: GroundSpan[] }
export type PhotoLineLayer = {
  label: string
  color: string
  width: number
  runs: PhotoVertex[][]
  /** Stable within this sheet, including across interrupted outlines and holes. Older sheets have independent runs. */
  owners?: number[]
  mask?: PhotoMask
}
export type PhotoStyle = { layer: number; feature?: number; color?: string; fill?: number }
export type PhotoEdits = { hidden: number[]; styles: PhotoStyle[]; ink: Ink }
export const maxPhotoStyles = 4096
export const emptyPhotoEdits = (): PhotoEdits => ({ hidden: [], styles: [], ink: [] })
export type PhotoSheet = {
  format: 'pgmaps-photo-layers'
  version: 1
  width: number
  height: number
  image: string
  layers: PhotoLineLayer[]
  edits?: PhotoEdits
}

export function readPhotoSheet(value: unknown): PhotoSheet {
  const invalid = 'Choose a photo layer file with an embedded JPEG and projected lines.'
  const sheet = value as PhotoSheet
  if (
    sheet?.format !== 'pgmaps-photo-layers' ||
    sheet.version !== 1 ||
    ![sheet.width, sheet.height].every((n) => Number.isInteger(n) && n > 0 && n <= 8192) ||
    typeof sheet.image !== 'string' ||
    sheet.image.length > 12000000 ||
    !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(sheet.image) ||
    !Array.isArray(sheet.layers) ||
    sheet.layers.length > 32
  )
    throw Error(invalid)
  let remaining = 300000
  const owner = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 1000000
  const layers = sheet.layers.map((layer) => {
    if (
      typeof layer?.label !== 'string' ||
      !layer.label.trim() ||
      layer.label.length > 90 ||
      typeof layer.color !== 'string' ||
      !/^#[a-f0-9]{6}$/i.test(layer.color) ||
      !Number.isFinite(layer.width) ||
      layer.width <= 0 ||
      layer.width > 12 ||
      !Array.isArray(layer.runs)
    )
      throw Error(invalid)
    const runs = layer.runs.map((run) => {
      if (!Array.isArray(run) || run.length < 2 || (remaining -= run.length) < 0) throw Error(invalid)
      return run.map((p): PhotoVertex => {
        if (
          !Array.isArray(p) ||
          p.length !== 3 ||
          !p.every(Number.isFinite) ||
          p[2] < 0 ||
          p[2] > 1000000 ||
          Math.abs(p[0]) > sheet.width + 201 ||
          Math.abs(p[1]) > sheet.height + 201
        )
          throw Error(invalid)
        return [p[0], p[1], p[2]]
      })
    })
    const output: PhotoLineLayer = { label: layer.label, color: layer.color, width: layer.width, runs }
    if (layer.owners !== undefined) {
      if (!Array.isArray(layer.owners) || layer.owners.length !== runs.length || !layer.owners.every(owner))
        throw Error(invalid)
      output.owners = layer.owners
    }
    if (layer.mask !== undefined) {
      const mask = layer.mask
      if (
        !mask ||
        !output.owners ||
        ![mask.width, mask.height].every((n) => Number.isInteger(n) && n > 0 && n <= 8192) ||
        !Array.isArray(mask.spans) ||
        (remaining -= mask.spans.length) < 0
      )
        throw Error(invalid)
      let last = 0
      for (const s of mask.spans) {
        if (
          !Array.isArray(s) ||
          s.length !== 4 ||
          !s.every(owner) ||
          s[0] >= mask.height ||
          s[1] >= s[2] ||
          s[2] > mask.width ||
          s[0] * mask.width + s[1] < last
        )
          throw Error(invalid)
        last = s[0] * mask.width + s[2]
      }
      output.mask = { width: mask.width, height: mask.height, spans: mask.spans }
    }
    return output
  })
  const clean: PhotoSheet = {
    format: sheet.format,
    version: 1,
    width: sheet.width,
    height: sheet.height,
    image: sheet.image,
    layers,
  }
  if (sheet.edits !== undefined) {
    const edits = sheet.edits
    const index = (i: number) => Number.isInteger(i) && i >= 0 && i < layers.length
    if (
      !edits ||
      !validInk(edits.ink) ||
      !Array.isArray(edits.hidden) ||
      edits.hidden.length > layers.length ||
      !edits.hidden.every(index) ||
      !Array.isArray(edits.styles) ||
      edits.styles.length > maxPhotoStyles
    )
      throw Error(invalid)
    const ids = layers.map(
      (l) => new Set([...(l.owners ?? l.runs.map((_, i) => i)), ...(l.mask?.spans.map((s) => s[3]) ?? [])]),
    )
    const styles = edits.styles.map((style) => {
      if (
        !style ||
        !index(style.layer) ||
        (style.feature !== undefined && !ids[style.layer].has(style.feature)) ||
        (style.color !== undefined && !validColor(style.color)) ||
        (style.fill !== undefined &&
          (!Number.isFinite(style.fill) || style.fill < 0 || style.fill > 1 || !layers[style.layer].mask))
      )
        throw Error(invalid)
      const { layer, feature, color, fill } = style
      return { layer, feature, color, fill }
    })
    clean.edits = { hidden: edits.hidden, ink: edits.ink, styles }
  }
  return clean
}

export function closestOnPhotoSegment(x: number, y: number, a: readonly number[], b: readonly number[]) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1]
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)))
  const px = a[0] + dx * t,
    py = a[1] + dy * t
  return { x: px, y: py, t, distance2: (x - px) ** 2 + (y - py) ** 2 }
}

export type PhotoSelection = { layer: number; feature: number; run: number; x: number; y: number; range: number | null }
/** All nearby objects, sorted by line distance and drawing order. Include visible interiors even before tinting. */
export function photoHits(
  layers: readonly PhotoLineLayer[],
  hidden: ReadonlySet<number>,
  x: number,
  y: number,
  radius: number,
  width: number,
  height: number,
): PhotoSelection[] {
  const found: (PhotoSelection & { distance2: number })[] = []
  for (const [layer, entry] of layers.entries()) {
    if (hidden.has(layer)) continue
    const hits = new Map<number, PhotoSelection & { distance2: number }>()
    for (const [run, points] of entry.runs.entries()) {
      const feature = entry.owners?.[run] ?? run
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i],
          p = closestOnPhotoSegment(x, y, a, b)
        if (p.distance2 > radius * radius || p.distance2 >= (hits.get(feature)?.distance2 ?? Infinity)) continue
        hits.set(feature, {
          layer,
          feature,
          run,
          x: p.x,
          y: p.y,
          range: a[2] + p.t * (b[2] - a[2]),
          distance2: p.distance2,
        })
      }
    }
    if (entry.mask && width > 0 && height > 0) {
      const row = Math.floor((y * entry.mask.height) / height),
        col = Math.floor((x * entry.mask.width) / width)
      const span = entry.mask.spans.find((s) => s[0] === row && col >= s[1] && col < s[2])
      if (span && !hits.has(span[3]))
        hits.set(span[3], { layer, feature: span[3], run: -1, x, y, range: null, distance2: radius * radius + 1 })
    }
    for (const hit of hits.values()) found.push(hit)
  }
  return found.sort((a, b) => a.distance2 - b.distance2 || b.layer - a.layer)
}

export function pickPhotoLine(
  layers: readonly PhotoLineLayer[],
  hidden: ReadonlySet<number>,
  x: number,
  y: number,
  radius: number,
) {
  return photoHits(layers, hidden, x, y, radius, 0, 0)[0] ?? null
}
