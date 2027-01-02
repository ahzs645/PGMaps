import { useRef, type ReactNode } from 'react'
import { Download, FileUp, FolderX, Info, MoreHorizontal, Sparkles, X } from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import type { Cloud } from '../cloud'
import { ACTION, SELECT } from '../DisplayControls'
import type { SceneExtras } from '../extras/useSceneExtras'
import type { Bounds } from '../sceneData'
import type { SceneController } from '../useScene'
import { HOME, num } from '../viewState'
import { lookAt, type Datum, type Placement, type PlacementChoice, type Spot } from './placement'

/** Opening, naming and closing the file behind a layer. Without one, the row offers a file or the example. */
export function LayerFile({
  file,
  name,
  about,
  inputLabel,
  onExample,
  onClose,
  onDownload,
  onGuide,
}: {
  file: {
    file: { local: boolean } | null
    busy: boolean
    error: string
    open: (source: File) => void
    dismiss: () => void
  }
  /** What the open file calls itself. */
  name?: { synthetic: boolean; title: string; lines?: (string | undefined)[] }
  /** Why the layer is empty. */
  about: string
  inputLabel: string
  onExample: () => void
  onClose: () => void
  onDownload: () => void
  onGuide: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const choose = () => input.current?.click()
  const { busy, error } = file
  return (
    <div className="space-y-2">
      <input
        ref={input}
        hidden
        type="file"
        aria-label={inputLabel}
        accept=".json,application/json"
        disabled={busy}
        onChange={(e) => {
          const chosen = e.target.files?.[0]
          e.target.value = ''
          if (chosen) file.open(chosen)
        }}
      />
      {name ? (
        <div className="flex items-start gap-1.5">
          <div className="min-w-0 flex-1 space-y-0.5">
            <Badge tone={name.synthetic ? 'warning' : 'info'} size="sm">
              {name.synthetic ? 'Synthetic example' : 'Local file'}
            </Badge>
            <p className="break-words font-medium">{name.title}</p>
            {name.lines?.map(
              (line) =>
                line && (
                  <p key={line} className="break-words text-[11px] text-muted-foreground">
                    {line}
                  </p>
                ),
            )}
          </div>
          <ActionMenu
            label="File options"
            width={220}
            trigger={<MoreHorizontal className="size-3.5" aria-hidden />}
            triggerTitle="File options"
            triggerClassName="flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent touch:size-10"
            items={[
              {
                id: 'open',
                label: 'Open another file…',
                icon: <FileUp className="size-4" />,
                disabled: busy,
                onSelect: choose,
              },
              file.file?.local && {
                id: 'example',
                label: 'Show synthetic example',
                icon: <Sparkles className="size-4" />,
                disabled: busy,
                onSelect: onExample,
              },
              {
                id: 'download',
                label: 'Download example',
                icon: <Download className="size-4" />,
                onSelect: onDownload,
              },
              { id: 'guide', label: 'File format', icon: <Info className="size-4" />, onSelect: onGuide },
              { type: 'separator', id: 'line' },
              {
                id: 'close',
                label: file.file?.local ? 'Close file' : 'Close example',
                icon: <FolderX className="size-4" />,
                onSelect: onClose,
              },
            ]}
          />
        </div>
      ) : (
        <>
          <p className="leading-4 text-muted-foreground">{about}</p>
          <div className="flex flex-wrap gap-1.5">
            <Button size="field" touchSize="default" className={ACTION} disabled={busy} onClick={choose}>
              <FileUp aria-hidden />
              Open file…
            </Button>
            <Button
              size="field"
              variant="outline"
              touchSize="default"
              className={ACTION}
              disabled={busy}
              onClick={onExample}
            >
              Show synthetic example
            </Button>
          </div>
          <TextButton onClick={onGuide}>File format</TextButton>
        </>
      )}
      {busy && <InlineAlert loading>Reading…</InlineAlert>}
      {error && (
        <InlineAlert tone="error">
          <span className="break-words">
            {error}
            {file.file && ' The open file was kept.'}
          </span>{' '}
          <TextButton onClick={file.dismiss}>Dismiss</TextButton>
        </InlineAlert>
      )}
    </div>
  )
}

const SPOTS = (cloud: Cloud): Record<Spot, string> => ({
  map: cloud.crs ? 'Map coordinates · EPSG:' + cloud.crs : 'Coordinates of the point file',
  plot: 'Metres from the plot’s corner',
  centre: 'Middle of the plot',
})
const DATUMS: Record<Datum, string> = {
  height: 'Heights as given',
  elevation: 'Elevations',
  ground: 'Lowest point on the ground',
}

function position(cloud: Cloud, placement: Placement) {
  const { spot, matched, away } = placement
  if (spot === 'centre')
    return matched
      ? 'Drawn in the middle of the plot, as you chose. This is not where its coordinates put it.'
      : 'Position unknown. This file does not match the plot’s coordinates, so it is drawn in the middle. It does not line up with the returns.'
  const where =
    spot === 'map'
      ? 'Placed by its own coordinates' + (cloud.crs ? ', read as EPSG:' + cloud.crs : '')
      : 'Its coordinates are read as metres from the plot’s corner'
  return where + '. The alignment is not checked.' + (away ? ' It is ' + num(away, 1) + ' m outside the plot.' : '')
}
function vertical(cloud: Cloud, { datum, lowered }: Placement) {
  if (datum === 'ground') return 'Its lowest point rests on the ground.'
  if (datum === 'height') return ''
  return cloud.local && !cloud.local.normalized
    ? 'Z is read as elevation, like the point file.'
    : 'Z is read as elevation and lowered by ' + num(lowered, 1) + ' m, the ground at its middle. Slope is not removed.'
}

/** Says plainly how the file was put on the plot, and lets a person who knows its frame change it. */
export function PlacementNote({
  c,
  synthetic,
  placement,
  onChange,
  onLook,
}: {
  c: SceneController
  synthetic: boolean
  placement: Placement
  onChange: (choice: PlacementChoice) => void
  /** Turn the camera to the layer. */
  onLook?: () => void
}) {
  const { cloud } = c
  const names = SPOTS(cloud)
  // Crowns usually hide what stands under them, so taking the returns away is one press.
  const look = (
    <span className="flex flex-wrap gap-x-3">
      {onLook && <TextButton onClick={onLook}>Zoom to it</TextButton>}
      <TextButton onClick={() => c.toggleLayer('points')}>{c.pointsShown ? 'Hide points' : 'Show points'}</TextButton>
    </span>
  )
  if (synthetic)
    return (
      <InlineAlert tone="warning">
        Invented data in the middle of the plot. It describes nothing measured here. {look}
      </InlineAlert>
    )
  return (
    <div className="space-y-1.5">
      <InlineAlert tone={placement.spot === 'centre' ? 'warning' : 'info'}>
        {position(cloud, placement)} {vertical(cloud, placement)} {look}
      </InlineAlert>
      <details>
        <summary className="cursor-pointer py-0.5 font-medium">Change position</summary>
        <div className="space-y-1.5 pt-1">
          <StyledSelect
            aria-label="Position on the plot"
            className={SELECT + ' w-full'}
            value={placement.spot}
            onChange={(e) => onChange({ spot: e.target.value as Spot, datum: undefined })}
          >
            {placement.spots.map((spot) => (
              <option key={spot} value={spot}>
                {names[spot]}
              </option>
            ))}
          </StyledSelect>
          <StyledSelect
            aria-label="Height on the plot"
            className={SELECT + ' w-full'}
            value={placement.datum}
            onChange={(e) => onChange({ spot: placement.spot, datum: e.target.value as Datum })}
          >
            {placement.datums.map((datum) => (
              <option key={datum} value={datum}>
                {DATUMS[datum]}
              </option>
            ))}
          </StyledSelect>
        </div>
      </details>
    </div>
  )
}

/** The card of a picked item, where the card of a picked return goes. */
export function PickedCard({
  label,
  title,
  synthetic,
  closeLabel,
  onClose,
  children,
}: {
  label: string
  title: ReactNode
  synthetic: boolean
  closeLabel: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <section
      aria-label={label}
      className="pointer-events-auto absolute bottom-2.5 left-2.5 right-2.5 z-10 mb-[var(--scene-credits,0px)] max-h-[56%] space-y-2 overflow-auto overscroll-contain rounded-lg border bg-background/95 p-3 text-xs text-foreground shadow-xl sm:bottom-4 sm:left-auto sm:right-4 sm:max-h-[68%] sm:w-[290px]"
    >
      <div className="flex items-start gap-1.5">
        <h3 className="mr-auto min-w-0 break-words font-semibold" role="status">
          {title}
        </h3>
        {synthetic && (
          <Badge tone="warning" size="sm" className="shrink-0">
            Synthetic example
          </Badge>
        )}
        <Button size="icon-xs" variant="ghost" aria-label={closeLabel} onClick={onClose}>
          <X />
        </Button>
      </div>
      {children}
    </section>
  )
}

/** An item picked from a row takes the card from whatever was picked in the scene before. */
export function takeCard(c: SceneController, extras: SceneExtras) {
  extras.pick(null)
  c.clearPick()
  c.setRuler(null)
}

/** Frame part of a layer. The fixed views are orthographic, so a perspective camera gives way as it does there. */
export function zoomTo(c: SceneController, extras: SceneExtras, box: Bounds) {
  const canvas = document.querySelector('.lidar-stage canvas')
  c.patch({ projection: 'orthographic' })
  const camera = c.camera.elevation > 0 ? c.camera : HOME
  c.setCamera(canvas ? lookAt(camera, extras.fit(c.bounds), box, canvas.clientWidth, canvas.clientHeight) : HOME)
}
