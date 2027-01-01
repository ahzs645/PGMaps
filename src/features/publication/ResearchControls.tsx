import { useState } from 'react'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { designsFor, DESIGNS, STUDIES, type Design } from './designs'
import { measures, type FigureOptions, type PublicationSource } from './model'

interface Props {
  source: PublicationSource
  options: FigureOptions
  update: (patch: Partial<FigureOptions>) => void
}

export function FigureDesign({
  source,
  design,
  onChange,
}: {
  source: PublicationSource
  design: Design
  onChange: (value: Design) => void
}) {
  const available = designsFor(
    source,
    measures(source).map((a) => a.key),
  )
  if (available.length < 2) return null
  const ref = design === 'map' ? undefined : STUDIES[design]
  return (
    <>
      <SelectField label="Figure style" value={design} onChange={(e) => onChange(e.target.value as Design)}>
        {available.map((id) => (
          <option key={id} value={id}>
            {DESIGNS[id]}
          </option>
        ))}
      </SelectField>
      {!ref && (
        <p className="text-xs leading-5 text-muted-foreground">
          Styles depend on the layer. Use two measures for curves, three for paired plots or polygons for area shares.
        </p>
      )}
      {ref && (
        <p className="text-xs leading-5 text-muted-foreground">
          {ref.hint}{' '}
          <a href={`https://doi.org/${ref.doi}`} className="underline" target="_blank" rel="noopener noreferrer">
            {ref.citation}
          </a>
        </p>
      )}
    </>
  )
}

export function GraphFields({ source, options: o, update }: Props) {
  const numeric = measures(source)
  return (
    <>
      <SelectField
        label={o.design !== 'regression' ? 'Second measure' : 'First predictor (log scale)'}
        value={o.secondField}
        onChange={(e) => update({ secondField: e.target.value })}
      >
        {numeric.map((a) => (
          <option key={a.key} value={a.key}>
            {a.label}
          </option>
        ))}
      </SelectField>
      {o.design === 'seasonal' && (
        <SelectField
          label="Period or week"
          value={o.groupField}
          onChange={(e) => update({ groupField: e.target.value })}
        >
          <option value="">Choose a period</option>
          {source.attributes.map((a) => (
            <option key={a.key} value={a.key}>
              {a.label}
            </option>
          ))}
        </SelectField>
      )}
      {o.design === 'regression' && (
        <>
          <SelectField
            label="Second predictor (linear scale)"
            value={o.thirdField}
            onChange={(e) => update({ thirdField: e.target.value })}
          >
            {numeric.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Colour groups"
            value={o.groupField}
            onChange={(e) => update({ groupField: e.target.value })}
          >
            <option value="">All observations</option>
            {source.attributes.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </SelectField>
        </>
      )}
    </>
  )
}

export function ClassFields({ source, options: o, update }: Props) {
  const [draft, setDraft] = useState<{ text: string; values: number[] }>()
  const custom = (text: string) => {
    const values = text.trim() ? text.split(',').map((s) => (s.trim() ? Number(s) : Number.NaN)) : []
    setDraft({ text, values })
    update({ breaks: values })
  }
  return (
    <>
      {source.geometry === 'fill' && o.method === 'graduated' && (
        <SelectField label="Class labels" value={o.classField} onChange={(e) => update({ classField: e.target.value })}>
          <option value="">Numeric ranges</option>
          {source.attributes.map((a) => (
            <option key={a.key} value={a.key}>
              {a.label}
            </option>
          ))}
        </SelectField>
      )}
      <FormField label="Legend title">
        <input
          className={FORM_INPUT_CLASS}
          value={o.legendTitle}
          placeholder="Use the field name"
          maxLength={60}
          onChange={(e) => update({ legendTitle: e.target.value })}
        />
      </FormField>
      <FormField
        label="Custom breaks"
        description="Optional comma-separated thresholds. Each value starts a new class."
      >
        <input
          className={FORM_INPUT_CLASS}
          value={draft?.values === o.breaks ? draft.text : o.breaks.join(', ')}
          placeholder="e.g. 10, 25, 50"
          onChange={(e) => custom(e.target.value)}
        />
      </FormField>
    </>
  )
}
