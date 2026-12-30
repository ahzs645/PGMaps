import { cssPictureColour } from '@/lib/theme/picture'
import { linePath, Point } from '@/lib/chartMarks'
import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { Check, ChevronRight, Navigation, Pin, PinOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { ResultRow } from '@/components/ui/result-list'
import { reading, type Condition } from './scenario'

export interface Scene {
  active: Condition | null
  hour: number
  acknowledged: string[]
  onAcknowledge: (condition: Condition) => void
  onSelect: (condition: Condition | null) => void
}

interface ReadingProps {
  condition: Condition
  hour: number
}

export function RiskBadge({ condition, hour }: ReadingProps) {
  const { color, risk } = reading(condition, hour)
  return (
    <Badge
      className="cw-risk"
      style={{ color: cssPictureColour(color), borderColor: color + '40', background: color + '12' }}
    >
      {risk}
    </Badge>
  )
}

export function Trend({ condition, hour, large = false }: ReadingProps & { large?: boolean }) {
  const { color, interpolated } = reading(condition, hour)
  const max = Math.max(...condition.samples)
  const min = Math.min(...condition.samples)
  const y = (v: number) => 35 - ((v - min) / (max - min || 1)) * 30
  const x = 2 + hour * 4
  const path = linePath(condition.samples.map((value, i) => ({ x: 2 + i * 12, y: y(value) })))
  return (
    <svg
      viewBox="0 0 100 40"
      preserveAspectRatio="none"
      className={large ? 'cw-chart' : 'cw-spark'}
      aria-hidden="true"
      style={{ color: cssPictureColour(color) }}
    >
      {large && (
        <>
          {[5, 20, 35].map((y) => (
            <path
              key={y}
              d={`M2 ${y}H98`}
              stroke="hsl(var(--foreground) / 14%)"
              strokeWidth=".3"
              strokeDasharray="1 1"
            />
          ))}
          {path && <path fill="currentColor" opacity=".07" d={`${path} L98,38 H2 Z`} />}
          <path d={`M${x} 1V39`} stroke="hsl(var(--foreground))" strokeWidth=".35" />
        </>
      )}
      <path
        d={path ?? undefined}
        stroke="currentColor"
        strokeWidth={large ? 1.9 : 1.35}
        vectorEffect="non-scaling-stroke"
        fill="none"
        strokeLinejoin="round"
      />
      <Point
        cx={x}
        cy={y(interpolated)}
        r={large ? 1.4 : 4}
        fill="currentColor"
        stroke="hsl(var(--card))"
        strokeWidth={large ? 0.5 : 1}
      />
    </svg>
  )
}

export function ConditionRow({
  condition,
  scene,
  onHover,
}: {
  condition: Condition
  scene: Scene
  onHover?: (item: Condition | null) => void
}) {
  const { hour, onSelect, acknowledged } = scene
  const { color } = reading(condition, hour)
  const Icon = condition.icon
  return (
    <ResultRow
      className="cw-row"
      title={
        <span className="flex items-center gap-1.5">
          {condition.name}
          {acknowledged.includes(condition.id) && <Check size={14} aria-label="Acknowledged" />}
        </span>
      }
      leading={
        <span className="cw-icon" style={{ color: cssPictureColour(color), background: color + '18' }}>
          <Icon size={17} />
        </span>
      }
      subtitle={condition.site}
      trailing={
        <span className="flex items-center gap-3">
          <Trend condition={condition} hour={hour} />
          <RiskBadge condition={condition} hour={hour} />
        </span>
      }
      onMouseEnter={() => onHover?.(condition)}
      onMouseLeave={() => onHover?.(null)}
      onClick={() => onSelect(condition)}
    />
  )
}

export function ConditionCard({
  scene,
  condition,
  openPanel,
  pinned,
  onPin,
  onClose,
}: {
  scene: Scene
  condition: Condition
  openPanel?: () => void
  pinned: boolean
  onPin?: () => void
  onClose: () => void
}) {
  const { value, color } = reading(condition, scene.hour)
  const acknowledged = scene.acknowledged.includes(condition.id)
  const PinIcon = pinned ? PinOff : Pin
  const selected = scene.active === condition
  const details = selected && openPanel
  return (
    <MapPopupCard
      className="cw-card cw-glass"
      title={
        <span className="flex items-center gap-1.5">
          <span className="cw-dot" style={{ background: color }} />
          {condition.name}
        </span>
      }
      subtitle={condition.site}
      onClose={onClose}
      closeLabel="Close popup"
      headerActions={
        onPin && (
          <button
            className="cw-icon-btn"
            onClick={onPin}
            aria-pressed={pinned}
            aria-label={pinned ? 'Unpin reading' : 'Pin reading'}
            title={pinned ? 'Unpin reading' : 'Pin reading'}
          >
            <PinIcon size={14} />
          </button>
        )
      }
      actions={
        <>
          <button className="cw-btn" onClick={() => (details ? openPanel() : scene.onSelect(condition))}>
            {details ? (
              <>
                <ChevronRight size={14} />
                Details
              </>
            ) : (
              <>
                <Navigation size={14} />
                {selected ? 'Recenter' : 'Fly to'}
              </>
            )}
          </button>
          <button
            className="cw-btn cw-quiet"
            aria-pressed={acknowledged}
            onClick={() => scene.onAcknowledge(condition)}
          >
            {acknowledged && <Check size={13} />} {acknowledged ? 'Acknowledged' : 'Acknowledge'}
          </button>
        </>
      }
    >
      <div className="cw-metric">
        <div>
          <strong>{value}</strong> {condition.unit}
          <div>{condition.metric}</div>
        </div>
        <FigureMenu
          build={() =>
            plots.lines(condition.name, 'Hour', condition.unit, [
              { name: condition.site, points: condition.samples.map((v, i) => [i * 3, v]) },
            ])
          }
        >
          <Trend condition={condition} hour={scene.hour} />
        </FigureMenu>
      </div>
    </MapPopupCard>
  )
}
