import { MapSketchDraft } from '@/components/ui/map-sketch'
import { useEffect, useState, useMemo } from 'react'
import { PG_CENTER } from '@/components/ui/map-styles'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { useMap } from '@/components/ui/map-context'
import { EditorMarkerView, anchored, MapClickHandler } from './editor-core'
import { assetURL, nameOf, type EditorArea, type LngLat, type EditorPath } from './document'
import { areaOutline, extent, validShape } from './geometry'
import { brush, textureTile } from './surfaces'
import type { MapEditorController } from './use-map-editor'

type XY = { x: number; y: number }
const pos = (v: XY) => v.x + ',' + v.y
const straight = (p: XY[]) => (p.length ? 'M' + p.map(pos).join('L') : '')
function outline(points: XY[], radius: number) {
  if (!radius) return straight(points) + 'Z'
  const mix = (a: XY, b: XY) => pos({ x: a.x + ((b.x - a.x) * radius) / 2, y: a.y + ((b.y - a.y) * radius) / 2 })
  return (
    points
      .map(
        (v, i, p) =>
          (i ? 'L' : 'M') +
          mix(v, p[(i + p.length - 1) % p.length]) +
          'Q' +
          pos(v) +
          ' ' +
          mix(v, p[(i + 1) % p.length]),
      )
      .join('') + 'Z'
  )
}
function Area({ a, d }: { a: EditorArea; d: string }) {
  const tile = useMemo(() => (a.pattern || a.material ? textureTile(a, a.fill).toDataURL() : null), [a])
  const size = a.scale * (a.material ? 3 : 1)
  return (
    <>
      {tile && (
        <defs>
          <pattern id={'surface-' + a.id} patternUnits="userSpaceOnUse" width={size} height={size}>
            <image width={size} height={size} href={tile} />
          </pattern>
        </defs>
      )}
      <path
        d={d}
        fillRule="evenodd"
        fill={a.fill}
        fillOpacity={a.opacity / 100}
        stroke={a.stroke}
        strokeWidth={a.width}
      />
      {tile && (
        <path d={d} fillRule="evenodd" fill={'url(#surface-' + a.id + ')'} opacity={Math.sqrt(a.opacity / 100)} />
      )}
    </>
  )
}
function Path({ p, pts }: { p: EditorPath; pts: XY[] }) {
  const t = p.type.toLowerCase(),
    first = pts[0],
    last = pts[pts.length - 1]
  let d = straight(pts)
  if (t.includes('curve')) {
    d = 'M' + pos(first)
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        prev = pts[i - 2] || a,
        next = pts[i + 1] || b
      if (pts.length === 2)
        d += 'Q' + pos({ x: (a.x + b.x) / 2 + (b.y - a.y) / 5, y: (a.y + b.y) / 2 - (b.x - a.x) / 5 }) + ' ' + pos(b)
      else
        d +=
          'C' +
          pos({ x: a.x + (b.x - prev.x) / 6, y: a.y + (b.y - prev.y) / 6 }) +
          ' ' +
          pos({ x: b.x - (next.x - a.x) / 6, y: b.y - (next.y - a.y) / 6 }) +
          ' ' +
          pos(b)
    }
  }
  const w = p.width,
    pattern = brush(p.brush),
    colors = p.fillColors
  const color = colors.length > 1 ? 'url(#gradient-' + p.id + ')' : colors[0]
  const dash = t.includes('dashed') ? [w * 3, w * 2].join(' ') : undefined
  return (
    <>
      <defs>
        <linearGradient
          id={'gradient-' + p.id}
          x1={first.x}
          y1={first.y}
          x2={last.x}
          y2={last.y}
          gradientUnits="userSpaceOnUse"
        >
          {colors.map((v, i) => (
            <stop key={i} offset={i / Math.max(1, colors.length - 1)} stopColor={v} />
          ))}
        </linearGradient>
        <marker id={'end-' + p.id} refX="4" refY="2.5" markerWidth="5" markerHeight="5" orient="auto">
          <path fill={colors[colors.length - 1]} d="M0 0 5 2.5 0 5 1 2.5Z" />
        </marker>
        {pattern && (
          <filter id={'brush-' + p.id} x="-20%" y="-20%" width="140%" height="140%" filterUnits="userSpaceOnUse">
            <feTurbulence
              type="fractalNoise"
              baseFrequency={0.12 + pattern[0] / 20}
              numOctaves="2"
              seed={Math.round(pattern[1] * 100)}
            />
            <feDisplacementMap in="SourceGraphic" scale={p.force * w * 0.8} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        )}
      </defs>
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d={d} stroke="transparent" strokeWidth={Math.max(15, w + 6)} />
        {p.line === 'Cased' && <path d={d} stroke={p.casing} strokeWidth={w + 3} strokeDasharray={dash} />}
        <g style={{ filter: p.line === 'Glow' ? 'drop-shadow(0 0 ' + w + 'px ' + colors[0] + ')' : undefined }}>
          <path
            d={d}
            stroke={color}
            strokeWidth={w}
            strokeDasharray={dash}
            markerEnd={t.includes('arrow') ? 'url(#end-' + p.id + ')' : undefined}
            filter={pattern ? 'url(#brush-' + p.id + ')' : undefined}
          />
          {pattern && (
            <path
              d={d}
              opacity=".5"
              stroke={color}
              strokeWidth={w * 1.15}
              strokeLinecap="butt"
              strokeDasharray={dash ?? pattern.map((n) => n * w * p.force).join(' ')}
            />
          )}
        </g>
      </g>
    </>
  )
}

export function Overlay({ ed }: { ed: MapEditorController }) {
  const { map } = useMap()
  const [, redraw] = useState(0)
  const { studio: s, settings: v, meta } = ed.doc
  const { drawing, selected, preview } = ed
  const { theme: t } = ed.doc
  const editable = !preview && !drawing
  useEffect(() => {
    if (!map) return
    const move = () => redraw((n) => n + 1)
    map.on('move', move)
    map.on('resize', move)
    return () => {
      map.off('move', move)
      map.off('resize', move)
    }
  }, [map])
  useEffect(() => {
    if (!map) return
    map.setMaxBounds(v.focus ?? null)
  }, [map, v.focus])
  if (!map) return null
  const project = (pt: LngLat) => map.project(pt)
  // A section can highlight several places without selecting them for editing.
  const linked = (key: string) =>
    !ed.selection.length && v.showStory && meta.template !== 'classic' && ed.article?.links.includes(key)
  const handles = editable && selected && 'points' in selected ? selected : null
  const frame = v.focus ? areaOutline({ type: 'rectangle', points: v.focus }) : null
  const sketch = drawing === 'areas' || drawing === 'paths' || drawing === 'focus'
  const polygon = drawing === 'areas' && ed.area.type.startsWith('polygon')
  return (
    <>
      {sketch ? (
        <MapSketchDraft
          shape={polygon ? 'polygon' : drawing === 'areas' && ed.area.type === 'circle' ? 'circle' : 'line'}
          points={ed.points}
          onAdd={([x, y]) => ed.click([x < -180 || x > 180 ? ((x + 540) % 360) - 180 : x, y])}
          onFinish={() => ed.finish()}
          onRemoveLast={() => ed.setPoints((p) => p.slice(0, -1))}
          color={drawing === 'areas' ? ed.area.stroke : drawing === 'paths' ? ed.path.fillColors[0] : '#246cbd'}
        />
      ) : (
        <MapClickHandler click={ed.click} cursor={drawing ? 'crosshair' : ''} />
      )}
      <svg data-overlay="" className="pointer-events-none absolute inset-0 size-full" style={{ overflow: 'hidden' }}>
        {v.showAreas &&
          s.areas.map((a) => {
            const d = [areaOutline(a), ...a.holes].map((r) => outline(r.map(project), a.radius)).join('')
            return (
              <g
                key={a.id}
                data-area={a.type}
                data-highlight={ed.selection.includes(a.id) || linked(a.id)}
                pointerEvents={drawing ? 'none' : 'visiblePainted'}
                className="cursor-pointer"
                onClick={(e) => ed.select(a, e.shiftKey)}
              >
                <Area a={a} d={d} />
              </g>
            )
          })}
        {v.showPath &&
          s.paths.map((p) => (
            <g
              key={p.id}
              data-path={p.type}
              data-highlight={ed.selection.includes(p.id) || linked(p.id)}
              pointerEvents={drawing ? 'none' : 'visiblePainted'}
              className="cursor-pointer"
              onClick={(e) => ed.select(p, e.shiftKey)}
            >
              <Path p={p} pts={p.points.map(project)} />
            </g>
          ))}
        {frame && v.mask && (
          <path
            d={
              'M0 0H' +
              map.getContainer().clientWidth +
              'V' +
              map.getContainer().clientHeight +
              'H0Z' +
              straight(frame.map(project)) +
              'Z'
            }
            fillRule="evenodd"
            fill="#0b263a45"
            stroke="#246cbd"
          />
        )}
        {ed.outer.length > 0 && (
          <path d={straight(ed.outer.map(project)) + 'Z'} fill="#36bbac42" stroke={ed.area.stroke} />
        )}
      </svg>
      {v.showSample && (
        <MapMarker
          longitude={PG_CENTER[0]}
          latitude={PG_CENTER[1]}
          anchor="bottom"
          offset={[0, t.markerShape === 'pin' ? -20 : 0]}
        >
          <MarkerContent>
            <svg width={t.markerSize} height={t.markerSize} viewBox="0 0 40 44" aria-label="Preview marker">
              <path
                d={
                  t.markerShape === 'badge'
                    ? 'M20 1 38 11 38 31 20 42 2 31 2 11Z'
                    : 'M20 43Q2 25 2 19A18 18 0 1 1 38 19Q38 25 20 43Z'
                }
                fill={t.markerFill}
              />
              <circle cx={20} cy={19} r={7} fill={t.markerInset} />
            </svg>
          </MarkerContent>
        </MapMarker>
      )}
      {v.showMarkers &&
        s.markers.map((m) => (
          <MapMarker
            key={m.id + anchored(m.type)}
            longitude={m.lngLat[0]}
            latitude={m.lngLat[1]}
            anchor={anchored(m.type) ? 'bottom' : 'center'}
            draggable={editable}
            onClick={(e) => (drawing ? ed.click(m.lngLat) : ed.select(m, e.shiftKey))}
            onDragEnd={({ lng, lat }) => ed.update(m, { lngLat: [lng, lat] })}
          >
            <MarkerContent>
              <button
                type="button"
                aria-label={'Select ' + nameOf(m)}
                aria-pressed={ed.selection.includes(m.id)}
                data-highlight={linked(m.id)}
                data-anchor={anchored(m.type) ? 'bottom' : 'center'}
                className="lab-marker-button relative block text-left"
              >
                <EditorMarkerView style={{ ...m, imageUrl: assetURL(s, m.imageUrl) }} label={m.label} />
                {ed.selection.includes(m.id) && <span aria-hidden className="lab-anchor lab-no-export" />}
              </button>
            </MarkerContent>
          </MapMarker>
        ))}
      {handles &&
        [handles.points, ...('holes' in handles ? handles.holes : [])].map(
          (ring, r) =>
            ring.length <= 300 &&
            ring.map(([x, y], i) => (
              <MapMarker
                key={handles.id + '-' + r + '-' + i}
                longitude={x}
                latitude={y}
                draggable
                onDragEnd={({ lng, lat }) => {
                  const next = ring.map((p, j): LngLat => (i === j ? [lng, lat] : p))
                  const patch =
                    r && 'holes' in handles
                      ? { holes: handles.holes.map((h, k) => (k === r - 1 ? next : h)) }
                      : { points: next }
                  if ('holes' in handles && !validShape({ ...handles, ...patch })) {
                    ed.notify('Invalid shape. Keep rings separate and inside the outer boundary.')
                    return
                  }
                  ed.update(handles, patch)
                }}
              >
                <MarkerContent>
                  <span className="lab-anchor lab-no-export block cursor-grab" title={'Vertex ' + (i + 1)} />
                </MarkerContent>
              </MapMarker>
            )),
        )}
      {editable &&
        v.handles &&
        v.focus?.map(([x, y], i) => (
          <MapMarker
            key={'focus-' + i}
            longitude={x}
            latitude={y}
            draggable
            onDragEnd={({ lng, lat }) => {
              const box = extent([v.focus![1 - i], [lng, lat]])
              ed.settings({ focus: box })
            }}
          >
            <MarkerContent>
              <span className="block size-4 cursor-grab border-2 border-white bg-amber-500 shadow" />
            </MarkerContent>
          </MapMarker>
        ))}
    </>
  )
}
