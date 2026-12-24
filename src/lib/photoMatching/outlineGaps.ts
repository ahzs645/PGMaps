/**
 * Where a drawn outline leaves the photo's own, stretch by stretch: the line read in the photo against the line the
 * scene gives for the camera, a gap per column, graded and joined into stretches. It says which part is off, where a
 * single score cannot. The scene's line may be a terrain skyline or a roof; a scene without one gives no line and gets
 * no stretches.
 *
 * Written from the idea alone, as described in a features note; no other program's code was read.
 * Free of DOM and network access.
 */
import { believableSkyline, readPhotoSkyline, SKYLINE_READERS, type Pixels, type SkylineReader } from './skylineFit'

export type LinePoint = { x: number; y: number }
export type GapGrade = 'agrees' | 'close' | 'off'
export type GapStretch = {
  grade: GapGrade
  /** Along the photo's own line. */
  points: LinePoint[]
  /** The middle gap of the stretch, degrees and pixels; positive when the photo's line is above the scene's. */
  degrees: number
  px: number
}
export type OutlineGaps = {
  stretches: GapStretch[]
  /** Shares of the compared columns. */
  share: Record<GapGrade, number>
  columns: number
  worst: GapStretch | null
}

/** Half a degree is `ACCEPTANCE_ANGLE_DEGREES`: a camera that far off is another camera. */
export const GAP_AGREES_DEGREES = 0.5
export const GAP_CLOSE_DEGREES = 1.5
/** Fewer compared columns than this say nothing. */
const MIN_COLUMNS = 12
/** A graded run shorter than this joins its neighbour: one bad column is a pole or a bird. */
const MIN_RUN = 3

/** Every believable outline read in the photo, once per photo: the readers disagree in haze, glass and trees. */
export function readOutlines(
  pixels: Pixels,
  read: (reader: SkylineReader) => Array<LinePoint | null> = (reader) => readPhotoSkyline(pixels, reader, 120),
): Array<Array<LinePoint | null>> {
  return SKYLINE_READERS.map(read).filter(
    (line) => line.filter(Boolean).length >= MIN_COLUMNS && believableSkyline(pixels, line),
  )
}

/** The scene's line at a column, between the points either side; null past a break. */
function lineAt(line: ReadonlyArray<LinePoint | null>, x: number): number | null {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i]
    if (!a || !b || x < a.x || x > b.x) continue
    return b.x === a.x ? b.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)
  }
  return null
}

const gradeOf = (degrees: number): GapGrade =>
  Math.abs(degrees) <= GAP_AGREES_DEGREES ? 'agrees' : Math.abs(degrees) <= GAP_CLOSE_DEGREES ? 'close' : 'off'

/**
 * The gaps between one read outline and the scene's line, both in the frame's pixels. A column with no line on either
 * side is left out and breaks the stretch.
 */
export function outlineGaps(
  photo: ReadonlyArray<LinePoint | null>,
  scene: ReadonlyArray<LinePoint | null>,
  { height, focalPx }: { height: number; focalPx: number },
): OutlineGaps | null {
  const angle = (y: number) => (Math.atan((height / 2 - y) / focalPx) * 180) / Math.PI
  type Column = { at: LinePoint; degrees: number; px: number; grade: GapGrade }
  const runs: Column[][] = []
  let open = false
  let columns = 0
  for (const at of photo) {
    const y = at && lineAt(scene, at.x)
    if (!at || y === null || y === undefined || y < 0 || y > height) {
      open = false
      continue
    }
    const degrees = angle(at.y) - angle(y)
    const column = { at, degrees, px: y - at.y, grade: gradeOf(degrees) }
    if (open) runs[runs.length - 1].push(column)
    else runs.push([column])
    open = true
    columns++
  }
  if (columns < MIN_COLUMNS) return null
  const share: Record<GapGrade, number> = { agrees: 0, close: 0, off: 0 }
  const stretches: GapStretch[] = []
  for (const run of runs) {
    const parts: Column[][] = []
    for (const column of run) {
      share[column.grade] += 1 / columns
      const last = parts[parts.length - 1]
      if (last && last[0].grade === column.grade) last.push(column)
      else parts.push([column])
    }
    // Short parts join the one before (the one after, at the start), keeping that one's grade.
    const joined: Column[][] = []
    for (const part of parts) {
      const last = joined[joined.length - 1]
      if (last && (part.length < MIN_RUN || last.length < MIN_RUN || last[0].grade === part[0].grade)) {
        if (part.length > last.length)
          joined[joined.length - 1] = [...last.map((c) => ({ ...c, grade: part[0].grade })), ...part]
        else last.push(...part.map((c) => ({ ...c, grade: last[0].grade })))
      } else joined.push([...part])
    }
    joined.forEach((part, i) => {
      const middle = [...part].sort((a, b) => Math.abs(a.degrees) - Math.abs(b.degrees))[Math.floor(part.length / 2)]
      // Each stretch starts where the last ended, so the drawn line has no holes.
      const points = part.map((c) => c.at)
      if (i) points.unshift(joined[i - 1][joined[i - 1].length - 1].at)
      stretches.push({ grade: part[0].grade, points, degrees: middle.degrees, px: middle.px })
    })
  }
  const off = stretches.filter((s) => s.grade !== 'agrees')
  const worst = off.length ? off.reduce((a, b) => (Math.abs(b.degrees) > Math.abs(a.degrees) ? b : a)) : null
  return { stretches, share, columns, worst }
}

/** The gaps by the read outline that agrees best with the scene: another reader's mistake is not the camera's. */
export function bestOutlineGaps(
  outlines: ReadonlyArray<ReadonlyArray<LinePoint | null>>,
  scene: ReadonlyArray<LinePoint | null>,
  frame: { height: number; focalPx: number },
): OutlineGaps | null {
  let best: OutlineGaps | null = null
  for (const outline of outlines) {
    const gaps = outlineGaps(outline, scene, frame)
    if (gaps && (!best || gaps.share.agrees * gaps.columns > best.share.agrees * best.columns)) best = gaps
  }
  return best
}

/** "72% agrees, 18% close, 10% off. Largest gap 2.1° (34 px)." `scale` turns the line's pixels into the photo's. */
export function gapsLine({ share, worst }: OutlineGaps, scale = 1): string {
  const pc = (value: number) => `${Math.round(value * 100)}%`
  const parts = `${pc(share.agrees)} agrees, ${pc(share.close)} close, ${pc(share.off)} off.`
  return worst ? `${parts} Largest gap ${gapText(worst, scale)}.` : parts
}
export const gapText = ({ degrees, px }: Pick<GapStretch, 'degrees' | 'px'>, scale = 1) =>
  `${Math.abs(degrees).toFixed(1)}° (${Math.round(Math.abs(px) * scale)} px)`

/** The top of what a scene covers in each column of a depth picture (0 is nothing there); null where it covers none. */
export function topOfDepth(depth: Float32Array, width: number, height: number): Array<LinePoint | null> {
  return Array.from({ length: width }, (_, x) => {
    for (let y = 0; y < height; y++) if (depth[y * width + x] > 0) return y ? { x: x + 0.5, y } : null
    return null
  })
}
