import { useAtom } from '@effect/atom-react'
import { useState } from 'react'
import { SearchableSelectField } from '@pgmaps/geo-toolkit/ui'
import { Button } from '@/components/ui/button'
import {
  CheckboxField,
  FORM_ROW_INPUT_CLASS,
  FormField,
  NullableNumberField,
  NumberField,
  SelectField,
} from '@/components/ui/form-field'
import {
  areaId,
  areaLabel,
  FACTORY,
  OFFER_TARGET,
  RANGES,
  USUAL,
  type MyDefaults,
} from '@/lib/forestry/myDefaults/defaults'
import { areasAtom, chooseArea, useMyDefaults, useSetMyDefaults } from '@/lib/forestry/myDefaults/web'
import { cn } from '@/lib/utils'
import { MAX_ROAD_WIDTH_M } from '@/lib/forestry/planRoad'
import { Opens } from './Opens'
import { automaticAtom } from './state/web'
import { useRead } from '@/lib/state/web/hooks'

const ASSUMED: { id: keyof typeof RANGES; label: string; unit: string; hint: string }[] = [
  {
    id: 'beside',
    label: 'Openings count as beside each other within',
    unit: 'm',
    hint: 'The regulation gives no distance. Up to 500 m, which is as far as neighbours are read.',
  },
  {
    id: 'greenUp',
    label: 'An opening is grown up after',
    unit: 'years',
    hint: 'The rule asks for trees 3 m tall. Use the age they reach that where you work.',
  },
  {
    id: 'recovery',
    label: 'A watershed recovers over',
    unit: 'years',
    hint: 'For clearing in a watershed (ECA), in a straight line. The Watershed ECA tool starts from it too.',
  },
]

/** The area named in a person's defaults, and every other number they changed, in a few words. */
function summary({ area, fsp, assume }: MyDefaults) {
  const changed = ASSUMED.filter(({ id }) => assume[id] !== USUAL[id]).length + (assume.roadWidth ? 1 : 0)
  return [
    area ? areaLabel(area) : 'no area set',
    fsp && 'FSP ' + fsp,
    changed && `${changed} ${changed === 1 ? 'assumption' : 'assumptions'} changed`,
  ]
    .filter(Boolean)
    .join(' · ')
}

function MyArea() {
  const { area } = useMyDefaults()
  const { data: areas, loading, error, retry } = useRead(areasAtom)
  const value = area ? areaId(area) : null
  // An area the list does not name, or that could not be read, still shows by its own name.
  const listed = areas?.some((a) => areaId(a) === value) || !area ? (areas ?? []) : [area, ...(areas ?? [])]
  const options = listed.map((a) => ({ id: areaId(a), label: areaLabel(a), detail: a.office }))
  return (
    <div className="space-y-1">
      <SearchableSelectField
        label="My area"
        allLabel={loading ? 'Reading the areas…' : 'No area set'}
        value={value}
        options={options}
        disabled={!areas}
        onValueChange={(id) => chooseArea(listed.find((a) => areaId(a) === id))}
      />
      {error && !loading && (
        <p role="alert" className="text-xs text-destructive">
          Could not read the list of areas.{' '}
          <button type="button" className="underline" onClick={retry}>
            Try again
          </button>
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        A timber supply area or a BCTS operating area. The list of all blocks opens on it, and so do maps with nothing
        on them yet.
      </p>
    </div>
  )
}

function Form() {
  const mine = useMyDefaults()
  const set = useSetMyDefaults()
  const [plan, setPlan] = useState(mine.fsp ?? '')
  const [automatic, setAutomatic] = useAtom(automaticAtom)
  const bad = plan.trim() !== '' && !/^\d{1,6}$/.test(plan.trim())
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <MyArea />
        <FormField
          label="My stewardship plan (FSP number)"
          description="Used where several plans cover a block. You can still choose another for a block."
          error={bad ? 'Enter the plan’s number, such as 643.' : undefined}
        >
          <input
            className={FORM_ROW_INPUT_CLASS}
            inputMode="numeric"
            value={plan}
            onChange={(e) => {
              setPlan(e.target.value)
              const number = e.target.value.trim()
              if (number === '' || /^\d{1,6}$/.test(number)) set({ ...mine, fsp: number || undefined })
            }}
          />
        </FormField>
      </div>
      <CheckboxField
        label="Check blocks automatically"
        description="Sends the block’s outline to the BC Data Catalogue’s map services, and a box round it to Natural Resources Canada for ground heights. Never its name."
        checked={automatic}
        onCheckedChange={setAutomatic}
      />
      <CheckboxField
        label="Show what I already know"
        description="Lists the stewardship plan and the other orders on the unit with the rest. They always show when the block falls short of one."
        checked={!!mine.showKnown}
        onCheckedChange={(on) => set({ ...mine, showKnown: on || undefined })}
      />
      <CheckboxField
        label="Flag big-treed old growth"
        description="Counts proposed big-treed deferral areas as something to settle. Ancient forest and remnants always count."
        checked={!!mine.bigTreed}
        onCheckedChange={(on) => set({ ...mine, bigTreed: on || undefined })}
      />
      <fieldset className="space-y-3">
        <legend className="font-semibold">What the answers assume</legend>
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ASSUMED.map(({ id, label, unit, hint }) => (
            <NumberField
              key={id}
              label={label}
              unit={unit}
              min={RANGES[id][0]}
              max={RANGES[id][1]}
              step={1}
              value={mine.assume[id]}
              description={hint}
              onValueChange={(n) => set({ ...mine, assume: { ...mine.assume, [id]: Math.round(n) } })}
            />
          ))}
          <NullableNumberField
            label="A road with no width of its own takes"
            unit="m"
            min={0.5}
            max={MAX_ROAD_WIDTH_M}
            step={0.5}
            value={mine.assume.roadWidth ?? null}
            description="From the top of the cut to the toe of the fill. Optional: without it, PGMaps asks for each road."
            onValueChange={(n) => set({ ...mine, assume: { ...mine.assume, roadWidth: n ?? undefined } })}
          />
        </div>
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="font-semibold">Suggested cut years start from</legend>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          <NumberField
            label="Years to spread over"
            min={1}
            max={40}
            step={1}
            value={mine.spread}
            onValueChange={(n) => set({ ...mine, spread: Math.round(n) })}
          />
          <SelectField
            className={FORM_ROW_INPUT_CLASS}
            label="Even out"
            value={mine.even}
            onValueChange={(v) => set({ ...mine, even: v as MyDefaults['even'] })}
          >
            <option value="area">Hectares</option>
            <option value="volume">Timber volume</option>
          </SelectField>
          <NullableNumberField
            label="Watershed ceiling"
            unit="%"
            min={1}
            max={100}
            step={1}
            value={mine.ceiling ?? null}
            description="Used where no order sets one. Optional."
            onValueChange={(n) => set({ ...mine, ceiling: n ?? undefined })}
          />
        </div>
      </fieldset>
      {(mine.area?.kind === 'bcts' || mine.offerTarget) && (
        <NullableNumberField
          label="Timber to offer each fiscal year"
          unit="m³"
          min={OFFER_TARGET[0]}
          max={OFFER_TARGET[1]}
          step={1}
          value={mine.offerTarget ?? null}
          description="Timber sales on this page are added up against it, April to March. Optional."
          onValueChange={(n) => set({ ...mine, offerTarget: n === null ? undefined : Math.round(n) })}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            // The area, plan and target are your own; the button puts back PGMaps' numbers only.
            set({
              ...FACTORY,
              area: mine.area,
              fsp: mine.fsp,
              offerTarget: mine.offerTarget,
              showKnown: mine.showKnown,
              bigTreed: mine.bigTreed,
            })
          }}
        >
          Use PGMaps’ own numbers
        </Button>
        <p className="min-w-0 flex-1 basis-64 text-xs text-muted-foreground">
          Saved in this browser as you type, for every project. Answers and reports say which number they used. A number
          an order or plan sets always comes first.
        </p>
      </div>
    </div>
  )
}

/** What this person works with every time: their area, their plan and what the answers take for granted. */
export function Defaults({ className }: { className?: string }) {
  const mine = useMyDefaults()
  return (
    <section aria-label="My defaults" className={cn('mb-4 flex flex-wrap items-center gap-2 text-sm ', className)}>
      <p className="min-w-0">
        <span className="font-medium">My defaults</span>
        <span className="text-muted-foreground"> · {summary(mine)}</span>
      </p>
      {/* The list of areas is read only once somebody looks. */}
      <Opens label="Change" title="My defaults" size="xl" aria-label="Change my defaults">
        <Form />
      </Opens>
    </section>
  )
}
