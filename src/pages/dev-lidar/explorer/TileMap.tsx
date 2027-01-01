import { lazy, Suspense, useMemo, type KeyboardEvent, type MouseEvent } from 'react'
import { paletteContrast } from '@pgmaps/geo-toolkit/scales'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import type { Basemap } from '../basemaps'
import type { Cloud } from './cloud'
import { publicPlot } from './overview/location/site'
import { SurveyRequest } from './overview/location/SurveyRequest'
import {
  formatTileValue,
  TILE_METRICS,
  TILE_SIZE_M,
  tileSide,
  tileValue,
  type TileMetric,
  type TilePair,
} from './tileMetrics'
import { tileLayout } from './tileMapData'

interface Props {
  /** Online context is only available for the current public plot's own structural grid. */
  cloud?: Cloud
  pairs: TilePair[]
  crs?: number
  metric: TileMetric
  mode: 'fm' | 'sat' | 'delta'
  colors: string[]
  selected: number | null
  onSelect: (id: number) => void
  basemap: Basemap
}

function displayCells({ pairs, metric, mode, colors }: Pick<Props, 'pairs' | 'metric' | 'mode' | 'colors'>) {
  const { label, modelDependent } = TILE_METRICS.find((item) => item.key === metric)!
  const series = mode === 'delta' ? 'FM − SAT' : modelDependent ? mode.toUpperCase() : 'Both models'
  return tileLayout(pairs.map((p) => p.fm)).map((cell) => {
    const pair = pairs[cell.index]
    const value = tileValue(pair, metric, mode)
    const formatted = formatTileValue(metric, value, mode)
    const sign = mode === 'delta' && value !== null && value > 0 && Number.parseFloat(formatted) > 0 ? '+' : ''
    const color = colors[cell.index] ?? '#94a3b8'
    const muted = color.toLowerCase() === '#203446'
    const title = [
      `Tile ${cell.id}`,
      label,
      `${series} ${sign}${formatted}`,
      pair.fm.edge_tile && 'Plot edge',
      muted && 'Outside filter',
    ]
      .filter(Boolean)
      .join(' · ')
    return {
      ...cell,
      color,
      muted,
      title,
      number: value === null ? '—' : sign + formatted.replace(/%| .+$/, ''),
    }
  })
}

interface ViewProps {
  cells: ReturnType<typeof displayCells>
  crs: number
  side: number
  selected: number | null
  onSelect: (id: number) => void
}

/** One tab stop per map. Arrow keys explore adjacent cells without changing the comparison. */
function cellControls({ cells, selected, onSelect }: ViewProps, cell: ViewProps['cells'][number]) {
  return {
    'data-tile-id': cell.id,
    'aria-label': cell.title,
    'aria-pressed': selected === cell.id,
    tabIndex: cell.id === (selected ?? cells[0].id) ? 0 : -1,
    onClick: (event: MouseEvent<SVGElement | HTMLButtonElement>) => {
      // A marker sits above the same polygon, so only one should handle the click.
      event.stopPropagation()
      event.currentTarget.focus({ preventScroll: true })
      onSelect(cell.id)
    },
    onKeyDown: (event: KeyboardEvent<SVGElement | HTMLButtonElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        onSelect(cell.id)
        return
      }
      const offset: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }
      const direction = offset[event.key]
      if (!direction) return
      event.preventDefault()
      event.stopPropagation()
      const adjacent = cells.find((c) => c.row === cell.row + direction[1] && c.column === cell.column + direction[0])
      const scope = event.currentTarget.closest('svg, [data-tile-map]')
      if (adjacent) scope?.querySelector<SVGElement | HTMLButtonElement>(`[data-tile-id="${adjacent.id}"]`)?.focus()
    },
  }
}

function NativeGrid(props: ViewProps & { notice?: string }) {
  const extent = props.side * 100
  return (
    <div className="absolute inset-0 flex flex-col bg-[#0b1821]">
      <svg
        className="min-h-0 w-full flex-1 select-none tabular-nums"
        viewBox={`-18 -18 ${extent + 36} ${extent + 76}`}
        aria-label={`${props.side} by ${props.side} structural tiles in EPSG:${props.crs}. Use arrows to move, Enter or Space to select.`}
        role="group"
      >
        {props.cells.map((cell) => {
          const active = props.selected === cell.id
          const dark = paletteContrast(cell.color, '#0b1821') > paletteContrast(cell.color, '#ffffff')
          return (
            <g
              key={cell.id}
              role="button"
              transform={`translate(${cell.column * 100} ${cell.row * 100})`}
              className="group/tile cursor-pointer outline-none"
              fill={cell.muted ? '#a3b6c7' : dark ? '#0b1821' : '#ffffff'}
              {...cellControls(props, cell)}
            >
              <title>{cell.title}</title>
              <rect width="100" height="100" fill={cell.color} stroke="#0b1821" strokeWidth="1.5" />
              <text x="10" y="22" fontSize="14" fontWeight="500" opacity=".8">
                {String(cell.id).padStart(2, '0')}
              </text>
              <text
                x="50"
                y="62"
                textAnchor="middle"
                fontWeight="650"
                fontSize={Math.min(24, 134 / cell.number.length)}
              >
                {cell.number}
              </text>
              {active && (
                <g fill="none">
                  <rect x="3" y="3" width="94" height="94" stroke="#0b1821" strokeWidth="6" />
                  <rect x="3" y="3" width="94" height="94" stroke="white" strokeWidth="3" />
                  <circle cx="82" cy="18" r="6" fill="white" stroke="#0b1821" strokeWidth="2" />
                </g>
              )}
              <rect
                x="8"
                y="8"
                width="84"
                height="84"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                style={{ color: dark ? '#0b1821' : 'white' }}
                className="opacity-0 group-hover/tile:opacity-50 group-focus-visible/tile:opacity-100"
              />
            </g>
          )
        })}
        <g aria-hidden="true" fill="#c0d1dd" fontSize="16" transform={`translate(0 ${extent})`}>
          <path d="M1 20v9h100v-9m-50 4v5" fill="none" stroke="#c0d1dd" strokeWidth="2" />
          <text x="113" y="31">
            {TILE_SIZE_M} m
          </text>
          <text x={extent / 2 + 20} y="31" textAnchor="middle" fill="#91aabc">
            EPSG:{props.crs}
          </text>
          <text x={extent - 33} y="31" textAnchor="end">
            Grid N
          </text>
          <path d={`M${extent - 12} 11l10 26-10-5-10 5z`} />
        </g>
      </svg>
      {props.notice && (
        <p className="shrink-0 px-2 pb-2 text-center text-2xs text-slate-300" role="status">
          {props.notice}
        </p>
      )}
    </div>
  )
}

type RequestProps = ViewProps & Pick<Props, 'pairs'> & { cloud: Cloud; basemap: Exclude<Basemap, 'none'> }

export interface OnlineTileProps extends RequestProps {
  ready: boolean
  controls: typeof cellControls
  onStatus: (state: 'ready' | 'failed') => void
}

const unavailable = 'Basemap unavailable. Showing the native grid.'
const OnlineTileMap = lazy(() => import('./TileMapOnline'))

/** The grid stays keyboard-accessible during both the optional module import and map initialization. */
function OnlineRequest(props: RequestProps) {
  return (
    <SurveyRequest basemap={props.basemap} fallback={<NativeGrid {...props} notice={unavailable} />}>
      {(ready, onStatus) => (
        <>
          <div className={'absolute inset-0 flex flex-col' + (ready ? '' : ' invisible')} aria-hidden={!ready}>
            <Suspense fallback={null}>
              <OnlineTileMap {...props} ready={ready} controls={cellControls} onStatus={onStatus} />
            </Suspense>
          </div>
          {!ready && <NativeGrid {...props} notice="Loading basemap…" />}
        </>
      )}
    </SurveyRequest>
  )
}

export function TileMap(props: Props) {
  const { cloud, pairs, metric, mode, colors } = props
  const cells = useMemo(() => displayCells({ pairs, metric, mode, colors }), [pairs, metric, mode, colors])
  const view = {
    cells,
    crs: props.crs ?? 3005,
    side: tileSide(props.pairs),
    selected: props.selected,
    onSelect: props.onSelect,
  }
  const basemap =
    (props.basemap === 'map' || props.basemap === 'satellite') &&
    cloud &&
    publicPlot(cloud) &&
    cloud.crs === view.crs &&
    cloud.tiles === pairs
      ? props.basemap
      : 'none'
  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b1821]" data-tile-map={basemap}>
      {basemap === 'none' || !cloud ? (
        <NativeGrid {...view} notice={props.basemap !== 'none' ? 'Online maps require a public survey.' : undefined} />
      ) : (
        <ErrorBoundary key={cloud.id} fallback={<NativeGrid {...view} notice={unavailable} />}>
          <OnlineRequest {...view} pairs={pairs} basemap={basemap} cloud={cloud} />
        </ErrorBoundary>
      )}
    </div>
  )
}
