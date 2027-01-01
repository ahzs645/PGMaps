import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  CircleGauge,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Wind,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  dial,
  haul,
  loadOf,
  maxTension,
  packCapacity,
  packOptions,
  stakeOrder,
  windFrom,
  type Challenge,
} from './core/fieldwork'
import type { Run } from './core/drive'
import type { TripController } from './controller'
import './fieldwork.css'

type Props = { r: Run; driver: TripController }
type FieldProps = Props & { game: Challenge }

function Action({
  driver,
  n,
  label,
  icon: Icon,
  primary = false,
}: {
  driver: TripController
  n: number
  label: string
  icon: LucideIcon
  primary?: boolean
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={primary ? 'ms-primary' : 'ms-choice'}
      onClick={() => driver.answer(n - 1)}
      title={label + ' (' + n + ')'}
      aria-label={label}
      aria-keyshortcuts={String(n)}
    >
      <kbd>{n}</kbd>
      <Icon />
      <span>{label}</span>
    </Button>
  )
}

const corners = ['top left', 'top right', 'bottom right', 'bottom left']
function Stakes({ r, driver }: Props) {
  const order = stakeOrder(r.index)
  const marked = order[r.pegs]
  return (
    <div className="ms-work">
      <div className="ms-stake-layout">
        <div className="ms-footprint">
          <svg viewBox="0 0 150 96" aria-hidden="true">
            <path
              d="M 25 12 L 125 84 M 25 84 L 125 12"
              fill="none"
              stroke="#e9c381"
              strokeWidth="1.2"
              strokeDasharray="3 4"
            />
            <path d="M 45 21 Q 75 12 105 21 L 111 72 Q 75 82 39 72 Z" fill="#c8561c" stroke="#ffaf62" strokeWidth="2" />
            <path d="M 45 21 L 111 72 L 75 47 L 39 72 Z" fill="#ea7832" />
            <path d="M 45 21 L 111 72 M 105 21 L 39 72" stroke="#ffd089" fill="none" strokeWidth="2" />
            <path d="M 54 76 Q 75 49 96 76 L 75 80 Z" fill="#431f1e" />
          </svg>
          {corners.map((where, i) => {
            const set = order.slice(0, r.pegs).includes(i)
            return (
              <Button
                key={where}
                variant="ghost"
                size="icon-sm"
                data-state={set ? 'fixed' : i === marked ? 'next' : 'free'}
                aria-label={'Peg ' + (i + 1) + ' · ' + where + (i === marked ? ' · next' : '')}
                disabled={set}
                aria-keyshortcuts={String(i + 1)}
                onClick={() => driver.answer(i)}
              >
                {set ? <Check /> : i + 1}
              </Button>
            )
          })}
        </div>
        <div className="ms-wind">
          <span>
            <Wind />
            {windFrom[order[0]]} wind
          </span>
          <b>Stake {marked + 1}</b>
          <span>{r.pegs} / 4 set</span>
        </div>
      </div>
    </div>
  )
}

function Align({ r, game, driver }: FieldProps) {
  const angle = dial(r) * 30
  const chain = game === 'chain'
  const ready = angle === 0
  const hint = ready ? 'Aligned' : angle <= 180 ? 'Turn left' : 'Turn right'
  return (
    <div className="ms-work">
      <div className="ms-shop">
        <svg viewBox="0 0 108 108" aria-hidden="true">
          <circle cx="54" cy="54" r="48" fill="#1f2726" stroke="#f4efd330" strokeWidth="1.5" />
          <circle
            cx="54"
            cy="54"
            r="43"
            fill="none"
            stroke="#65716f"
            strokeWidth="3.5"
            pathLength="120"
            strokeDasharray="1 9"
          />
          <path d="M47 1H61L54 13Z" fill="var(--ms-mint)" />
          <g transform={'rotate(' + angle + ',54,54)'}>
            {chain &&
              Array.from({ length: 12 }, (_, i) => (
                <rect
                  key={i}
                  x={49}
                  y={14}
                  width={10}
                  height={13}
                  rx={3}
                  fill="#a89d89"
                  transform={'rotate(' + i * 30 + ',54,54)'}
                />
              ))}
            <circle cx="54" cy="54" r="33" fill="#504f49" stroke="#aaa38e" strokeWidth={chain ? 4 : 8} />
            <circle cx="54" cy="54" r="24.5" fill="#343a39" stroke="#d9c29c" strokeWidth="1.5" />
            {game === 'spacer' ? (
              <path
                d="M 39 40 L 69 40 L 75 54 L 69 68 L 39 68 L 33 54 Z"
                stroke="#beb39f"
                strokeWidth="5"
                fill="#4a4641"
              />
            ) : (
              Array.from({ length: 6 }, (_, i) => (
                <circle key={i} cx={54} cy={37} r={4.2} fill="#161c1e" transform={'rotate(' + i * 60 + ',54,54)'} />
              ))
            )}
            <path
              d="M54 18L54 29"
              stroke={ready ? 'var(--ms-mint)' : 'var(--ms-yellow)'}
              strokeWidth="7"
              strokeLinecap="round"
            />
            <circle cx="54" cy="54" r="9" fill="#151919" stroke="#e6cd99" strokeWidth="2.5" />
          </g>
        </svg>
        <div className="ms-alignment" data-ready={ready}>
          <span>{chain ? 'Sprocket' : game === 'spacer' ? 'Spacer' : 'Pulley'}</span>
          <b>{Math.min(angle, 360 - angle)}°</b>
          <span>{hint}</span>
        </div>
      </div>
      <div className="ms-operate">
        <Action driver={driver} n={1} label="Left" icon={RotateCcw} />
        <Action driver={driver} n={2} label="Right" icon={RotateCw} />
        <Action driver={driver} n={3} label="Fit" icon={CheckCircle2} primary={ready} />
      </div>
    </div>
  )
}

function Winch({ r, driver }: Props) {
  const next = haul(r)
  const danger = r.work + next > maxTension
  return (
    <div className="ms-work">
      <div className="ms-pull">
        <div>
          <CircleGauge /> Tension · {r.work}% <b>{danger ? 'Ease off' : 'Pull +' + next + '%'}</b>
        </div>
        <div
          className="ms-tension"
          role="meter"
          aria-label="Winch tension"
          aria-valuenow={r.work}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ left: r.work + '%' }} />
        </div>
        <div>
          <ArrowDownToLine /> Out of rut <b>{r.pull}%</b>
        </div>
        <div className="ms-recovered">
          <i style={{ width: r.pull + '%' }} />
        </div>
      </div>
      <div className="ms-operate">
        <Action driver={driver} n={1} label="Pull" icon={Plus} primary={!danger} />
        <Action driver={driver} n={2} label="Ease off" icon={Minus} primary={danger} />
      </div>
    </div>
  )
}

function Load({ r, driver }: Props) {
  const weight = loadOf(r.work)
  return (
    <div className="ms-work">
      <div className="ms-load">
        {packOptions.map(([label, kg], i) => (
          <Button
            key={label}
            variant="ghost"
            size="sm"
            className="ms-choice"
            aria-pressed={!!(r.work & (1 << i))}
            onClick={() => driver.answer(i)}
            aria-keyshortcuts={String(i + 1)}
          >
            <kbd>{i + 1}</kbd>
            {label}
            <span>{kg} kg</span>
          </Button>
        ))}
      </div>
      <div className="ms-operate">
        <span data-heavy={weight > packCapacity}>
          {weight} / {packCapacity} kg
        </span>
        <Action driver={driver} n={7} label="Pack" icon={Check} primary />
      </div>
    </div>
  )
}

export function Fieldwork(props: FieldProps) {
  switch (props.game) {
    case 'tent':
      return <Stakes {...props} />
    case 'pack':
      return <Load {...props} />
    case 'winch':
      return <Winch {...props} />
    default:
      return <Align {...props} />
  }
}
