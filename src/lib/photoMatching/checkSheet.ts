/**
 * The words on a check sheet: the camera, how it was found, how far its points miss and what is still open, for a
 * reader who was not there. The camera's place is left out unless it was asked for.
 *
 * Free of DOM and network access.
 */
import type { ControlPair, ControlSolveResult } from './controlPose'
import type { PairResidualRow } from './pairResiduals'
import { projectToPhoto, type PhotoPose } from './photoPose'

export type SheetFacts = {
  camera: PhotoPose & { hfov: number }
  /** How the camera was found, in words. */
  how: string
  /** ISO time it was accepted; null while it is not. */
  acceptedAt: string | null
  /** When the photo was taken, as the file says. */
  takenAt?: string | null
  solve?: Pick<ControlSolveResult, 'rmsPx' | 'heldOutMetresMax' | 'pairs'> | null
  /** Pairs drawn for review before fitting a camera, or on a manual camera. */
  pairedCount?: number
  checks?: { px: number; meters: number | null } | null
  /** The outline's agreement in words (`gapsLine`). */
  outline?: string | null
  /** What is still in doubt. */
  doubts?: readonly string[]
}

export type SheetRow = { label: string; value: string }

export function sheetRows(facts: SheetFacts, { place }: { place: boolean }): SheetRow[] {
  const { camera, solve, checks } = facts
  const rows: SheetRow[] = [
    { label: 'Camera', value: facts.acceptedAt ? `Accepted ${day(facts.acceptedAt)}` : 'Not accepted yet' },
    { label: 'How it was found', value: facts.how },
    {
      label: 'Direction',
      value: `Heading ${camera.bearing.toFixed(1)}°, pitch ${camera.pitch.toFixed(1)}°, roll ${camera.roll.toFixed(1)}°`,
    },
    { label: 'Lens', value: `${camera.hfov.toFixed(1)}° across` },
  ]
  if (place)
    rows.push({
      label: 'Place',
      value: `${camera.lat.toFixed(6)}, ${camera.lng.toFixed(6)}, ${camera.altitudeMeters.toFixed(1)} m elevation`,
    })
  if (facts.takenAt) rows.push({ label: 'Photo taken', value: facts.takenAt })
  if (solve)
    rows.push({
      label: 'Paired points',
      value: `${solve.pairs.length} in the solve, ${solve.rmsPx.toFixed(1)} px RMS${
        solve.heldOutMetresMax === null ? '' : `, worst held out ${solve.heldOutMetresMax.toFixed(1)} m`
      }`,
    })
  else if (facts.pairedCount) rows.push({ label: 'Paired points', value: facts.pairedCount + ' marked for comparison' })
  if (checks)
    rows.push({
      label: 'Worst check point',
      value: `${checks.px.toFixed(1)} px${checks.meters === null ? '' : `, ${checks.meters.toFixed(1)} m`}`,
    })
  if (facts.outline) rows.push({ label: 'Outline', value: facts.outline })
  const doubts = [...(facts.doubts ?? [])]
  if (solve && !checks) doubts.push('No check point was kept out of the solve.')
  if (!solve && !facts.pairedCount) doubts.push('No points were paired.')
  rows.push({ label: 'Still open', value: doubts.join(' ') })
  return doubts.length ? rows : rows.slice(0, -1)
}
const day = (iso: string) => iso.slice(0, 10)

/** The same numbers on both pictures: where each point was marked, and where the camera puts it in the scene. */
export function sheetMarks(
  camera: PhotoPose,
  pairs: readonly ControlPair[],
  rows: readonly Pick<PairResidualRow, 'id' | 'n' | 'on'>[],
): Array<{ n: number; on: boolean; photo: { x: number; y: number }; scene: { x: number; y: number } | null }> {
  return rows.flatMap((row) => {
    const pair = pairs.find((other) => other.id === row.id)
    if (!pair) return []
    const at = projectToPhoto(camera, pair.lng, pair.lat, pair.elevation)
    const seen = at && at.x >= 0 && at.y >= 0 && at.x <= camera.width && at.y <= camera.height
    return [
      {
        n: row.n,
        on: row.on,
        photo: { x: pair.pixel[0], y: pair.pixel[1] },
        scene: seen ? { x: at.x, y: at.y } : null,
      },
    ]
  })
}

/** A map credit as plain words: the ones maps show carry links, which a picture cannot. */
export const plainCredit = (credit: string) => credit.replace(/<[^>]*>/g, '')
