/**
 * Save & export → VIA report → *Existing openings on the maps*: how the report's maps draw the existing openings
 * (`openingsMapStyle.ts`). Display only; the state is the page's, like the map style beside it.
 */
import { useState } from 'react'
import { CheckboxField, FORM_INPUT_CLASS, FormField, NumberField, SelectField } from '@/components/ui/form-field'
import {
  cutoffWords,
  DEFAULT_OPENINGS_MAP_OPTIONS,
  isDefaultOpeningsOptions,
  OPENINGS_COLOURINGS,
  OPENINGS_CUTOFFS,
  OPENINGS_MAPS,
  parseAgeBreaks,
  type OpeningsColouring,
  type OpeningsContext,
  type OpeningsCutoff,
  type OpeningsMapOptions,
} from './openingsMapStyle'

const SELECT_CLASS = 'w-full rounded-md border bg-background p-1'

export function ReportOpeningsOptions({
  value,
  context,
  onChange,
}: {
  value: OpeningsMapOptions
  context: OpeningsContext
  onChange: (next: OpeningsMapOptions) => void
}) {
  const [breaksText, setBreaksText] = useState(() => value.breaks.join(', '))
  const parsed = parseAgeBreaks(breaksText)
  const set = (patch: Partial<OpeningsMapOptions>) => onChange({ ...value, ...patch })
  const chooseCutoff = (kind: OpeningsCutoff['kind']) => {
    if (kind === 'age') set({ cutoff: { kind, years: context.greenUpAgeYears } })
    else if (kind === 'year') set({ cutoff: { kind, year: context.referenceYear - context.greenUpAgeYears } })
    else set({ cutoff: { kind } })
  }
  const needsYear =
    value.colouring === 'age-classes' ||
    value.colouring === 'green-up' ||
    value.colouring === 'breaks' ||
    ['green-up', 'age', 'year'].includes(value.cutoff.kind)
  const cutoff = cutoffWords(value.cutoff, context)

  return (
    <fieldset className="grid gap-2 rounded-md border p-2 text-xs">
      <legend className="px-1 text-muted-foreground">Existing openings on the maps</legend>
      <SelectField
        label="Colour"
        className={SELECT_CLASS}
        value={value.colouring}
        onChange={(event) => set({ colouring: event.target.value as OpeningsColouring })}
        hint={`Ages are counted from the assessment year, ${context.referenceYear}; the green-up age is ${context.greenUpAgeYears} years.`}
      >
        {OPENINGS_COLOURINGS.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </SelectField>
      {value.colouring === 'breaks' && (
        <FormField
          label="Class ages, years"
          error={'error' in parsed ? parsed.error : undefined}
          hint="Each class's oldest age, youngest first: “10, 20, 30” draws 0–10, 11–20, 21–30 and over 30."
        >
          <input
            aria-label="Class ages, years"
            className={FORM_INPUT_CLASS}
            value={breaksText}
            onChange={(event) => {
              setBreaksText(event.target.value)
              const next = parseAgeBreaks(event.target.value)
              if ('breaks' in next) set({ breaks: next.breaks })
            }}
          />
        </FormField>
      )}
      <SelectField
        label="Show"
        className={SELECT_CLASS}
        value={value.cutoff.kind}
        onChange={(event) => chooseCutoff(event.target.value as OpeningsCutoff['kind'])}
        hint={cutoff ? `Only openings ${cutoff}; the legend says so.` : 'Every existing opening in the scene.'}
      >
        {OPENINGS_CUTOFFS.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </SelectField>
      {value.cutoff.kind === 'age' && (
        <NumberField
          label="Harvested within"
          unit="years"
          min={0}
          max={200}
          value={value.cutoff.years}
          onValueChange={(years) => set({ cutoff: { kind: 'age', years } })}
        />
      )}
      {value.cutoff.kind === 'year' && (
        <NumberField
          label="Harvested in or after"
          min={1800}
          max={context.referenceYear}
          value={value.cutoff.year}
          onValueChange={(year) => set({ cutoff: { kind: 'year', year } })}
        />
      )}
      {needsYear && (
        <CheckboxField
          label="Draw openings with no recorded harvest year, in grey"
          checked={value.unknownYear === 'show'}
          onCheckedChange={(checked) => set({ unknownYear: checked ? 'show' : 'hide' })}
        />
      )}
      {!needsYear && value.unknownYear === 'hide' && (
        <CheckboxField
          label="Draw openings with no recorded harvest year"
          checked={false}
          onCheckedChange={(checked) => set({ unknownYear: checked ? 'show' : 'hide' })}
        />
      )}
      <FormField label="On these maps" group>
        <div className="grid gap-1">
          {OPENINGS_MAPS.map((map) => (
            <CheckboxField
              key={map.id}
              label={map.label}
              description={map.hint}
              checked={value.maps.includes(map.id)}
              onCheckedChange={(checked) =>
                set({
                  maps: checked
                    ? OPENINGS_MAPS.map((entry) => entry.id).filter((id) => id === map.id || value.maps.includes(id))
                    : value.maps.filter((id) => id !== map.id),
                })
              }
            />
          ))}
        </div>
      </FormField>
      <p className="text-muted-foreground">
        A map left unticked draws its openings in one colour, as before. These choices change only the pictures, never
        line c or a figure.
      </p>
      {!isDefaultOpeningsOptions(value) && (
        <button
          type="button"
          className="justify-self-start text-primary underline-offset-2 hover:underline"
          onClick={() => {
            setBreaksText(DEFAULT_OPENINGS_MAP_OPTIONS.breaks.join(', '))
            onChange(DEFAULT_OPENINGS_MAP_OPTIONS)
          }}
        >
          Back to one colour on every map
        </button>
      )}
    </fieldset>
  )
}
