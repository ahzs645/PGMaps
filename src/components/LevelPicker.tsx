import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { formatNumber } from '@/lib/format'
import {
  getStudyAreaLevelLabel,
  levelCoverage,
  levelRelation,
  levelSteps,
  shortLevelLabel,
  stepOfLevel,
  versionLabel,
  type BoundarySource,
  type RegionLevel,
} from '@/lib/studyArea'
import { cn } from '@/lib/utils'

const noCount = () => null

/**
 * The levels of a source, drawn as what they are (`levelRelation`): a ladder from the largest areas to the
 * smallest where they nest, a toggle where they are separate maps, and a slider where they only differ in size.
 */
export function LevelPicker({
  source,
  sourceLabel,
  level,
  count = noCount,
  sameHere = [],
  onChange,
}: {
  source: BoundarySource
  sourceLabel: string
  level: RegionLevel
  /** How many areas a level has, where it is known. Left out where a page draws only some of them. */
  count?: (level: RegionLevel) => number | null
  /** Versions this page draws no differently from their level, so not worth a choice. */
  sameHere?: readonly RegionLevel[]
  onChange: (level: RegionLevel) => void
}) {
  const relation = levelRelation(source)
  const steps = levelSteps(source)
  if (relation === 'single') return null
  if (relation === 'overlapping') {
    return (
      <OrderSlider
        key={level}
        label={`${sourceLabel} level`}
        // Smallest streams first, so further right is a larger river.
        levels={steps.map((step) => step.level).reverse()}
        level={level}
        count={count}
        onChange={onChange}
      />
    )
  }
  if (relation === 'choice') {
    return (
      <SegmentedControl
        label={`${sourceLabel} map`}
        size="sm"
        value={level}
        options={steps.map((step) => ({
          value: step.level,
          label: shortLevelLabel(step.level),
          title: getStudyAreaLevelLabel(step.level),
        }))}
        onChange={onChange}
      />
    )
  }

  const current = steps.find((step) => step.level === stepOfLevel(level))
  const versions = current?.variants.filter((variant) => !sameHere.includes(variant)) ?? []
  return (
    <div className="space-y-1.5">
      <div role="group" aria-label={`${sourceLabel} level`} className="flex flex-wrap items-center gap-y-1">
        {steps.map((step, index) => {
          const selected = step === current
          const total = count(step.level)
          const coverage = levelCoverage(source, step.level)
          return (
            <span key={step.level} className="inline-flex items-center">
              <button
                type="button"
                aria-pressed={selected}
                title={getStudyAreaLevelLabel(step.level)}
                onClick={() => {
                  if (!selected) onChange(step.level)
                }}
                className={cn(
                  'min-h-11 rounded-md border px-2 py-1 text-xs font-medium transition-colors md:min-h-7',
                  selected
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {shortLevelLabel(step.level)}
                {total !== null && (
                  <span className="ml-1 font-normal tabular-nums text-muted-foreground">
                    {formatNumber(total)}
                    {coverage && ` in ${coverage}`}
                  </span>
                )}
              </button>
              {/* After the button, so a ladder that wraps never starts a line with it. Only a level recorded inside
                  the one before it is a step down; the rest sit beside each other. */}
              {steps[index + 1] &&
                (steps[index + 1].inside.length > 0 ? (
                  <ChevronRight className="mx-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <span className="mx-1.5 h-4 w-px bg-border" aria-hidden="true" />
                ))}
            </span>
          )
        })}
      </div>
      {current && versions.length > 0 && (
        <SegmentedControl
          label={`${getStudyAreaLevelLabel(current.level)} version`}
          size="sm"
          value={level}
          options={[current.level, ...versions].map((value) => ({
            value,
            label: versionLabel(value),
            title: getStudyAreaLevelLabel(value),
          }))}
          onChange={onChange}
        />
      )}
    </div>
  )
}

/** Each stop is a file to load, so a level is opened when the thumb is let go, not at every stop on the way. */
function OrderSlider({
  label,
  levels,
  level,
  count,
  onChange,
}: {
  label: string
  levels: RegionLevel[]
  level: RegionLevel
  count: (level: RegionLevel) => number | null
  onChange: (level: RegionLevel) => void
}) {
  const [draft, setDraft] = useState(() => levels.indexOf(level))
  const shown = levels[draft] ?? level
  const total = count(shown)
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">{getStudyAreaLevelLabel(shown)}</span>
        {total !== null && (
          <span className="tabular-nums text-muted-foreground">
            {formatNumber(total)} {total === 1 ? 'area' : 'areas'}
          </span>
        )}
      </div>
      <Slider
        aria-label={label}
        min={0}
        max={levels.length - 1}
        step={1}
        value={[draft]}
        formatValue={(value) => getStudyAreaLevelLabel(levels[value] ?? level)}
        onValueChange={([value]) => setDraft(value)}
        onValueCommit={([value]) => {
          if (levels[value] !== level) onChange(levels[value])
        }}
      />
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{shortLevelLabel(levels[0])}</span>
        <span>{shortLevelLabel(levels[levels.length - 1])}</span>
      </div>
    </div>
  )
}
