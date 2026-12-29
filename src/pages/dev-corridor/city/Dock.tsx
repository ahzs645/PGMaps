import { useId, useMemo, type Dispatch } from 'react'
import { Moon, RotateCcw, Sun, Sunrise, Sunset, Undo2, X } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { frameTicks, SectionPlot, sectionFigure, type Layer } from '@/lib/section'
import type { SketchState, SketchAction } from '@/lib/geo/mapSketch'
import { Slider } from '@/components/ui/slider'
import { Button } from '@/components/ui/button'
import type { ChangeView } from './CityLayers'
import { daylight, sectionOf } from './cityModel'

type Lighting = ReturnType<typeof daylight>['actual']
type Section = NonNullable<ReturnType<typeof sectionOf>>
export type Tool = 'sun' | 'age' | 'profile' | 'compare'

function elevation(angle: number) {
  if (!Number.isFinite(angle)) return 'Unavailable'
  if (angle === 0) return 'At the horizon'
  const degrees = Math.round(Math.abs(angle)) || '<1'
  return degrees + '° ' + (angle < 0 ? 'below' : 'above') + ' horizon'
}

/** The Now sheet covers the time slider on a phone. Keep the actual sun
 * position visible there even when the scene has a different light. */
export function CurrentSun({ actual, preview }: { actual: Lighting; preview: Lighting | null }) {
  return (
    <dl className="city-current-sun" aria-label="Sun elevation">
      <div>
        <dt>
          <Sun size={15} aria-hidden="true" />
          Sun now
        </dt>
        <dd>{elevation(actual.altitude)}</dd>
      </div>
      {preview && (
        <div className="city-light-preview">
          <dt>
            Preview <time dateTime={preview.day + 'T' + preview.clock}>{preview.clock}</time>
          </dt>
          <dd>{elevation(preview.altitude)}</dd>
        </div>
      )}
    </dl>
  )
}

export function SunDock({ light, change, preview }: { light: Lighting; change: ChangeView; preview: boolean }) {
  const set = (minute: number | null) => change((v) => ({ ...v, minute }))
  const night = light.altitude < 0
  return (
    <div className="city-sun">
      <div className="city-clock">
        {night ? <Moon size={17} /> : <Sun size={18} />}
        <div>
          <strong>{light.clock}</strong>
          <small>{preview ? 'Preview' : 'Local time'}</small>
        </div>
      </div>
      <div className="city-day">
        <Slider
          aria-label="Time of day"
          min={0}
          max={1439}
          step={1}
          value={[light.minute]}
          formatValue={() => light.clock}
          onValueChange={([n]) => set(n)}
        />
        <div className="city-events">
          <span title="Sunrise">
            <Sunrise size={13} aria-hidden="true" />
            <span className="sr-only">Sunrise </span>
            {light.sunrise}
          </span>
          <span title={elevation(light.altitude)}>
            <span aria-hidden="true">
              Sun {Number.isFinite(light.altitude) ? Math.round(light.altitude) + '°' : '—'}
            </span>
            <span className="sr-only">Sun {elevation(light.altitude)}</span>
          </span>
          <span title="Sunset">
            <Sunset size={13} aria-hidden="true" />
            <span className="sr-only">Sunset </span>
            {light.sunset}
          </span>
        </div>
      </div>
      <Button
        size="xs"
        variant="ghost"
        touchSize="sm"
        onClick={() => set(null)}
        title="Follow the current time"
        aria-pressed={!preview}
        className="city-live-button"
      >
        Live
      </Button>
    </div>
  )
}

export function ProfileDock({
  profile,
  sketch,
  dispatch,
  close,
  cursor,
  onCursor,
}: {
  profile: Section | null
  sketch: SketchState
  dispatch: Dispatch<SketchAction>
  close: () => void
  cursor: number | null
  onCursor: (n: number | null) => void
}) {
  const instructions = useId()
  const layers = useMemo<Layer[]>(
    () =>
      profile
        ? [
            { kind: 'area', color: '#225350', points: profile.points },
            { kind: 'line', color: '#86eadd', print: '#12675e', name: 'Elevation', points: profile.points },
          ]
        : [],
    [profile],
  )
  const values = profile?.points.map((p) => p.y) ?? []
  const describe = (n: number | null) => {
    if (!profile) return ''
    if (n === null)
      return (
        Math.round(profile.length) +
        ' m across · ' +
        profile.rise.toFixed(1) +
        ' m change · ' +
        profile.grade.toFixed(1) +
        '% grade'
      )
    const p = profile.points.reduce((a, b) => (Math.abs(a.x - n) < Math.abs(b.x - n) ? a : b))
    return Math.round(p.x) + ' m along · ' + p.y.toFixed(1) + ' m elevation'
  }
  return (
    <div className="city-profile">
      <div className="city-miniheading">
        <h2>Terrain profile</h2>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Undo point"
          disabled={!sketch.points.length}
          onClick={() => {
            onCursor(null)
            dispatch({ type: 'undo' })
          }}
        >
          <Undo2 size={15} />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Clear profile"
          disabled={!sketch.points.length}
          onClick={() => {
            onCursor(null)
            dispatch({ type: 'start', shape: 'line' })
          }}
        >
          <RotateCcw size={15} />
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label="Close profile" onClick={close}>
          <X size={15} />
        </Button>
      </div>
      {profile ? (
        <>
          <FigureMenu
            build={() =>
              sectionFigure({
                title: 'Prince George terrain profile',
                description:
                  'Approximate elevations from AWS Terrain Tiles (SRTM and CDEM). Distance follows the selected line on the map.',
                xLabel: 'Distance (m)',
                unit: 'Elevation (m)',
                layers,
              })
            }
          >
            <span id={instructions} className="sr-only">
              Use the left and right arrows to read elevation at each point along the profile.
            </span>
            <SectionPlot
              label="Approximate elevation along the selected line in metres"
              describedBy={instructions}
              layers={layers}
              x={[0, profile.length]}
              y={[Math.floor(Math.min(...values)) - 1, Math.ceil(Math.max(...values)) + 1]}
              height={128}
              inset={{ top: 12, left: 40, right: 20, bottom: 23 }}
              xAxis={(f) => ({ ticks: frameTicks(f, 'x').map((value) => ({ value, label: value + ' m' })) })}
              yAxis={(f) => ({
                ticks: frameTicks(f, 'y').map((value) => ({ value, label: value + ' m' })),
                grid: true,
              })}
              ink={{ text: '#adc4d2', grid: '#ffffff', gridOpacity: 0.12, halo: '#101c25' }}
              stops={profile.points.map((p) => p.x)}
              onCursor={onCursor}
              describe={describe}
            />
          </FigureMenu>
          <p>{describe(cursor)}</p>
          <p>
            Approximate · {profile.ascent.toFixed(0)} m up · {profile.descent.toFixed(0)} m down · AWS Terrain Tiles
          </p>
        </>
      ) : (
        <p role="status">
          {sketch.points.length
            ? 'Pick a different point to finish.'
            : 'Pick two points on the ground to plot elevation.'}
        </p>
      )}
    </div>
  )
}
