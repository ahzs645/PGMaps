/**
 * The own-photo window's *Use* tab (docs/forestry-visual-quality-own-photo-redesign-2026-11-17.md, §2.6, §2.7):
 * accepting the camera, then the jobs the photo does. *Accept* is the reviewer's, never automatic, and it is one
 * click: initials and a note are theirs to add behind a fold, never asked first. Putting the photo to a job that draws
 * from its camera (a viewpoint, the before image) accepts the camera in the same click. The gate (`acceptGate`)
 * refuses an unknown direction or a point solve whose held-out pair misses. A camera moved after it was accepted lapses the acceptance,
 * said plainly. One record holds the photo; every job is a link to it, never a copy.
 */
import { useState } from 'react'
import { Check, MapPin } from 'lucide-react'

import { AcceptedCamera } from '@/components/photo-matching/AcceptedCamera'
import { loadPicture } from '@/components/photo-matching/drawCheckSheet'
import { SaveCheckSheet } from '@/components/photo-matching/SaveCheckSheet'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { TERRAIN_ATTRIBUTION } from '@/lib/forestry/terrain/terrain'
import { SATELLITE_ATTRIBUTION } from '@/lib/geo/satellite'
import { pairResiduals, worstCheckPoint } from '@/lib/photoMatching/pairResiduals'
import { cn } from '@/lib/utils'

import { PHOTO_JOBS, type PhotoJob } from './assessmentTools'
import { legacyHeadingNeedsReview, photoHeadingIssue } from './photoAcceptance'
import { PHOTO_REMOVE_DETAIL } from './photoOptions'
import { modelViewFor, ownAcceptancePose } from './PhotoOptionsCard'
import { METHOD_TEXT, type AcceptPreview } from './photoAcceptPreview'
import type { FieldPhotoState } from './useFieldPhoto'

/** Each job in plain words: what linking the photo to it does. */
export const PHOTO_JOB_TEXT: Record<PhotoJob, { label: string; note: string }> = {
  viewpoint: {
    label: 'A viewpoint',
    note: 'A view of interest at this camera: its place, heading, tilt, roll, altitude and lens.',
  },
  before: { label: 'The before image', note: 'The existing view in a before/after pair.' },
  ground: { label: 'Ground conditions', note: 'Evidence of what the ground looks like; needs no accepted camera.' },
  'drawn-check': {
    label: 'A check of the drawn forest',
    note: 'Held against the road view’s drawn timber from the same camera.',
  },
  regrowth: { label: 'Regrowth over time', note: 'Evidence for a field green-up judgement, never the check itself.' },
  landform: { label: 'Landform evidence', note: 'Evidence for a landform or sensitivity unit you link it to.' },
}

/** Jobs that need the camera accepted first: their pictures are drawn from it. */
const NEEDS_ACCEPTED: ReadonlySet<PhotoJob> = new Set(['viewpoint', 'before', 'drawn-check'])

export function PhotoAcceptPanel({
  photo,
  preview,
  initials,
  note,
  onInitials,
  onNote,
  onAccept,
  acceptError,
}: {
  photo: FieldPhotoState
  /** What Accept would record, and the gate's answer (`acceptPreview`). */
  preview: AcceptPreview
  initials: string
  note: string
  onInitials: (value: string) => void
  onNote: (value: string) => void
  onAccept: () => void
  /** Why the last Accept was refused, from the hook. */
  acceptError: string | null
}) {
  const own = photo.own
  if (!own) return null
  const state = photo.acceptanceState(own.id)
  const acceptance = own.acceptance
  const headingIssue = photoHeadingIssue(own.sources.heading, acceptance)
  return (
    <section className="space-y-3" aria-label="Accept the camera">
      <h4 className="text-sm font-semibold">Accept the camera</h4>
      {acceptance && (
        <AcceptedCamera
          state={state === 'accepted' ? 'accepted' : 'lapsed'}
          title={
            state === 'accepted'
              ? acceptance.acceptedBy
                ? `Accepted by ${acceptance.acceptedBy}`
                : 'Accepted'
              : legacyHeadingNeedsReview(acceptance)
                ? 'Legacy acceptance: confirm the direction before reusing it'
                : `Lapsed: the camera has moved since ${acceptance.acceptedBy || 'it was'} accepted${acceptance.acceptedBy ? ' it' : ''}`
          }
          onRestore={legacyHeadingNeedsReview(acceptance) ? undefined : () => photo.restoreAccepted(own.id)}
        >
          <KeyValueRows
            variant="divided"
            rows={[
              { label: 'When', value: acceptance.acceptedAt.replace('T', ' ').slice(0, 16) + ' UTC' },
              {
                label: 'How it was found',
                value: acceptance.evidence.overlapBasis ? 'Flight photo match' : METHOD_TEXT[acceptance.method],
              },
              acceptance.evidence.overlapP90Px !== undefined
                ? {
                    label: 'Held-out error',
                    value: `${acceptance.evidence.overlapP90Px.toFixed(1)} px at the 90th percentile (${acceptance.evidence.overlapBasis === 'terrain' ? 'terrain' : 'image geometry'})`,
                  }
                : null,
              {
                label: 'Camera accepted',
                value: `${acceptance.pose.bearing.toFixed(1)}°, pitch ${acceptance.pose.pitch.toFixed(1)}°, roll ${acceptance.pose.roll.toFixed(1)}°`,
              },
              acceptance.note ? { label: 'Note', value: acceptance.note } : null,
            ]}
          />
          {state === 'lapsed' && !legacyHeadingNeedsReview(acceptance) && (
            <p className="leading-5 text-muted-foreground">
              An acceptance never carries over to a camera nobody looked at: check this one and accept it again, or put
              the camera back.
            </p>
          )}
        </AcceptedCamera>
      )}
      {state !== 'accepted' && (
        <div className="space-y-2">
          <p className="text-xs leading-5 text-muted-foreground">
            {headingIssue
              ? 'Direction not established.'
              : `Camera ${preview.evidence.overlapBasis ? 'from a flight photo match' : METHOD_TEXT[preview.method]}.`}
            Accepting keeps this camera with the photo: the time, how it was found and the evidence behind it.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" touchSize="default" disabled={!preview.gate.ok} onClick={onAccept}>
              <Check className="h-4 w-4" />
              Accept camera
            </Button>
            {!preview.gate.ok && <p className="text-xs text-muted-foreground">{preview.gate.reason}</p>}
          </div>
          <DisclosureRow
            title="Add your initials or a note"
            summary={[initials.trim(), note.trim() ? 'note written' : ''].filter(Boolean).join(' · ') || 'optional'}
          >
            <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2">
              <FormField label="Your initials">
                <input
                  className={cn(FORM_INPUT_CLASS, 'h-9 touch:h-10')}
                  value={initials}
                  maxLength={12}
                  autoComplete="off"
                  onChange={(event) => onInitials(event.target.value)}
                />
              </FormField>
              <FormField label="Why this camera">
                <textarea
                  className={cn(FORM_INPUT_CLASS, 'min-h-9 py-1.5')}
                  rows={2}
                  value={note}
                  onChange={(event) => onNote(event.target.value)}
                />
              </FormField>
            </div>
          </DisclosureRow>
          {acceptError && <InlineAlert tone="warning">{acceptError}</InlineAlert>}
        </div>
      )}
      <CheckSheet photo={photo} preview={preview} />
    </section>
  )
}

/** The photo and its model view as one picture (`SaveCheckSheet`). */
function CheckSheet({ photo, preview }: { photo: FieldPhotoState; preview: AcceptPreview }) {
  const { own, activePose, controlSolve } = photo
  if (!own || !activePose) return null
  const rows = pairResiduals(photo.pairs, photo.pairsOff, controlSolve)
  const accepted = photo.acceptanceState(own.id) === 'accepted'
  const method = accepted ? own.acceptance!.method : preview.method
  const solved = controlSolve && method === 'points' ? controlSolve : null
  const view = modelViewFor(photo.workFor(own.id), ownAcceptancePose(own))
  return (
    <SaveCheckSheet
      name={own.name}
      facts={{
        camera: { ...activePose, hfov: own.pose.hfov },
        how: sentenceCase(METHOD_TEXT[method]),
        acceptedAt: accepted ? own.acceptance!.acceptedAt : null,
        takenAt: own.takenAtUtc?.replace('T', ' ').slice(0, 16),
        solve: solved,
        checks: solved && worstCheckPoint(rows),
        doubts: [
          ...(accepted || preview.gate.ok ? [] : [preview.gate.reason]),
          ...(view ? [] : ['The model view was not drawn for this camera.']),
        ],
      }}
      pairs={photo.pairs}
      rows={rows}
      credits={`${SATELLITE_ATTRIBUTION}. ${TERRAIN_ATTRIBUTION}.`}
      pictures={async () => ({
        photo: await loadPicture(own.src),
        scene: view && (await loadPicture(view.url)),
      })}
    />
  )
}
const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The jobs the photo does, a viewpoint first, and removing it from the set. */
export function PhotoUsePanel({
  photo,
  preview,
  initials = '',
  note = '',
  onRemoved,
}: {
  photo: FieldPhotoState
  preview: AcceptPreview
  /** What the reviewer typed beside *Accept*, kept with an acceptance a job makes. */
  initials?: string
  note?: string
  /** Called after the photo is removed, so the window can move on. */
  onRemoved?: () => void
}) {
  const own = photo.own
  const [message, setMessage] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null)
  if (!own) return null
  const accepted = photo.acceptanceState(own.id) === 'accepted'
  const blocker = !accepted && !preview.gate.ok ? preview.gate.reason : null
  const makeViewpoint = () => {
    const made = photo.makeViewpoint(own.id, { initials, note })
    setMessage(
      made.ok
        ? {
            tone: 'success',
            text: made.added
              ? 'Added to the views of interest (step 1), at this camera.'
              : 'Its view of interest now follows this camera.',
          }
        : { tone: 'warning', text: made.reason },
    )
  }
  const has = (job: PhotoJob) => own.uses.some((use) => use.job === job)
  const viewId = own.uses.find((use) => use.job === 'viewpoint')?.targetId ?? null
  return (
    <section className="space-y-3" aria-label="Use the photo">
      <h4 className="text-sm font-semibold">What this photo is for</h4>
      {blocker && <p className="text-xs text-muted-foreground">Camera-based jobs: {blocker}</p>}
      <ul className="space-y-1.5">
        {PHOTO_JOBS.map((job) => {
          const text = PHOTO_JOB_TEXT[job]
          const accepts = NEEDS_ACCEPTED.has(job) && !accepted && !has(job)
          return (
            <li key={job}>
              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={has(job)}
                  disabled={!own.recordId || (accepts && !!blocker)}
                  onChange={(event) => {
                    if (job === 'viewpoint' && event.target.checked) return makeViewpoint()
                    // A job that draws from the camera accepts it in the same click.
                    if (event.target.checked && accepts) {
                      const made = photo.ensureAccepted(own.id, { initials, note })
                      if (!made.ok) return setMessage({ tone: 'warning', text: made.reason })
                    }
                    photo.setJob(own.id, job, event.target.checked, job === 'viewpoint' ? viewId : null)
                  }}
                />
                <span className="min-w-0">
                  <span className="font-medium">{text.label}</span>{' '}
                  <span className="text-muted-foreground">
                    {text.note}
                    {accepts && !blocker ? ' Accepts this camera.' : ''}
                  </span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      {message && <InlineAlert tone={message.tone}>{message.text}</InlineAlert>}
      {!own.recordId && (
        <InlineAlert tone="warning">
          This photo is not in the workspace’s field records, so it has nowhere to keep its jobs.
        </InlineAlert>
      )}
      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          touchSize="default"
          disabled={!own.recordId || !!blocker}
          onClick={makeViewpoint}
        >
          <MapPin className="h-4 w-4" />
          {viewId ? 'Update its viewpoint' : 'Make a viewpoint'}
        </Button>
        <ConfirmRemoveButton
          label={`Remove ${own.name}`}
          question={`Remove ${own.name}?`}
          detail={PHOTO_REMOVE_DETAIL}
          className="ml-auto"
          onConfirm={() => {
            photo.removePhoto(own.id)
            onRemoved?.()
          }}
        >
          Remove photo
        </ConfirmRemoveButton>
      </div>
      <p className="text-2xs leading-4 text-muted-foreground">
        Removing a photo drops its field record and its original; a view made from it stays, without the link.
      </p>
    </section>
  )
}
