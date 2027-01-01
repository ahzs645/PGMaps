import { localDayOf } from '@/lib/localDay'
import { useEffect, useRef, useState } from 'react'
import { FileImage, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileDropTarget } from '@/components/ui/file-drop-target'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { imageryOffset, surveyDateInfo, validCaptureDate } from '../overview/location/imageryDates'
import { orthophotoPreview, readOrthophoto, type Orthophoto } from '../overview/location/orthophoto'
import type { SceneController } from '../useScene'
import { num } from '../viewState'

/** Show the exact pixels used by the flat 3D layer, preserving transparent parts of the preview. */
function Swatch({ photo }: { photo: Orthophoto }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const image = ctx.createImageData(photo.width, photo.height)
    image.data.set(photo.rgba)
    ctx.putImageData(image, 0, 0)
  }, [photo])
  return (
    <figure className="flex flex-wrap items-center gap-3 rounded-md bg-muted p-3">
      <canvas
        ref={ref}
        aria-label="North-up orthophoto preview"
        width={photo.width}
        height={photo.height}
        className="max-h-28 max-w-32 bg-slate-200"
        style={{
          aspectRatio: (photo.width * photo.stepX) / (photo.height * photo.stepY),
          width: '100%',
          height: 'auto',
        }}
      />
      <figcaption className="min-w-0 flex-1 basis-36 text-xs leading-relaxed">
        <strong>North-up preview</strong>
        <p>
          {photo.width} × {photo.height} pixels
        </p>
        <p>
          {num(photo.stepX, 4)} × {num(photo.stepY, 4)} m per displayed pixel
        </p>
        <p>Transparent areas leave gaps.</p>
      </figcaption>
    </figure>
  )
}

export function OrthophotoDialog({ c }: { c: SceneController }) {
  const { cloud, photo, attachPhoto, setPhotoOpen } = c
  const [draft, setDraft] = useState(photo)
  const [date, setDate] = useState(photo?.date ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const survey = surveyDateInfo(cloud)
  const offset = imageryOffset(date, survey?.date ?? null)
  const invalid = !!date && !validCaptureDate(date)
  const read = async (files: File[]) => {
    if (!files.length) return
    if (files.length !== 1) {
      setError('Choose one RGB GeoTIFF at a time.')
      return
    }
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    setDraft(null)
    // Replacing the image never reuses the previous capture date.
    setDate('')
    try {
      const raster = await readOrthophoto(files[0], cloud, null, controller.signal)
      if (controller.signal.aborted) return
      const overlay = orthophotoPreview(raster, 320)
      if (!overlay.rgba.some((v, i) => i % 4 === 3 && v)) throw Error('No visible image pixels overlap the plot.')
      setDraft(overlay)
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'This image could not be read.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <PanelDialog
      title="Local orthophoto"
      subtitle={cloud.label + ' · EPSG:' + cloud.crs + ' · No upload'}
      onClose={() => setPhotoOpen(false)}
      size="md"
      bodyClassName="space-y-4 text-sm leading-relaxed"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {photo && (
            <Button className="mr-auto" size="sm" variant="ghost" onClick={() => attachPhoto(null)}>
              <Trash2 />
              Remove
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setPhotoOpen(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="bg-teal-700 text-white hover:bg-teal-800"
            disabled={busy || invalid || !draft || !!error}
            onClick={() => draft && attachPhoto({ ...draft, date: date || null })}
          >
            Show in 3D
          </Button>
        </div>
      }
    >
      <p>
        Use a north-up RGB or RGBA GeoTIFF in the same projected coordinate system as this plot. The image sits below
        the points. Check its alignment before interpreting change.
      </p>
      <FileDropTarget disabled={busy} onFiles={(files) => void read(files)} label="Drop a local orthophoto">
        <input
          hidden
          ref={input}
          type="file"
          accept=".tif,.tiff"
          aria-label="Orthophoto GeoTIFF"
          onChange={(event) => {
            void read(Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
          }}
        />
        <Button
          disabled={busy}
          variant="outline"
          size="lg"
          className="min-h-14 w-full border-dashed"
          onClick={() => input.current?.click()}
        >
          <FileImage />
          {busy ? 'Reading pixels…' : draft ? 'Replace GeoTIFF' : 'Choose or drop a GeoTIFF'}
        </Button>
      </FileDropTarget>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {draft && <Swatch photo={draft} />}
      <FormField
        label="Image capture date"
        hint="Optional"
        description={offset ?? (date ? 'Date supplied by you.' : 'Leave blank if unknown.')}
        error={invalid ? 'Use a valid date through today.' : undefined}
      >
        <input
          type="date"
          className={FORM_INPUT_CLASS}
          value={date}
          disabled={busy || !draft}
          max={localDayOf()}
          onChange={(e) => setDate(e.currentTarget.value)}
        />
      </FormField>
      <p className="text-xs text-muted-foreground">
        8-bit channels · 64 MB maximum · 16 million source pixels · 4,194,304 overlapping pixels. The display uses up to
        320 pixels on each axis. The image stays in this plot session and is omitted from shared views. A scene PNG
        includes visible layers.
      </p>
    </PanelDialog>
  )
}
