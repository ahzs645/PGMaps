/**
 * The ground under the lens as a block a person can turn, light, stand on and save. Everything it
 * shows comes in through its props, so any page can use it; it fills the box it is given.
 *
 * Adapted from LiDAR Lens (MIT, © 2026 Tim Daw), see NOTICE-LIDAR-LENS.md: what the view offers.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Box, Download, Footprints, Glasses, Loader2, RotateCcw, Sun } from 'lucide-react'
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { groundWindowCell } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { groundBlock, GROUND_BLOCK_VERTICES, type GroundBlockShape } from '@pgmaps/geo-toolkit/terrain/ground-block'
import { Button } from '@/components/ui/button'
import { CopyImageButton } from '@/components/ui/copy-image-button'
import { SelectField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadBlob } from '@/lib/download'
import { fileBaseName } from '@/lib/model3d/model'
import { writeModel } from '@/lib/model3d/writeModel'
import { cn } from '@/lib/utils'
import { groundBlockModel, groundBlockPrint, printScalesFor, printWidthMm } from './groundBlockModel'
import type { BlockSurface, GroundBlockScene } from './groundBlockScene'

/** A picture of the whole window, north up, at any size. */
export type GroundDrape = ImageData | HTMLCanvasElement | HTMLImageElement | ImageBitmap

export interface GroundSun {
  /** Degrees clockwise from north. */
  azimuth: number
  /** Degrees above the horizon. */
  altitude: number
}

export interface GroundBlockViewProps {
  window: GroundWindow
  /** Draped on the ground. Pass a new object when the picture changes. */
  drape?: GroundDrape | null
  /** The surface to open on (default the drape as it is, or plain clay without one). */
  surface?: BlockSurface
  /** Where the light comes from. The controls start here, and follow when it changes. */
  sun?: GroundSun
  /** Called as a person moves the light, so a page can move its own with it. */
  onSunChange?: (sun: GroundSun) => void
  /** Heights × this to start with (default 1). */
  exaggeration?: number
  onExaggerationChange?: (exaggeration: number) => void
  shape?: GroundBlockShape
  /** Open standing here, looking across the block, and stand here again when it changes. */
  standAt?: { lng: number; lat: number } | null
  /** Names the saved files, and the block for a screen reader. */
  name?: string
  /** Whose elevations and picture these are, in plain text: printed in every saved file and picture. */
  attribution?: string
  /** Most vertices on the top (default 80,000 on a touch screen, 200,000 elsewhere). */
  maxVertices?: number
  className?: string
}

const DEFAULT_SUN: GroundSun = { azimuth: 315, altitude: 35 }
const MAX_EXAGGERATION = 10

const coarsePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

/** A value the controls own that starts from, and follows, a prop. */
function useFollowed<T extends number | string>(prop: T) {
  const [value, setValue] = useState(prop)
  const [followed, setFollowed] = useState(prop)
  if (followed !== prop) {
    setFollowed(prop)
    setValue(prop)
  }
  return [followed === prop ? value : prop, setValue] as const
}

/** The drape on a canvas, over grey where it has nothing (three.js, the glTF and the picture all read this one). */
function drapeCanvas(drape: GroundDrape): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = drape.width
  canvas.height = drape.height
  const context = canvas.getContext('2d')!
  if (drape instanceof ImageData) context.putImageData(drape, 0, 0)
  else context.drawImage(drape, 0, 0)
  context.globalCompositeOperation = 'destination-over'
  context.fillStyle = '#9a9a9a'
  context.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

const encoded = (canvas: HTMLCanvasElement, mime: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('The picture could not be made.'))), mime, quality),
  )

type Status = 'loading' | 'ready' | 'no-ground' | 'no-webgl' | 'lost'
const MESSAGES: Record<Exclude<Status, 'ready'>, string> = {
  loading: 'Lifting out the ground…',
  'no-ground': 'There are no elevations here to lift out.',
  'no-webgl':
    'The 3D view needs WebGL 2, which this browser or device does not offer. The files below can still be saved.',
  lost: 'The browser has paused the 3D view to free memory. Close other tabs or maps and it may come back.',
}

type SaveKind = 'glb' | 'obj' | 'stl' | 'png'

export function GroundBlockView({
  window: ground,
  drape = null,
  surface: surfaceProp,
  sun = DEFAULT_SUN,
  onSunChange,
  exaggeration: exaggerationProp = 1,
  onExaggerationChange,
  shape: shapeProp = 'round',
  standAt = null,
  name = 'Ground block',
  attribution,
  maxVertices,
  className,
}: GroundBlockViewProps) {
  const host = useRef<HTMLDivElement>(null)
  const needle = useRef<SVGSVGElement>(null)
  const scene = useRef<GroundBlockScene | null>(null)
  const [touch] = useState(coarsePointer)
  const budget = maxVertices ?? (touch ? GROUND_BLOCK_VERTICES.phone : GROUND_BLOCK_VERTICES.desktop)

  const [azimuth, setAzimuth] = useFollowed(sun.azimuth)
  const [altitude, setAltitude] = useFollowed(sun.altitude)
  const [exaggeration, setExaggeration] = useFollowed(exaggerationProp)
  const [shape, setShape] = useFollowed<GroundBlockShape>(shapeProp)
  const [chosenSurface, setSurface] = useFollowed<BlockSurface>(surfaceProp ?? 'picture')
  const surface: BlockSurface = drape ? chosenSurface : 'plain'
  // Shadows cost a phone's battery and frame rate; there they wait to be asked for.
  const [shadows, setShadows] = useState(!touch)
  const [anaglyph, setAnaglyph] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [standing, setStanding] = useState(false)
  // Which scene is up: an effect that depends on it runs again for a new one.
  const [mounted, setMounted] = useState(0)
  const [failure, setFailure] = useState<'no-webgl' | 'lost' | null>(null)
  const [saving, setSaving] = useState<SaveKind | null>(null)
  const [saveError, setSaveError] = useState('')

  const block = useMemo(() => groundBlock(ground, { shape, maxVertices: budget }), [ground, shape, budget])
  const picture = useMemo(() => (drape ? drapeCanvas(drape) : null), [drape])
  const status: Status = !block ? 'no-ground' : (failure ?? (mounted ? 'ready' : 'loading'))

  useEffect(() => {
    let stopped = false
    let made: GroundBlockScene | null = null
    // three.js is large and only this view needs it.
    import('./groundBlockScene').then(
      ({ createGroundBlockScene }) => {
        if (stopped || !host.current) return
        try {
          made = createGroundBlockScene(host.current, {
            label:
              '3D block of ground. Drag or use the arrow keys to turn it, Shift and the arrow keys to move it, ' +
              'plus and minus to zoom, N to face north and Home to start again.',
            shadowSize: touch ? 1024 : 4096,
            onHeading: (degrees) => {
              if (needle.current) needle.current.style.transform = `rotate(${-degrees}deg)`
            },
            onStand: (value) => {
              setStanding(value)
              if (value) setChoosing(false)
            },
            onLost: (lost) => setFailure(lost ? 'lost' : null),
          })
        } catch (error) {
          console.warn('The 3D view could not start', error)
          setFailure('no-webgl')
          return
        }
        scene.current = made
        setFailure(null)
        setMounted((n) => n + 1)
      },
      (error: unknown) => {
        console.warn('The 3D view could not be loaded', error)
        if (!stopped) setFailure('no-webgl')
      },
    )
    return () => {
      stopped = true
      scene.current = null
      made?.dispose()
      setMounted(0)
      setStanding(false)
    }
  }, [touch])

  // In this order: the opening view is fitted to the block at the height it is drawn.
  useEffect(() => {
    if (mounted) scene.current?.setDrape(picture)
  }, [mounted, picture])
  useEffect(() => {
    if (mounted) scene.current?.setLook({ surface, exaggeration, sun: { azimuth, altitude }, shadows, anaglyph })
  }, [mounted, surface, exaggeration, azimuth, altitude, shadows, anaglyph])
  useEffect(() => {
    if (mounted && block) scene.current?.setBlock(block)
  }, [mounted, block])
  useEffect(() => {
    if (mounted) scene.current?.setChoosing(choosing)
  }, [mounted, choosing])
  const standLng = standAt?.lng,
    standLat = standAt?.lat
  useEffect(() => {
    if (!mounted || !block || standLng === undefined || standLat === undefined) return
    const [col, row] = groundWindowCell(ground, standLng, standLat)
    const [middleCol, middleRow] = ground.centerCell
    scene.current?.standAt((col - middleCol) * ground.cellSizeMeters, (middleRow - row) * ground.cellSizeMeters)
  }, [mounted, block, ground, standLng, standLat])

  const moveSun = (next: GroundSun) => {
    setAzimuth(next.azimuth)
    setAltitude(next.altitude)
    onSunChange?.(next)
  }
  const stretch = (next: number) => {
    setExaggeration(next)
    onExaggerationChange?.(next)
  }

  /** The picture on screen with its background and credit, as PNG. */
  const png = useCallback((): Promise<Blob> => {
    const view = scene.current
    if (!view || !host.current) return Promise.reject(Error('There is no picture to save yet.'))
    const { width, height } = view.size()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')!
    context.fillStyle = getComputedStyle(host.current).backgroundColor
    context.fillRect(0, 0, width, height)
    view.copyTo(context)
    if (attribution) {
      const size = Math.max(11, Math.round((12 * width) / host.current.clientWidth))
      context.font = `${size}px sans-serif`
      const measured = context.measureText(attribution).width
      const room = width - 2 * size
      const wide = Math.min(room, measured)
      context.fillStyle = 'rgba(255, 255, 255, 0.8)'
      context.fillRect(0, height - 1.8 * size, wide + 1.2 * size, 1.8 * size)
      context.fillStyle = '#222'
      context.fillText(attribution, 0.6 * size, height - 0.6 * size, room)
    }
    return encoded(canvas, 'image/png')
  }, [attribution])

  const width = 2 * (block?.radiusMeters ?? 0)
  const scales = useMemo(() => (width ? printScalesFor(width) : []), [width])
  const [chosenScale, setPrintScale] = useState<number | null>(null)
  const printScale = chosenScale !== null && scales.includes(chosenScale) ? chosenScale : scales[0]

  const build = async (kind: SaveKind): Promise<{ blob: Blob; filename: string } | null> => {
    const base = fileBaseName(name)
    if (kind === 'png') return { blob: await png(), filename: `${base}.png` }
    const options = { name, attribution, shape, exaggeration, maxVertices: budget }
    if (kind === 'stl') {
      const file = groundBlockPrint(ground, { ...options, printScale })?.file.files[0]
      return file ? { blob: new Blob([file.bytes as BlobPart], { type: file.mime }), filename: file.name } : null
    }
    // A photograph-sized drape is a tenth of the size as JPEG, and no worse to look at.
    const mime = picture && picture.width * picture.height > 2_000_000 ? 'image/jpeg' : 'image/png'
    const shown = kind === 'glb' && surface !== 'plain' ? picture : null
    const image = shown && new Uint8Array(await (await encoded(shown, mime, 0.92)).arrayBuffer())
    const made = groundBlockModel(ground, {
      ...options,
      ...(image ? { drape: { image, mime, unlit: surface === 'picture' } } : {}),
    })
    if (!made) return null
    const { files } = writeModel(made.model, kind, base)
    if (kind === 'glb')
      return { blob: new Blob([files[0].bytes as BlobPart], { type: files[0].mime }), filename: files[0].name }
    // The .obj names its .mtl by file name, so the two travel in one archive.
    const { zipSync } = await import('fflate')
    const zipped = zipSync(Object.fromEntries(files.map((file) => [file.name, file.bytes])), { level: 6 })
    return { blob: new Blob([zipped as BlobPart], { type: 'application/zip' }), filename: `${base}-obj.zip` }
  }
  const save = async (kind: SaveKind) => {
    setSaving(kind)
    setSaveError('')
    try {
      // A frame first, so the button reads as working before a large file holds the page.
      await new Promise((resolve) => setTimeout(resolve, 30))
      const file = await build(kind)
      if (file) downloadBlob(file.blob, file.filename)
      else setSaveError('There is no ground here to save.')
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The file could not be made.')
    } finally {
      setSaving(null)
    }
  }
  const saveButton = (kind: SaveKind, label: string, size: 'xs' | 'field' = 'xs') => (
    <Button
      type="button"
      size={size}
      touchSize="default"
      variant="outline"
      disabled={saving !== null || !block || (kind === 'png' && status !== 'ready')}
      aria-busy={saving === kind}
      onClick={() => void save(kind)}
    >
      {saving === kind ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
      {label}
    </Button>
  )

  const ready = status === 'ready'
  const lit = surface !== 'picture'
  const metres = (value: number) => value.toLocaleString('en-CA', { maximumFractionDigits: value < 20 ? 1 : 0 })
  return (
    <section aria-label={name} className={cn('flex h-full min-h-0 flex-col overflow-y-auto bg-background', className)}>
      <div className="relative min-h-72 flex-1 bg-muted">
        <div ref={host} className="absolute inset-0 bg-muted" />
        {!ready && (
          <div role="status" className="absolute inset-0 flex items-center justify-center p-6">
            <p className="flex max-w-sm items-center gap-2 rounded-lg border bg-popover px-4 py-3 text-sm text-popover-foreground shadow-md">
              {status === 'loading' && <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />}
              {MESSAGES[status as Exclude<Status, 'ready'>]}
            </p>
          </div>
        )}
        {ready && (
          <>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Face north"
              title="Face north (N)"
              className="absolute right-2 top-2 rounded-full bg-background/90 shadow-sm [&_svg]:size-6"
              onClick={() => scene.current?.faceNorth()}
            >
              <svg ref={needle} viewBox="0 0 24 24" className="size-6" aria-hidden="true">
                <path d="M12 2l4 10H8z" className="fill-red-600" />
                <path d="M12 22l4-10H8z" className="fill-muted-foreground" />
              </svg>
            </Button>
            {(choosing || standing) && (
              <p
                role="status"
                className="pointer-events-none absolute left-2 top-2 max-w-[calc(100%-4.5rem)] rounded-md bg-background/90 px-2 py-1 text-xs shadow-sm"
              >
                {standing
                  ? 'At eye height, heights true to the ground. Drag to look round. The ground ends at the block’s edge.'
                  : 'Click or tap the ground to stand there.'}
              </p>
            )}
          </>
        )}
      </div>

      <div className="grid shrink-0 gap-x-6 gap-y-3 border-t p-3 md:grid-cols-3">
        <div className="flex flex-col gap-2">
          {drape && (
            <SegmentedControl
              label="Surface"
              value={surface}
              onChange={setSurface}
              options={[
                { value: 'picture', label: 'Picture' },
                { value: 'lit', label: 'Picture in sun' },
                { value: 'plain', label: 'Bare' },
              ]}
            />
          )}
          <SegmentedControl
            label="Cut"
            value={shape}
            onChange={setShape}
            options={[
              { value: 'round', label: 'Round' },
              { value: 'square', label: 'Square' },
            ]}
          />
          <div className="grid grid-cols-3 gap-1">
            <ToggleRow
              layout="tile"
              icon={Footprints}
              label={standing ? 'Leave' : 'Stand here'}
              active={standing || choosing}
              disabled={!ready}
              onClick={() => (standing ? scene.current?.leave() : setChoosing(!choosing))}
            />
            <ToggleRow
              layout="tile"
              icon={Glasses}
              label="Red-cyan"
              title="For red-cyan 3D glasses, red over the left eye"
              active={anaglyph}
              disabled={!ready}
              onClick={() => setAnaglyph(!anaglyph)}
            />
            <ToggleRow
              layout="tile"
              icon={RotateCcw}
              label="Reset view"
              active={false}
              disabled={!ready}
              onClick={() => scene.current?.reset()}
            />
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <Level
            label="Height"
            shown={standing ? '1×' : `${exaggeration}×`}
            value={exaggeration}
            min={0.5}
            max={MAX_EXAGGERATION}
            step={0.5}
            disabled={standing}
            onChange={stretch}
          />
          <Level
            label="Sun from"
            shown={`${Math.round(azimuth)}°`}
            value={azimuth}
            min={0}
            max={360}
            step={1}
            disabled={!lit}
            onChange={(value) => moveSun({ azimuth: value, altitude })}
          />
          <Level
            label="Sun height"
            shown={`${Math.round(altitude)}°`}
            value={altitude}
            min={1}
            max={90}
            step={1}
            disabled={!lit}
            onChange={(value) => moveSun({ azimuth, altitude: value })}
          />
          <ToggleRow
            layout="tile"
            icon={Sun}
            label="Cast shadows"
            active={shadows && lit}
            disabled={!lit}
            title={lit ? undefined : 'The picture as it is has no sun on it'}
            onClick={() => setShadows(!shadows)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {saveButton('png', 'Picture')}
            <CopyImageButton png={png} touchSize="default" disabled={!ready} />
            {saveButton('glb', '3D model (.glb)')}
            {saveButton('obj', 'OBJ (.zip)')}
          </div>
          <div className="flex flex-wrap items-end gap-1.5">
            {printScale !== undefined && (
              <SelectField
                label="3D print scale"
                value={String(printScale)}
                onValueChange={(value) => setPrintScale(Number(value))}
              >
                {scales.map((scale) => (
                  <option key={scale} value={scale}>
                    {`1:${scale.toLocaleString('en-CA')} (${Math.round(printWidthMm(width, scale))} mm wide)`}
                  </option>
                ))}
              </SelectField>
            )}
            {saveButton('stl', '3D print (.stl)', 'field')}
          </div>
          {saveError && (
            <p role="alert" className="text-xs text-danger">
              {saveError}
            </p>
          )}
          {block && (
            <p className="flex items-start gap-1.5 text-2xs text-muted-foreground">
              <Box className="mt-px size-3 shrink-0" aria-hidden="true" />
              <span>
                {`${metres(width)} m across, ${metres(block.maxElevation - block.minElevation)} m of relief, a point every ${block.stepMeters.toFixed(2)} m.`}
                {block.filledShare >= 0.001 &&
                  ` ${Math.max(0.1, 100 * block.filledShare).toFixed(1)}% had no elevation and was filled in from round it.`}
                {attribution && ` ${attribution}`}
              </span>
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

function Level({
  label,
  shown,
  value,
  onChange,
  ...range
}: {
  label: string
  shown: ReactNode
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step: number
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="grid grid-cols-[5rem_1fr_3.5rem] items-center gap-2 text-xs">
      <span id={id} className="text-muted-foreground">
        {label}
      </span>
      <Slider aria-labelledby={id} value={[value]} onValueChange={([next]) => onChange(next)} {...range} />
      <span className="text-right tabular-nums">{shown}</span>
    </div>
  )
}
