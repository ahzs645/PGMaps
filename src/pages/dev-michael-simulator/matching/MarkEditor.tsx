import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { Check, FileInput, Film, Images, X } from 'lucide-react'
import { FORM_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { Button } from '@/components/ui/button'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { addedAtom, openStillsAtom, readLinkFileAtom } from '../state/atlas'
import { stops } from '../core/trip'
import type { XY } from '../core/observations'
import { inGrid, linkFile, mergeLinks, type FrameLink } from './links'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import type { Elevations } from '../state/trip'
import { projectGround } from './projectGround'
import { routeKml } from './routeKml'

export type Draft = Omit<FrameLink, 'point' | 'x' | 'y'> & { pixel: XY | null; point: XY | null }
export function MarkEditor({
  value,
  set,
  onSave,
  close,
  links,
  full,
  pose,
  grid,
}: {
  pose?: PhotoPose
  grid: Elevations | null
  full: boolean
  value: Draft
  set: (link: Draft) => void
  onSave: (link: FrameLink) => void
  close: () => void
  links: readonly FrameLink[]
}) {
  const { pixel, point, title, note, use, projected } = value
  const hit = useMemo(() => (pose && pixel && grid ? projectGround(pose, pixel, grid) : null), [pose, pixel, grid])
  const reuse = [...new Map(links.map((item) => [item.title, item])).values()]
  const from = point ? stops.find((s) => s.point[0] === point[0] && s.point[1] === point[1]) : null
  const [entry, type] = useState('')
  const coordinate = entry
    .trim()
    .split(/[,\s]+/)
    .map(Number)
  const typed: XY = [coordinate[1], coordinate[0]]
  const valid = coordinate.length === 2 && inGrid(typed)
  const waiting = !!entry.trim()
  const apply = () => {
    if (valid) {
      set({ ...value, point: typed, projected: false })
      type('')
    }
  }
  return (
    <form
      className="mf-editor"
      onSubmit={(e) => {
        e.preventDefault()
        if (!waiting && title.trim() && pixel && point)
          onSave({
            time: value.time,
            id: value.id,
            title: title.trim(),
            ...(projected ? { projected: true } : {}),
            note: note.trim(),
            use,
            point,
            x: pixel[0],
            y: pixel[1],
          })
      }}
    >
      <div className="mf-title">
        <div>
          <b>Mark a detail</b>
          <p role="status">
            {!pixel
              ? '1 · Click the detail in the frame or use its centre.'
              : !point
                ? '2 · Click the map, choose a stop or enter coordinates.'
                : '3 · Drag the number or use arrow keys to refine it. Check the location and keep the link.'}
          </p>
        </div>
        <Button size="icon-sm" type="button" variant="ghost" aria-label="Cancel mark" onClick={close}>
          <X />
        </Button>
      </div>
      {!pixel && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          touchSize="sm"
          onClick={() => set({ ...value, pixel: [50, 50] })}
        >
          Start at frame centre
        </Button>
      )}
      <div className="mf-editor-line">
        <input
          aria-label="Detail name"
          maxLength={100}
          required
          value={title}
          placeholder="Name the detail"
          className={FORM_INPUT_CLASS}
          onChange={(e) => set({ ...value, title: e.target.value })}
        />
        <StyledSelect
          aria-label="Choose a stop or an existing mark"
          value={from?.id ?? ''}
          placeholder={point ? 'Point on map' : 'Choose a stop'}
          searchPlaceholder="Find a feature or stop"
          onValueChange={(id) => {
            type('')
            const old = reuse.find((p) => p.id === id)
            const stop = stops.find((s) => s.id === id)
            if (old)
              set({
                ...value,
                title: old.title,
                point: old.point,
                projected: old.projected,
                use: old.projected ? 'area' : use,
              })
            if (stop) set({ ...value, title: title || stop.name, point: stop.point, projected: false })
          }}
        >
          {reuse.length > 0 && (
            <optgroup label="Use the same feature">
              {reuse.map((link) => (
                <option key={link.id} value={link.id}>
                  {link.title}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Route stops">
            {stops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
        </StyledSelect>
      </div>
      <div className="mf-editor-line">
        <input
          aria-label="Evidence or uncertainty"
          maxLength={500}
          className={FORM_INPUT_CLASS}
          value={note}
          placeholder="Evidence or uncertainty"
          onChange={(e) => set({ ...value, note: e.target.value })}
        />
        <StyledSelect
          value={use}
          onValueChange={(type) => set({ ...value, use: type as FrameLink['use'] })}
          aria-label="Use in camera fit"
          disabled={!!projected}
        >
          <option value="area">Area only</option>
          <option value="control" disabled={full}>
            Fit to this point
          </option>
          <option value="check" disabled={full}>
            Reserve for checking
          </option>
        </StyledSelect>
      </div>
      {pose && grid && pixel && (
        <div className="mf-projection">
          {hit ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              touchSize="sm"
              onClick={() => {
                type('')
                set({ ...value, point: [hit.lng, hit.lat], use: 'area', projected: true })
              }}
            >
              Use estimated ground ·{' '}
              {hit.distanceMeters >= 1000
                ? (hit.distanceMeters / 1000).toFixed(2) + ' km'
                : Math.round(hit.distanceMeters) + ' m'}
            </Button>
          ) : (
            <span>No terrain hit. The detail may be above the horizon.</span>
          )}
          <p>
            {projected
              ? 'From your kept camera. Use an independent map location for a fit or check.'
              : 'The ray from your kept camera stops on bare terrain. Trees and buildings can hide it.'}
          </p>
        </div>
      )}
      <div className="mf-manual">
        <input
          aria-label="Latitude and longitude"
          className={FORM_INPUT_CLASS}
          placeholder="Lat, lon  ·  36.41131, -116.42314"
          value={entry}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && entry) {
              e.preventDefault()
              apply()
            }
          }}
          onChange={(e) => type(e.target.value)}
          aria-invalid={waiting && !valid}
        />
        <Button type="button" size="xs" touchSize="sm" variant="outline" onClick={apply} disabled={!valid}>
          Use coordinates
        </Button>
      </div>
      {waiting && !valid && <p role="status">Enter latitude 35 to 41, then longitude −122 to −113.</p>}
      {full && <p role="status">This frame already has 200 points. Only area marks are available.</p>}
      <div className="mf-title">
        <p>
          {point && (
            <span>
              {point[1].toFixed(5)}° N · {Math.abs(point[0]).toFixed(5)}° W<br />
            </span>
          )}
          {use === 'area'
            ? 'An approximate place stays out of the camera fit.'
            : 'Use an identifiable point on the ground. Elevations are approximate.'}
        </p>
        <Button type="submit" disabled={waiting || !title.trim() || !pixel || !point} size="sm">
          <Check />
          Keep link
        </Button>
      </div>
    </form>
  )
}

export function FrameFiles({
  links,
  save,
  openFile,
  linked,
}: {
  links: readonly FrameLink[]
  save: (links: readonly FrameLink[]) => void
  openFile: () => void
  linked: boolean
}) {
  const [status, report] = useState<string>('')
  const file = useRef<HTMLInputElement>(null)
  const marks = useRef<HTMLInputElement>(null)
  const [loaded, read] = useOwnedRun(readLinkFileAtom)
  const [pictures, unpack] = useOwnedRun(openStillsAtom)
  const update = useAtomSet(addedAtom)
  const added = settledSuccess(loaded),
    archive = settledSuccess(pictures)
  const last = useRef<FrameLink[] | null>(null)
  useEffect(() => {
    if (!added || last.current === added) return
    last.current = added
    try {
      const merged = mergeLinks(links, added)
      const addedCount = merged.length - links.length
      save(merged)
      const result = added.length
        ? addedCount + ' personal ' + (addedCount === 1 ? 'link' : 'links') + ' added. Existing marks kept.'
        : 'This file contains just the reference set already on the map.'
      requestAnimationFrame(() => report(result))
    } catch (e) {
      requestAnimationFrame(() => report(e instanceof Error ? e.message : 'Could not add those marks.'))
    }
  }, [added, save, links])
  useEffect(() => {
    if (archive) update(archive)
  }, [archive, update])
  const error =
    failureText(loaded, 'Could not read the links file.') ||
    failureText(pictures, 'Could not open the matched stills ZIP.')
  return (
    <div className="mf-files">
      <div className="flex flex-wrap items-center gap-1.5">
        <SaveAsButton
          variant="outline"
          size="xs"
          touchSize="sm"
          suggestedName="Nevada frame links.geojson"
          showWithoutPicker
          content={() => linkFile(links)}
          fileType={{ description: 'Frame links', extension: 'geojson', mime: 'application/geo+json' }}
        >
          Save links
        </SaveAsButton>
        <SaveAsButton
          variant="outline"
          size="xs"
          touchSize="sm"
          suggestedName="Nevada route and frames.kml"
          showWithoutPicker
          content={() => routeKml(links)}
          fileType={{
            description: 'Route and frame links',
            extension: 'kml',
            mime: 'application/vnd.google-earth.kml+xml',
          }}
          title="Export the route, film cuts and frame marks for Google Earth"
        >
          Save KML
        </SaveAsButton>
        <Button
          variant="outline"
          size="xs"
          touchSize="sm"
          disabled={AsyncResult.isWaiting(loaded)}
          onClick={() => marks.current?.click()}
        >
          <FileInput />
          Open links
        </Button>
        <input
          type="file"
          ref={marks}
          hidden
          aria-label="Open frame links"
          accept=".geojson,.json"
          onChange={(e) => {
            const chosen = e.target.files?.[0]
            if (chosen) read(chosen)
            e.target.value = ''
          }}
        />
        {!linked && (
          <Button
            variant="outline"
            size="xs"
            touchSize="sm"
            disabled={AsyncResult.isWaiting(pictures)}
            onClick={() => file.current?.click()}
          >
            <Images />
            Open stills ZIP
          </Button>
        )}
        <input
          type="file"
          ref={file}
          hidden
          aria-label="Open matched stills"
          accept=".zip"
          onChange={(e) => {
            const chosen = e.target.files?.[0]
            if (chosen) unpack(chosen)
            e.target.value = ''
          }}
        />
        <Button variant="ghost" size="xs" touchSize="sm" onClick={openFile}>
          <Film />
          {linked ? 'Change video' : 'Link video'}
        </Button>
      </div>
      <p>
        {links.length} personal {links.length === 1 ? 'mark' : 'marks'} in this tab. Marks follow the film clock across
        stills and video. Save links as editable GeoJSON before leaving. Save KML includes the route for Google Earth.
      </p>
      {(error || status) && <p role="status">{error || status}</p>}
    </div>
  )
}
