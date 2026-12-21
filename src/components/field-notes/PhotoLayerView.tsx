import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import {
  emptyPhotoEdits,
  maxPhotoStyles,
  photoHits,
  type PhotoSelection,
  type PhotoSheet,
  type PhotoEdits,
} from '@/lib/fieldNotes/photoSheet'
import { canFill, styleFor, stylePhoto, type PhotoTarget } from '@/lib/fieldNotes/photoStyles'
import { palette, photoTools, maxStrokes, type Tool } from '@/lib/fieldNotes/markup'
import { InkControls, useInkEdit } from './InkEdit'
import { PhotoInkOverlay } from './PhotoMarkup'
import { paintPhotoLayers, paintSelection, exportPhoto, type PhotoOutput, type PhotoSave } from './photoRendering'

const panels = ['Layers', 'Style', 'Markup', 'Export'] as const
type Panel = (typeof panels)[number]
const outputs: [PhotoOutput, string][] = [
  ['view', 'Current view · PNG'],
  ['full', 'Full photo · PNG'],
  ['overlay', 'Transparent overlay · PNG'],
  ['editable', 'Editable layers · JSON'],
]
const row = { display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' } as const
const grid = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(142px,48%),1fr))',
  gap: 5,
} as const
const button = (on = false) =>
  ({
    padding: '6px 9px',
    font: 'inherit',
    fontSize: 13,
    fontWeight: 550,
    borderRadius: 9,
    minHeight: 38,
    border: '1px solid ' + (on ? '#1a6767' : '#899aa750'),
    background: on ? '#165d5b' : '#8296a11a',
    color: on ? 'white' : 'inherit',
    cursor: 'pointer',
  }) as const
/** Web fields use the app's toolkit. The phone delegates these pickers to its bundled web view. */
export type PhotoFields = {
  Select: ComponentType<{
    'aria-label': string
    value: string | number
    onValueChange: (value: string) => void
    children: ReactNode
  }>
  Colour: ComponentType<{ value: string; change: (value: string) => void }>
}
function Colours({
  color,
  change,
  Colour,
}: {
  color: string
  change: (color: string) => void
  Colour: PhotoFields['Colour']
}) {
  return (
    <div style={row}>
      {palette.map((p) => (
        <button
          type="button"
          key={p.value}
          aria-label={p.label}
          title={p.label}
          aria-pressed={color === p.value}
          onClick={() => change(p.value)}
          style={{
            ...button(),
            display: 'grid',
            placeItems: 'center',
            padding: 0,
            width: 34,
            minHeight: 36,
            background: p.value,
            color: 'white',
            borderRadius: 18,
          }}
        >
          {color === p.value ? '✓' : ''}
        </button>
      ))}
      <Colour value={color} change={change} />
    </div>
  )
}

/** A local photo editor shared between the browser and the bundled mobile DOM view. */
export function PhotoLayerView({
  sheet,
  height = 460,
  save,
  fields: { Select, Colour },
  onEdit,
}: {
  sheet: PhotoSheet
  height?: number
  fields: PhotoFields
  save: PhotoSave
  onEdit?: (edits: PhotoEdits) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const previousZoom = useRef(false)
  const [edits, setEdits] = useState<PhotoEdits>(() => sheet.edits ?? emptyPhotoEdits())
  const [hits, setHits] = useState<PhotoSelection[]>([])
  const [index, setIndex] = useState(0)
  const [layerId, choose] = useState(0)
  const [scope, setScope] = useState<'feature' | 'layer'>('layer')
  const [panel, setPanel] = useState<Panel>('Layers')
  const [zoom, setZoom] = useState(false)
  const [failed, fail] = useState(false)
  const [tool, setTool] = useState<Tool>('Pen')
  const [inkColor, setInkColor] = useState(palette[0].value)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, notify] = useState('')
  const { width, height: h, layers } = sheet
  const selection = hits[index]
  const layer = selection?.layer ?? layerId
  const target: PhotoTarget = selection && scope === 'feature' ? { layer, feature: selection.feature } : { layer }
  const selectedLayer = layers[layer]
  const style = selectedLayer ? styleFor(sheet, edits, target) : null
  const drawing = panel === 'Markup'
  const edit = useInkEdit(edits.ink, (ink) => update({ ...edits, ink }))
  function update(next: PhotoEdits) {
    if (next.styles.length > maxPhotoStyles) {
      notify('Style limit reached. Reset a style to edit another feature.')
      return
    }
    setEdits(next)
    onEdit?.(next)
    notify('')
  }
  function clear() {
    setHits([])
    setIndex(0)
    setScope('layer')
  }
  function cycle(i: number) {
    setIndex(i)
    setScope('feature')
    if (hits[i]) choose(hits[i].layer)
  }
  function show(hidden: number[]) {
    if (selection && !hidden.includes(selection.layer)) {
      const visible = hits.filter((h) => !hidden.includes(h.layer))
      setHits(visible)
      setIndex(visible.indexOf(selection))
    } else clear()
    update({ ...edits, hidden })
  }
  function editLayer(i: number) {
    clear()
    choose(i)
    if (edits.hidden.includes(i)) show(edits.hidden.filter((id) => id !== i))
    setPanel('Style')
  }
  useEffect(() => {
    const ctx = ref.current?.getContext('2d'),
      view = viewport.current
    if (!ctx || !view) return
    if (previousZoom.current !== zoom) {
      previousZoom.current = zoom
      view.scrollLeft = zoom ? (view.scrollWidth * (selection?.x ?? width / 2)) / width - view.clientWidth / 2 : 0
      view.scrollTop = zoom ? (view.scrollHeight * (selection?.y ?? h / 2)) / h - view.clientHeight / 2 : 0
    }
    ctx.clearRect(0, 0, width, h)
    paintPhotoLayers(ctx, sheet, edits)
    if (selection && panel !== 'Export' && !drawing) paintSelection(ctx, sheet, edits, selection)
  }, [width, h, sheet, edits, selection, zoom, panel, drawing])
  async function download(output: PhotoOutput) {
    const view = viewport.current
    if (!view || busy) return
    setBusy(true)
    notify('')
    try {
      const result = await save(output === 'editable' ? 'json' : 'png', () => exportPhoto(sheet, edits, output, view))
      notify(result)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not export the view.')
    } finally {
      setBusy(false)
    }
  }
  if (failed) return <p role="alert">Could not open the embedded photo.</p>
  return (
    <div style={{ font: '14px -apple-system, BlinkMacSystemFont, sans-serif', lineHeight: 1.35 }}>
      <div ref={viewport} style={{ overflow: 'auto', maxHeight: height, borderRadius: 12, background: '#13202c' }}>
        <div
          style={{
            position: 'relative',
            aspectRatio: String(width / h),
            width: zoom ? '200%' : '100%',
            maxWidth: ((height * width) / h) * (zoom ? 2 : 1),
            margin: 'auto',
          }}
        >
          <img
            src={sheet.image}
            alt="Field photo"
            draggable={false}
            onError={() => fail(true)}
            style={{ width: '100%', height: '100%', display: 'block' }}
          />
          <canvas
            ref={ref}
            width={width}
            height={h}
            aria-label="Visible lines on the photo"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'crosshair' }}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect()
              const x = ((event.clientX - box.left) * width) / box.width,
                y = ((event.clientY - box.top) * h) / box.height
              const found = photoHits(layers, new Set(edits.hidden), x, y, (12 * width) / box.width, width, h)
              if (!found.length) {
                clear()
                return
              }
              setHits(found)
              setIndex(0)
              setScope('feature')
              choose(found[0].layer)
              if (panel === 'Export') setPanel('Style')
            }}
          />
          <PhotoInkOverlay
            key={drawing ? tool : 'view'}
            ratio={width / h}
            ink={edits.ink}
            edit={drawing && tool === 'Edit' ? edit : undefined}
            tool={tool}
            color={inkColor}
            text={text}
            onStroke={drawing ? (stroke) => update({ ...edits, ink: [...edits.ink, stroke] }) : undefined}
          />
        </div>
      </div>
      <div style={{ ...row, justifyContent: 'space-between', minHeight: 44, fontSize: 13 }}>
        <span role="status" style={{ flex: 1 }}>
          {drawing ? (
            tool === 'Edit' ? (
              'Select a mark to change it.'
            ) : edits.ink.length >= maxStrokes ? (
              'Markup limit reached'
            ) : tool === 'Text' ? (
              'Type a label, then tap to place it.'
            ) : tool === 'Area' ? (
              'Trace a closed area on the photo.'
            ) : (
              'Drag to draw on the photo.'
            )
          ) : panel === 'Export' ? (
            'Selection handles are excluded.'
          ) : selection ? (
            <>
              <strong>{selectedLayer.label}</strong>
              {selection.range === null
                ? ' · Area'
                : ' · ≈ ' +
                  (selection.range >= 1000
                    ? (selection.range / 1000).toFixed(1) + ' km'
                    : Math.round(selection.range) + ' m') +
                  ' away'}
            </>
          ) : layers.length ? (
            'Tap a feature or choose a layer.'
          ) : (
            'No visible layers in this view.'
          )}
        </span>
        {!drawing && panel !== 'Export' && selection && (
          <button type="button" onClick={clear} style={{ ...button(), padding: '3px 7px', minHeight: 32 }}>
            Clear
          </button>
        )}
        <label style={{ display: 'flex', gap: 3, alignItems: 'center', minHeight: 38 }}>
          <input type="checkbox" checked={zoom} onChange={(e) => setZoom(e.target.checked)} />
          2×
        </label>
      </div>
      <div style={{ display: 'flex', gap: 3, marginBottom: 8 }} aria-label="Photo tools" role="group">
        {panels.map((p) => (
          <button
            type="button"
            key={p}
            aria-pressed={panel === p}
            style={{ ...button(panel === p), flex: 1, padding: '5px 2px' }}
            disabled={busy || (p === 'Style' && !selectedLayer)}
            onClick={() => {
              setPanel(p)
              notify('')
            }}
          >
            {p}
          </button>
        ))}
      </div>
      {!drawing && panel !== 'Export' && hits.length > 1 && (
        <div style={{ ...row, marginBottom: 8 }}>
          <button style={{ ...button(), flex: 1 }} type="button" onClick={() => cycle((index + 1) % hits.length)}>
            Next feature · {index + 1} of {hits.length}
          </button>
          <div style={{ width: '48%' }}>
            <Select aria-label="Nearby features" value={index} onValueChange={(v) => cycle(Number(v))}>
              {hits.map((p, i) => (
                <option value={i} key={i}>
                  {layers[p.layer].label} · {p.feature + 1}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}
      {panel !== 'Export' && message && <span role="alert">{message}</span>}
      {panel === 'Layers' && (
        <>
          <div aria-label="Photo layers" role="group" style={grid}>
            {layers.map((l, i) => {
              const hidden = edits.hidden.includes(i)
              return (
                <div
                  key={i}
                  style={{ display: 'flex', alignItems: 'center', background: '#80919b1c', borderRadius: 9 }}
                >
                  <label style={{ ...row, justifyContent: 'center', width: 35, minHeight: 42, flexShrink: 0 }}>
                    <input
                      aria-label={l.label}
                      type="checkbox"
                      checked={!hidden}
                      onChange={() => show(hidden ? edits.hidden.filter((n) => n !== i) : [...edits.hidden, i])}
                    />
                  </label>
                  <button
                    type="button"
                    aria-label={'Style ' + l.label}
                    onClick={() => editLayer(i)}
                    style={{
                      ...button(),
                      ...row,
                      flex: 1,
                      flexWrap: 'nowrap',
                      padding: '3px 3px',
                      textAlign: 'left',
                      background: 'transparent',
                      border: 0,
                      opacity: hidden ? 0.6 : 1,
                    }}
                  >
                    <span
                      style={{
                        flexShrink: 0,
                        width: 11,
                        height: 11,
                        borderRadius: 8,
                        boxShadow: '0 0 0 1px #687381',
                        background: styleFor(sheet, edits, { layer: i }).color,
                      }}
                    />
                    {l.label}
                  </button>
                </div>
              )
            })}
          </div>
          {!!edits.hidden.length && (
            <button type="button" style={{ ...button(), marginTop: 6 }} onClick={() => show([])}>
              Show all layers
            </button>
          )}
        </>
      )}
      {panel === 'Style' && style && (
        <div style={{ display: 'grid', gap: 9 }}>
          {selection ? (
            <div style={row}>
              <button
                type="button"
                aria-pressed={scope === 'feature'}
                style={button(scope === 'feature')}
                onClick={() => setScope('feature')}
              >
                This feature
              </button>
              <button
                type="button"
                aria-pressed={scope === 'layer'}
                style={button(scope === 'layer')}
                onClick={() => setScope('layer')}
              >
                Whole layer
              </button>
            </div>
          ) : (
            <Select aria-label="Layer to style" value={layer} onValueChange={(v) => editLayer(Number(v))}>
              {layers.map((l, i) => (
                <option key={i} value={i}>
                  {l.label}
                </option>
              ))}
            </Select>
          )}
          <Colours
            Colour={Colour}
            color={style.color}
            change={(color) => update(stylePhoto(edits, target, { color }))}
          />
          {canFill(sheet, target) ? (
            <div style={row}>
              <label style={{ ...row, minHeight: 36 }}>
                <input
                  type="checkbox"
                  checked={!!style.fill}
                  onChange={(e) => update(stylePhoto(edits, target, { fill: e.target.checked ? 0.35 : 0 }))}
                />
                Fill
              </label>
              <input
                aria-label="Fill opacity"
                type="range"
                min={0}
                max={100}
                value={Math.round(style.fill * 100)}
                style={{ minWidth: 90, flex: 1 }}
                onChange={(e) => update(stylePhoto(edits, target, { fill: Number(e.target.value) / 100 }))}
              />
              <span>{Math.round(style.fill * 100)}%</span>
            </div>
          ) : (
            <small>No visible area in this selection. Use Area in Markup to draw one.</small>
          )}
          <div style={row}>
            <button type="button" style={button()} onClick={() => update(stylePhoto(edits, target))}>
              Reset style
            </button>
            <button
              type="button"
              style={button()}
              onClick={() =>
                show(
                  edits.hidden.length === layers.length - 1 && !edits.hidden.includes(layer)
                    ? []
                    : layers.map((_, i) => i).filter((i) => i !== layer),
                )
              }
            >
              {edits.hidden.length === layers.length - 1 && !edits.hidden.includes(layer)
                ? 'Show all layers'
                : 'Only this layer'}
            </button>
          </div>
          {scope === 'layer' && edits.styles.some((s) => s.layer === layer && s.feature !== undefined) && (
            <small>Individually styled features keep their overrides.</small>
          )}
        </div>
      )}
      {drawing && (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={row}>
            <div style={{ flex: 1 }}>
              <Select aria-label="Markup tool" value={tool} onValueChange={(v) => setTool(v as Tool)}>
                {photoTools.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </div>
            {tool !== 'Edit' && (
              <button
                disabled={!edits.ink.length}
                type="button"
                style={button()}
                onClick={() => update({ ...edits, ink: edits.ink.slice(0, -1) })}
              >
                Undo
              </button>
            )}
          </div>
          {tool === 'Text' && (
            <input
              aria-label="Markup text"
              placeholder="Type a label"
              maxLength={100}
              value={text}
              onChange={(e) => setText(e.target.value)}
              style={{ ...button(), cursor: 'text', fontSize: 16, width: '100%', boxSizing: 'border-box' }}
            />
          )}
          {tool === 'Edit' ? (
            <InkControls edit={edit} />
          ) : (
            <Colours Colour={Colour} color={inkColor} change={setInkColor} />
          )}
        </div>
      )}
      {panel === 'Export' && (
        <>
          <div style={grid}>
            {outputs.map(([kind, label]) => (
              <button type="button" disabled={busy} key={kind} style={button()} onClick={() => void download(kind)}>
                {label}
              </button>
            ))}
          </div>
          <p style={{ fontSize: 13, margin: '8px 0' }}>
            Current view saves the visible crop. The overlay covers the full photo. Keep the JSON to reopen the photo,
            layers, styles and markup.
          </p>
          <span role="status">{busy ? 'Preparing…' : message}</span>
        </>
      )}
    </div>
  )
}
