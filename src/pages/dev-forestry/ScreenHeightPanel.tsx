import { FigureMenu } from '@/components/FigureMenu'
import { SectionPlot, sectionFigure, type Layer, type Rule } from '@/lib/section'
/**
 * How tall a screen of standing timber, between the eye and a block, would have to be to hide the block's ground
 * (`screenHeight.ts`): a design aid for leave strips and screening retention. Presentational: the page runs the
 * reading and hands it in. Nothing here reaches the run or a reported VIA figure.
 */

import { useId } from 'react'

import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { StatGroup, type StatItem } from '@/components/ui/stat-group'
import { ToolSection } from '@/components/ui/tool-section'
import { DEFAULT_LOCALE } from '@/lib/format'

import { SCREEN_HEIGHT_MAX_METERS, hiddenShareAt, type ScreenHeightReading } from './screenHeight'

export type ScreenHeightPanelProps = {
  blocks: Array<{ id: string; name: string }>
  blockId: string | null
  onBlockChange: (id: string) => void
  /** Where the eye stands, worded ("Assessment viewpoint", "Road view at 1.24 km"), or null when there is no station. */
  stationLabel: string | null
  /** Null until run. */
  reading: ScreenHeightReading | null
  /** Progress 0–1 while running. */
  running: { progress: number } | null
  error: string | null
  /** Why it cannot run now (e.g. "Open the road view so its terrain loads"), or null. */
  unavailable: string | null
  onRun: () => void
  onCancel: () => void
  /** A typical drawn stand height to read the curve at (e.g. the block's VRI/drawn height). */
  standHeightMeters: number | null
}

const whole = new Intl.NumberFormat(DEFAULT_LOCALE, { maximumFractionDigits: 0 })
const oneDecimal = new Intl.NumberFormat(DEFAULT_LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const percent = (value: number) => `${whole.format(value)}%`

/** A screen height as printed: rounded up, so a screen that tall does hide the share. */
export function formatScreenHeight(meters: number | null, hasVisibleGround: boolean): string {
  if (meters === null) return hasVisibleGround ? 'No screen outside the block can' : 'No visible ground'
  if (meters > SCREEN_HEIGHT_MAX_METERS) return `Taller than ${whole.format(SCREEN_HEIGHT_MAX_METERS)} m`
  if (meters < 10) return `${oneDecimal.format(Math.ceil(meters * 10) / 10)} m`
  return `${whole.format(Math.ceil(meters))} m`
}

export function ScreenHeightPanel({
  blocks,
  blockId,
  onBlockChange,
  stationLabel,
  reading,
  running,
  error,
  unavailable,
  onRun,
  onCancel,
  standHeightMeters,
}: ScreenHeightPanelProps) {
  const canRun = !running && !unavailable && blockId !== null && stationLabel !== null
  const blockName = blocks.find((block) => block.id === blockId)?.name ?? null
  return (
    <ToolSection
      title="Screen height"
      aria-label="Screen height needed to hide a block"
      className="text-xs"
      help={
        <>
          How tall standing timber between the eye and the block would have to be to hide the block&apos;s ground,
          sample by sample: a design aid for leave strips and screening retention. The screen may stand only on ground
          outside the block, past the road clearing round the eye. The run&apos;s own figures already include the timber
          the inventory records, so this is never added to them, and it is never a VIA figure.
        </>
      }
    >
      <SelectField
        label="Block"
        value={blockId ?? ''}
        placeholder={blocks.length ? 'Choose a block' : 'No blocks drawn'}
        disabled={!blocks.length || running !== null}
        onValueChange={onBlockChange}
      >
        {blocks.map((block) => (
          <option key={block.id} value={block.id}>
            {block.name}
          </option>
        ))}
      </SelectField>
      <p className="text-muted-foreground" data-screen-height-station>
        {stationLabel ? `Seen from: ${stationLabel}` : 'No station: place a viewpoint or open the road view.'}
      </p>
      {unavailable && <InlineAlert tone="warning">{unavailable}</InlineAlert>}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {running ? (
        <div className="space-y-2">
          <InlineAlert loading>
            Reading sightlines{blockName ? ` to ${blockName}` : ''}… {percent(running.progress * 100)}
          </InlineAlert>
          <Button size="xs" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button size="xs" variant="outline" disabled={!canRun} onClick={onRun}>
          {reading ? 'Run again' : 'Run'}
        </Button>
      )}
      {reading && <ScreenHeightResult reading={reading} standHeightMeters={standHeightMeters} />}
    </ToolSection>
  )
}

function ScreenHeightResult({
  reading,
  standHeightMeters,
}: {
  reading: ScreenHeightReading
  standHeightMeters: number | null
}) {
  const { counts } = reading
  const hasVisible = counts.visible > 0
  const atStand =
    standHeightMeters !== null && Number.isFinite(standHeightMeters) ? hiddenShareAt(reading, standHeightMeters) : null
  const items: StatItem[] = [
    {
      label: 'Hidden by terrain',
      value: reading.terrainHiddenPercent === null ? '—' : percent(reading.terrainHiddenPercent),
      note: 'of the known ground',
    },
    {
      label: 'Screen for half the visible ground',
      value: formatScreenHeight(reading.screenFor.half, hasVisible),
      compact: true,
    },
    {
      label: 'Screen for three quarters',
      value: formatScreenHeight(reading.screenFor.threeQuarters, hasVisible),
      compact: true,
    },
    { label: 'Screen for 90%', value: formatScreenHeight(reading.screenFor.ninety, hasVisible), compact: true },
  ]
  if (standHeightMeters !== null && Number.isFinite(standHeightMeters))
    items.push({
      key: 'stand',
      label: `At the stand's height (${whole.format(standHeightMeters)} m)`,
      value: atStand === null ? '—' : `${percent(atStand)} hidden`,
      note: 'of the visible ground',
      compact: true,
    })
  items.push({
    label: 'Unknown',
    value: whole.format(counts.unknown),
    note: counts.unknown ? `samples · ${percent(reading.unknownPercent)} of the block` : 'samples',
    tone: counts.unknown ? 'warning' : 'default',
  })
  return (
    <div className="space-y-2" data-screen-height-result>
      <StatGroup variant="tiles" size="sm" columns={2} items={items} aria-label="Screen height figures" />
      {hasVisible ? (
        <ScreenCurveChart reading={reading} standHeightMeters={standHeightMeters} />
      ) : (
        <p className="text-muted-foreground">The terrain leaves no ground in this block to screen.</p>
      )}
      <p className="text-2xs text-muted-foreground">
        {whole.format(counts.total)} samples {whole.format(reading.sampleSpacingMeters)} m apart
        {counts.unscreenable
          ? ` · ${whole.format(counts.unscreenable)} visible with no ground outside the block for a screen`
          : ''}{' '}
        · screens stand {reading.screenZone === 'outside-block' ? 'outside the block' : 'anywhere on the line'}, past{' '}
        {whole.format(reading.nearEyeExclusionMeters)} m from the eye. Unknown samples are neither hidden nor visible.
      </p>
    </div>
  )
}

const X_TICKS = [0, 10, 20, 30, 40, 50, 60]
const Y_TICKS = [0, 25, 50, 75, 100]

/**
 * Share of the visible ground hidden against screen height: one series, so no legend; the title names it. A
 * crosshair follows the pointer (or the arrow keys) to the nearest metre, and the numbers sit in a hidden table.
 */
export function ScreenCurveChart({
  reading,
  standHeightMeters,
}: {
  reading: ScreenHeightReading
  standHeightMeters: number | null
}) {
  const id = useId()
  const points = reading.curve.filter((point) => point.hiddenOfVisiblePercent !== null)
  const stand =
    standHeightMeters !== null && Number.isFinite(standHeightMeters) && standHeightMeters >= 0
      ? Math.min(standHeightMeters, SCREEN_HEIGHT_MAX_METERS)
      : null
  const standShare = stand === null ? null : hiddenShareAt(reading, stand)
  const shareAt = (meters: number | null) =>
    points.find((point) => point.heightMeters === meters)?.hiddenOfVisiblePercent ?? null
  const words = (meters: number, share: number | null) =>
    share === null ? 'Unknown' : `${percent(share)} hidden by ${whole.format(meters)} m`
  const layers: Layer[] = [
    {
      kind: 'line',
      name: 'Hidden share of visible ground',
      color: 'hsl(var(--primary))',
      print: '#2a78d6',
      points: points.map((point) => ({ x: point.heightMeters, y: point.hiddenOfVisiblePercent })),
    },
    ...(stand !== null && standShare !== null
      ? [{ kind: 'dots', color: 'hsl(var(--primary))', size: 4, points: [{ x: stand, y: standShare }] } satisfies Layer]
      : []),
  ]
  const rules: Rule[] =
    stand === null
      ? []
      : [{ id: 'stand', x: stand, label: `Stand ${whole.format(standHeightMeters!)} m`, opacity: 0.6 }]

  return (
    <figure className="min-w-0 space-y-1">
      <figcaption id={`${id}-title`} className="text-xs font-semibold text-foreground">
        Visible ground hidden by a screen of each height
      </figcaption>
      <FigureMenu
        build={() =>
          sectionFigure({
            title: 'Visible ground hidden by a screen of each height',
            xLabel: 'Screen height (m)',
            unit: '% of the visible ground',
            layers,
            rules,
            y: [0, 100],
          })
        }
      >
        <SectionPlot
          data-screen-height-chart
          label="Visible ground hidden by a screen of each height"
          layers={layers}
          rules={rules}
          x={[0, SCREEN_HEIGHT_MAX_METERS]}
          y={[0, 100]}
          height={(width) => Math.min(220, Math.max(150, width * 0.525))}
          inset={{ top: 14, right: 10, bottom: 30, left: 34 }}
          xAxis={{ title: 'Screen height, m', ticks: X_TICKS.map((value) => ({ value, label: String(value) })) }}
          yAxis={{ grid: true, ticks: Y_TICKS.map((value) => ({ value, label: `${value}%` })) }}
          ink={{ text: 'hsl(var(--muted-foreground))', gridOpacity: 0.15 }}
          stops={points.map((point) => point.heightMeters)}
          readings={(meters) => [{ y: shareAt(meters), color: 'hsl(var(--primary))' }]}
          describe={(meters) =>
            meters !== null
              ? words(meters, shareAt(meters))
              : stand !== null
                ? words(stand, standShare)
                : 'Use the arrow keys to read each height'
          }
          overlay={(frame, meters) =>
            meters !== null && (
              <div
                role="status"
                className="pointer-events-none absolute top-0 rounded-md border bg-popover px-2 py-1 text-2xs text-popover-foreground shadow-sm"
                style={
                  meters > SCREEN_HEIGHT_MAX_METERS / 2
                    ? { right: frame.width - frame.x(meters) + 6 }
                    : { left: frame.x(meters) + 6 }
                }
              >
                {words(meters, shareAt(meters))}
              </div>
            )
          }
        />
      </FigureMenu>
      <table className="sr-only">
        <caption>Share of the visible ground a screen of each height hides</caption>
        <thead>
          <tr>
            <th scope="col">Screen height, m</th>
            <th scope="col">Visible ground hidden</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.heightMeters}>
              <th scope="row">{whole.format(point.heightMeters)}</th>
              <td>{percent(point.hiddenOfVisiblePercent!)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
