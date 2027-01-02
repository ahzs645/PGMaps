import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Download, RotateCw, Settings2 } from 'lucide-react'
import { layoutStreetBands } from '@pgmaps/geo-toolkit/planning'
import { toCsv } from '@pgmaps/geo-toolkit/export'
import { captureChartSvg, rasterizeChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadBlob, downloadText } from '@/lib/download'
import { cm, distance, isTrafficLane, zones } from './profile'
import { streetDxf } from './drawing'
import { streetModel, streetObj } from './model'
import {
  axonometricStyles,
  corners,
  eyePosition,
  observers,
  type AxonometricStyle,
  type Observer,
  type Projection,
} from './projection'
import { Scene } from './Scene'
import { Section } from './Section'
import { PrintSheet } from './PrintSheet'
import { DrawingZoom, ZoomControls } from './Zoom'
import { ZoneStrip } from './Strip'
import type { StreetEditor } from './history'
import './Canvas.css'

const views = { section: 'Section', plan: 'Plan', axonometric: 'Axonometric', perspective: 'Eye level' } as const
type View = 'section' | Projection

// The full name also remains in the SVG accessibility label on narrow exports.
function exportTitle(name: string, width: number) {
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return name
  context.font = '600 14px sans-serif'
  if (context.measureText(name).width <= width - 24) return name
  const letters = Array.from(name)
  while (letters.length && context.measureText(letters.join('') + '…').width > width - 24) letters.pop()
  return letters.join('') + '…'
}

export function StreetCanvas({ editor }: { editor: StreetEditor }) {
  const { profile, selected, select, edit } = editor
  const { bands, width, length, name } = profile
  const [view, setView] = useState<View>('section')
  const [people, setPeople] = useState(true)
  const [atCut, setAtCut] = useState(false)
  const [mono, setMono] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [fraction, setFraction] = useState(0.5)
  const [corner, setCorner] = useState(0)
  const [axonometric, setAxonometric] = useState<AxonometricStyle>('trimetric')
  const [observer, setObserver] = useState<Observer>('pedestrian')
  const [error, setError] = useState('')
  const [printing, setPrinting] = useState(false)
  const drawing = useRef<HTMLDivElement>(null)
  const [aspect, setAspect] = useState(0.6)
  useEffect(() => {
    if (!drawing.current) return
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setAspect(height / width)
    })
    resize.observe(drawing.current)
    return () => resize.disconnect()
  }, [])
  const grayscale = useId()
  const station = cm(fraction * length)
  const model = useMemo(() => streetModel(profile, people), [profile, people])
  const hasTraffic = bands.some((b) => isTrafficLane(b.kind))
  const { width: used, positions } = layoutStreetBands(bands, width)
  const eyeOptions = (Object.keys(observers) as Observer[]).map((value) => ({
    value,
    label: observers[value].label,
    disabled: !eyePosition(profile, value, selected),
  }))
  const eye = eyePosition(profile, observer, selected) ? observer : eyeOptions.find((v) => !v.disabled)?.value
  const noEye = view === 'perspective' && !eye
  const printable = view === 'section' || view === 'plan'

  async function save(format: 'svg' | 'png' | 'obj' | 'csv' | 'dxf') {
    setError('')
    try {
      if (format === 'obj') return downloadText(streetObj(model), 'street.obj', 'model/obj')
      if (format === 'dxf') {
        if (printable) downloadText(streetDxf(profile, view, station), `street-${view}.dxf`, 'image/vnd.dxf')
        return
      }
      if (format === 'csv') {
        const rows = bands.map((b, i) => ({
          zone: i + 1,
          type: zones[b.kind].label,
          width_m: b.width,
          left_m: cm(positions[i].start),
          right_m: cm(positions[i].end),
          level_m: b.level,
          direction: zones[b.kind].directed ? (b.direction === 1 ? 'Forward' : 'Reverse') : '',
          locked: b.locked,
        }))
        return downloadText(
          toCsv(['zone', 'type', 'width_m', 'left_m', 'right_m', 'level_m', 'direction', 'locked'], rows),
          'street-widths.csv',
          'text/csv;charset=utf-8',
        )
      }
      if (!drawing.current) return
      const detail =
        view === 'axonometric'
          ? `${axonometricStyles[axonometric].label} · ${corners[corner]}`
          : view === 'perspective' && eye
            ? observers[eye].label
            : `${views[view]} · Cut at ${distance(station)}`
      const pageWidth = drawing.current.clientWidth
      const snapshot = captureChartSvg(drawing.current, {
        title: exportTitle(name, pageWidth),
        subtitle:
          pageWidth < 510
            ? printable
              ? `${detail} · ${distance(used)} × ${distance(length)}`
              : `${detail} · Not to scale`
            : `${detail} · ${distance(used)} occupied · ${distance(width)} right-of-way · ${distance(length)} long${printable ? '' : ' · Not to scale'}`,
      })
      downloadBlob(
        format === 'png' ? await rasterizeChart(snapshot, 'image/png') : snapshot.blob,
        `street-${view}.${format}`,
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this street.')
    }
  }

  return (
    <div className="street-stage absolute inset-x-0 overflow-auto bg-muted/60" data-street-pane="">
      <div className="street-layout relative flex h-full min-h-0 flex-col gap-2 p-2 md:gap-4 md:p-4 md:pt-2.5">
        <div className="street-tools flex flex-wrap items-center justify-center gap-2">
          <SegmentedControl<View>
            label="Street view"
            size="sm"
            fullWidth={false}
            options={(Object.keys(views) as View[]).map((value) => ({ value, label: views[value] }))}
            value={view}
            onChange={(next) => {
              setView(next)
              setZoom(1)
            }}
            className="border bg-background shadow-sm"
          />
          <div className="flex items-center gap-1">
            <ActionMenu
              label="Street display options"
              triggerClassName="rounded-md border bg-background p-2 shadow-sm"
              trigger={<Settings2 className="size-4" aria-hidden="true" />}
              items={[
                { id: 'people', label: 'People and cyclists', checked: people, onSelect: () => setPeople(!people) },
                ...(view === 'section'
                  ? [
                      {
                        id: 'cut',
                        label: 'Only objects at section cut',
                        checked: atCut,
                        onSelect: () => setAtCut(!atCut),
                      },
                    ]
                  : []),
                {
                  id: 'crosswalk',
                  label: 'Crosswalk',
                  checked: hasTraffic && profile.crosswalk,
                  disabled: !hasTraffic,
                  onSelect: () => edit({ crosswalk: !profile.crosswalk }),
                },
                { id: 'mono', label: 'Monochrome', checked: mono, onSelect: () => setMono(!mono) },
              ]}
            />
            <ActionMenu
              label="Export street drawing"
              triggerClassName="rounded-md border bg-background p-2 shadow-sm"
              trigger={<Download className="size-4" aria-hidden="true" />}
              items={[
                { id: 'svg', label: 'SVG drawing', disabled: noEye || !bands.length, onSelect: () => void save('svg') },
                { id: 'png', label: 'PNG image', disabled: noEye || !bands.length, onSelect: () => void save('png') },
                ...(printable
                  ? [
                      {
                        id: 'print',
                        label: 'Print to scale',
                        disabled: !bands.length,
                        onSelect: () => setPrinting(true),
                      },
                      {
                        id: 'dxf',
                        label: `DXF ${view}`,
                        disabled: !bands.length,
                        onSelect: () => void save('dxf'),
                      },
                    ]
                  : []),
                { id: 'obj', label: 'OBJ surface model', disabled: !bands.length, onSelect: () => void save('obj') },
                { id: 'csv', label: 'CSV zone widths', disabled: !bands.length, onSelect: () => void save('csv') },
              ]}
            />
          </div>
          {error && (
            <div className="w-full">
              <InlineAlert tone="error">{error}</InlineAlert>
            </div>
          )}
        </div>
        <div className="street-paper flex min-h-[210px] flex-1 flex-col overflow-hidden rounded-xl border bg-[#faf9f3] text-[#263f48] shadow-sm">
          <div className="street-heading flex items-center justify-between gap-2 px-3 pt-3 md:px-5 md:pt-5">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold md:text-lg">{name}</h2>
              <span className="block truncate text-xs tabular-nums">
                {distance(used)} × {distance(length)}{' '}
                {view === 'section' && (atCut ? '· Objects at cut' : '· Typical section')}
              </span>
            </div>
            {!!bands.length && !noEye && <ZoomControls zoom={zoom} onChange={setZoom} />}
          </div>
          <div className="street-drawing min-h-0 flex-1 p-2 md:p-4" ref={drawing}>
            {!bands.length ? (
              <InlineAlert>Add the first zone to start this street.</InlineAlert>
            ) : noEye ? (
              <InlineAlert>Add a sidewalk, travel lane or cycle track to try a street-level view.</InlineAlert>
            ) : (
              <svg
                width="100%"
                height="100%"
                role="img"
                aria-label={`Street ${views[view].toLowerCase()}: ${name}`}
                data-street-drawing={view}
                data-street-width={cm(used)}
              >
                <defs>
                  <filter id={grayscale}>
                    <feColorMatrix type="saturate" values="0" />
                  </filter>
                </defs>
                {/* Keep the dimension ink legible if forced colors make the host canvas black. */}
                <rect width="100%" height="100%" fill="#faf9f3" />
                <DrawingZoom zoom={zoom} key={view + '-' + zoom}>
                  <g filter={mono ? `url(#${grayscale})` : undefined}>
                    {view === 'section' ? (
                      <Section
                        aspect={aspect}
                        profile={profile}
                        selected={selected}
                        select={select}
                        station={station}
                        people={people}
                        model={model}
                        atCut={atCut}
                      />
                    ) : (
                      <Scene
                        view={view}
                        profile={profile}
                        selected={selected}
                        select={select}
                        model={model}
                        station={station}
                        corner={corner}
                        axonometric={axonometric}
                        observer={eye ?? observer}
                      />
                    )}
                  </g>
                </DrawingZoom>
              </svg>
            )}
          </div>
        </div>
        <div className="street-controls mx-auto flex w-full max-w-4xl min-w-0 flex-col items-center gap-2">
          {(view === 'section' || view === 'plan') && (
            <NumericRangeField
              label="Section cut"
              layout="inline"
              min={0}
              max={100}
              step={1}
              value={Math.round(fraction * 100)}
              onChange={(n) => setFraction(n / 100)}
              display={distance(station)}
              className="street-range w-full max-w-md"
            />
          )}
          {view === 'axonometric' && (
            <div className="flex items-center gap-2">
              <SelectField
                label="Axonometric projection"
                aria-label="Axonometric projection"
                hideLabel
                value={axonometric}
                onChange={(event) => setAxonometric(event.target.value as AxonometricStyle)}
              >
                {Object.entries(axonometricStyles).map(([key, style]) => (
                  <option key={key} value={key}>
                    {style.label}
                  </option>
                ))}
              </SelectField>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCorner((corner + 1) % 4)}
                aria-label="Rotate street drawing"
              >
                <RotateCw />
                {corners[corner]}
              </Button>
            </div>
          )}
          {view === 'perspective' && eye && (
            <SegmentedControl<Observer>
              label="Eye level position"
              fullWidth={false}
              size="sm"
              options={eyeOptions}
              value={eye}
              onChange={setObserver}
            />
          )}
          <div className="w-full min-w-0">
            <ZoneStrip {...editor} />
          </div>
        </div>
      </div>
      {printing && printable && (
        <PrintSheet
          view={view}
          profile={profile}
          model={model}
          people={people}
          station={station}
          atCut={atCut}
          onClose={() => setPrinting(false)}
        />
      )}
    </div>
  )
}
