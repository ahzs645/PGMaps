/**
 * When to look at the sky: the year, day and time, buttons to the days alignments are built on, and the day's
 * risings and settings against the skyline, each a button that puts the disc there. Holds nothing itself: the page
 * keeps the moment, the part of the disc and what is shown.
 */
import { useMemo } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import {
  astronomicalYear,
  daysInYear,
  julianDayFromMs,
  obliquity,
  type DiscLimb,
} from '@pgmaps/geo-toolkit/calculations/ancient-sky'
import { cardinalDirection } from '@pgmaps/geo-toolkit/calculations/bearings'
import { Button } from '@/components/ui/button'
import { FormField, NumberField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { insetBox } from '@/components/ui/inset-box'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { ToggleRow } from '@/components/ui/toggle-row'
import { cn } from '@/lib/utils'
import {
  changeMoment,
  clockIsNominal,
  clockLabel,
  dayEvents,
  dayLabels,
  FIRST_YEAR,
  jumpTo,
  LAST_YEAR,
  limbLabel,
  momentAt,
  offsetLabel,
  type SkyJump,
  type SkyMoment,
  type SkyShow,
  type SkyState,
  type Skyline,
} from './skyState'
import { ARC_DASH, ARC_WIDTH, DAY_PATH_WIDTH, MOON_STROKE, SUN_STROKE } from './skyStyle'

export interface SkyControlsProps {
  sky: SkyState
  onMoment: (moment: SkyMoment) => void
  /** Which part of the disc meets the skyline in the list of risings and settings. */
  limb: DiscLimb
  onLimb: (limb: DiscLimb) => void
  show: SkyShow
  onShow: (show: SkyShow) => void
  /** The skyline from where the person stands; without one the list is for a level horizon, and says so. */
  skyline?: Skyline
  className?: string
}

const JUMPS: readonly { jump: SkyJump; label: string }[] = [
  { jump: 'june-solstice', label: 'June solstice' },
  { jump: 'december-solstice', label: 'December solstice' },
  { jump: 'march-equinox', label: 'March equinox' },
  { jump: 'september-equinox', label: 'September equinox' },
  { jump: 'major-standstill', label: 'Major standstill' },
  { jump: 'minor-standstill', label: 'Minor standstill' },
]

const LIMBS = [
  { value: 'gleam', label: 'Gleam', title: 'The top edge: first gleam at rising, last gleam at setting' },
  { value: 'half', label: 'Half orb', title: 'The centre of the disc' },
  { value: 'full', label: 'Full orb', title: 'The bottom edge: the whole disc just clear of the ground' },
] as const

const ERAS = [
  { value: 'BC', label: 'BC' },
  { value: 'AD', label: 'AD' },
] as const

const degrees = (value: number) => {
  const text = Math.abs(value).toFixed(1)
  return `${value < 0 && text !== '0.0' ? '−' : ''}${text}°`
}

/** A stroke of the line a switch turns on, so the switches are the drawing's key. */
function LineKey({ body, width, dashed }: { body: 'sun' | 'moon'; width: number; dashed?: boolean }) {
  return (
    <line
      x1={0}
      x2={24}
      className={body === 'sun' ? SUN_STROKE : MOON_STROKE}
      strokeWidth={width}
      strokeDasharray={dashed ? ARC_DASH : undefined}
    />
  )
}

function KeyLines({ children }: { children: [React.ReactNode, React.ReactNode] }) {
  return (
    <svg width={24} height={16} className="fixed-palette" aria-hidden="true">
      <g transform="translate(0 4)">{children[0]}</g>
      <g transform="translate(0 12)">{children[1]}</g>
    </svg>
  )
}

function SkySwitches({ sky, show, onShow }: Pick<SkyControlsProps, 'sky' | 'show' | 'onShow'>) {
  const flip = (key: keyof SkyShow) => ({
    active: show[key],
    tone: 'primary' as const,
    onClick: () => onShow({ ...show, [key]: !show[key] }),
  })
  return (
    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" role="group" aria-label="Shown in the sky">
      <ToggleRow
        {...flip('dayPaths')}
        label="The day’s paths"
        description="Sun and Moon"
        leading={
          <KeyLines>
            <LineKey body="sun" width={DAY_PATH_WIDTH} />
            <LineKey body="moon" width={DAY_PATH_WIDTH} />
          </KeyLines>
        }
      />
      <ToggleRow
        {...flip('sunArcs')}
        label="Solstice paths"
        description="Equinox dashed"
        leading={
          <KeyLines>
            <LineKey body="sun" width={ARC_WIDTH} />
            <LineKey body="sun" width={ARC_WIDTH} dashed />
          </KeyLines>
        }
      />
      <ToggleRow
        {...flip('moonArcs')}
        label="Standstill paths"
        description="Minor dashed"
        leading={
          <KeyLines>
            <LineKey body="moon" width={ARC_WIDTH} />
            <LineKey body="moon" width={ARC_WIDTH} dashed />
          </KeyLines>
        }
      />
      <ToggleRow
        {...flip('stars')}
        label="Stars"
        description={sky.darkness > 0 ? 'To magnitude 5' : 'Hidden by day'}
        leading={
          <svg width={24} height={16} className="fill-current" aria-hidden="true">
            <circle cx={5} cy={9} r={2.6} />
            <circle cx={13} cy={5} r={1.4} />
            <circle cx={19} cy={11} r={1} />
          </svg>
        }
      />
    </div>
  )
}

export function SkyControls({ sky, onMoment, limb, onLimb, show, onShow, skyline, className }: SkyControlsProps) {
  const { moment, clock, dayStart, observer } = sky
  const change = (part: Partial<SkyMoment>) => onMoment(changeMoment(moment, part))
  const era = moment.year > 0 ? 'AD' : 'BC'
  const written = moment.year > 0 ? moment.year : 1 - moment.year
  const day = dayLabels(moment)
  const { events, missing } = useMemo(
    () => dayEvents({ dayStart, observer, clock }, skyline, limb),
    [dayStart, observer, clock, skyline, limb],
  )

  return (
    <div className={cn('min-w-0 space-y-4 text-xs', className)}>
      <div className="space-y-3" role="group" aria-label="When">
        <div className="flex items-end gap-2">
          <NumberField
            label="Year"
            value={written}
            min={1}
            max={era === 'BC' ? 1 - FIRST_YEAR : LAST_YEAR}
            step={1}
            fieldClassName="min-w-0 flex-1"
            onValueChange={(year) => change({ year: astronomicalYear(year, era) })}
          />
          <SegmentedControl
            label="Era"
            value={era}
            options={ERAS}
            fullWidth={false}
            onChange={(next) => change({ year: astronomicalYear(written, next) })}
          />
          <Button
            variant="outline"
            size="field"
            touchSize="default"
            onClick={() => onMoment(momentAt(julianDayFromMs(Date.now()), clock))}
          >
            Now
          </Button>
        </div>
        <FormField
          group
          label={
            <span className="flex justify-between gap-2">
              Day <span className="font-medium tabular-nums text-foreground">{day.modern}</span>
            </span>
          }
          hint={day.julian ? `${day.julian} in the Julian calendar` : undefined}
        >
          <Slider
            className="h-6"
            aria-label="Day of the year"
            min={1}
            max={daysInYear(moment.year)}
            step={1}
            value={[moment.dayOfYear]}
            onValueChange={([dayOfYear]) => change({ dayOfYear })}
          />
        </FormField>
        <FormField
          group
          label={
            <span className="flex justify-between gap-2">
              Time, {clock.label} ({offsetLabel(clock.offsetMinutes)})
              <span className="font-medium tabular-nums text-foreground">{clockLabel(moment.minutes)}</span>
            </span>
          }
        >
          <Slider
            className="h-6"
            aria-label="Time of day"
            min={0}
            max={1439}
            step={1}
            value={[Math.min(1439, Math.round(moment.minutes))]}
            onValueChange={([minutes]) => change({ minutes })}
          />
        </FormField>
        {clockIsNominal(moment.year) && (
          <p className="text-muted-foreground">
            Clock times this far back are nominal.{' '}
            <InfoTip label="Why the clock is nominal">
              The Earth’s spin has slowed by an amount known only roughly before eclipses were written down, by perhaps
              an hour or more in 2500 BC. Trust the paths and the bearings where things rise and set. The hour is a
              label, and the Moon’s place at that hour shifts with it. Days are in the modern calendar run backwards, so
              the solstices keep their dates. The Earth’s axis leaned {obliquity(dayStart).toFixed(2)}° this year.
            </InfoTip>
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <p className="flex items-center gap-1 text-muted-foreground">
          Go to a rising
          <InfoTip label="About the quick buttons">
            Each button goes to the sunrise of that solstice or equinox in the year chosen. The standstill buttons go to
            the nearest major or minor standstill, which come every 18.6 years, and to the rising of the Moon at its
            furthest north. It is at its furthest south about two weeks before or after.
          </InfoTip>
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {JUMPS.map(({ jump, label }) => (
            <Button
              key={jump}
              variant="outline"
              size="xs"
              touchSize="default"
              className="whitespace-normal"
              onClick={() => onMoment(jumpTo(jump, sky, skyline, limb))}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-muted-foreground">
          Rising and setting on {day.modern}, {skyline ? 'against the skyline' : 'over a level horizon'}
        </p>
        <SegmentedControl
          label="Part of the disc on the skyline"
          size="sm"
          value={limb}
          options={LIMBS}
          onChange={onLimb}
        />
        {events.length > 0 && (
          <ul className={cn(insetBox({ padding: 'none', hoverRows: true }), 'divide-y')}>
            {events.map((event) => {
              const Arrow = event.rising ? ArrowUp : ArrowDown
              return (
                <li key={event.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring touch:min-h-11"
                    onClick={() => onMoment(event.moment)}
                  >
                    <Arrow className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-foreground">{event.label}</span>
                      <span className="block text-2xs text-muted-foreground">{limbLabel(limb, event.rising)}</span>
                    </span>
                    <span className="text-right tabular-nums">
                      <span className="block font-medium text-foreground">
                        {event.contact.bearing.toFixed(1)}° {cardinalDirection(event.contact.bearing)}
                      </span>
                      <span className="block text-2xs text-muted-foreground">
                        {skyline ? `skyline ${degrees(event.contact.altitude)}` : 'level'}
                      </span>
                    </span>
                    <span className="w-11 text-right tabular-nums text-muted-foreground">
                      {clockLabel(event.moment.minutes)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {missing.map((line) => (
          <p key={line} className="text-muted-foreground">
            {line}
          </p>
        ))}
      </div>

      <SkySwitches sky={sky} show={show} onShow={onShow} />
    </div>
  )
}
