import { useId, useMemo, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CollapsibleSection } from '@/components/ui/map-panels'
import { Section } from '../../DisplayControls'
import { NAZKO } from '../../cloud'
import type { SceneController } from '../../useScene'
import { num } from '../../viewState'
import { isRevelstoke } from '../related/surveys'
import { attributeInventory, type InventoryField } from './distribution'
import { DistributionView, MiniChart, rangeText } from './DistributionView'

/** The named model dimensions are documented in the 3Dtrees importers, not generic LAS fields. */
function sourceField(f: InventoryField, cloudId: string) {
  const id = f.model?.id
  if ((cloudId !== NAZKO && !isRevelstoke(cloudId)) || (id !== 'fm' && id !== 'sat')) return
  const suffix = id.toUpperCase()
  const names: Record<string, string> = {
    instance: 'PredInstance_' + suffix,
    semantic: 'PredSemantic_' + suffix,
    score: 'PredScore_' + suffix,
    species: 'species_id_' + suffix,
    probability: 'species_prob_' + suffix,
    colorId: 'coloring_id_' + id,
  }
  return names[f.key]
}

const fieldNotes: Record<string, string> = {
  elevation: 'Elevation in the source vertical reference.',
  agreement: 'Indicates which models assigned a segment to each return. Segment IDs are independent.',
  instance: 'Counts show returns per segment ID. Colours may repeat across IDs.',
  colorId:
    'Group zero marks the background. Display groups can share colours across multiple segments. Use tree segments to inspect individual IDs.',
  gps: 'GPS seconds as recorded. No time reference conversion was applied.',
}

function description(f: InventoryField, c: SceneController) {
  const { cloud } = c
  if (f.key === 'scan' && (cloud.local?.rawScanAngle || isRevelstoke(cloud.id)))
    return 'Raw scan angle values. The conversion to degrees is unverified.'
  if (isRevelstoke(cloud.id)) {
    if (f.key === 'gps')
      return 'Adjusted standard GPS time in seconds as recorded. The acquisition summary gives the UTC flight window.'
    if (f.key === 'intensity')
      return 'The two surveys use different intensity scales. Raw brightness values cannot be compared directly across dates.'
  }
  if (f.projected) {
    const axis = f.key === 'east' ? 'X' : 'Y'
    return (
      (cloud.crs ? 'Projected ' + axis + ' · EPSG:' + cloud.crs : 'Source ' + axis + ' · local metric frame') +
      ' · ' +
      rangeText(f.projected, 'm')
    )
  }
  if (f.key === 'height') {
    if (cloud.local && !cloud.local.normalized) {
      const reference = cloud.local.potree
        ? cloud.local.potreeDepth
          ? 'lowest non-withheld Z in the Potree overview'
          : 'lowest non-withheld Z in the Potree root'
        : 'lowest non-withheld Z in the file'
      return 'Scene Z is relative to the ' + reference + ' (' + num(cloud.local.originZ, 4) + ' m).'
    }
    const n = f.distributions[0].belowZero ?? 0
    return 'Ground-normalized Z in metres · ' + num(n) + (n === 1 ? ' return' : ' returns') + ' below zero.'
  }
  if (f.key === 'rgb')
    return 'Recorded RGB shown as 8-bit channels.' + (cloud.local?.rgbBits === 16 ? ' Converted from 16 bits.' : '')
  if (f.key === 'score') {
    const n = f.distributions[0].aboveOne ?? 0
    return n
      ? 'The loaded sample contains ' +
          num(n) +
          (n === 1 ? ' segment score' : ' segment scores') +
          ' above one. Values are shown as supplied.'
      : 'Scores represent model confidence for the assigned segment.'
  }
  return fieldNotes[f.key]
}

function summary(f: InventoryField) {
  if (!f.valid) return 'No valid values'
  if (f.key === 'rgb') return f.distributions.map((d) => d.band![0] + ' ' + rangeText(d.domain)).join(' · ')
  const d = f.distributions[0]
  return rangeText(d.domain, f.unit, f.key === 'gps' ? 6 : f.key === 'score' ? 7 : 4)
}
function missingLabel(f: InventoryField) {
  const n = num(f.missing)
  if (f.key === 'instance') return n + ' unassigned'
  if (f.key === 'species') return n + ' unknown'
  return n + ' missing'
}

function Field({ f, c }: { f: InventoryField; c: SceneController }) {
  const [open, setOpen] = useState(false)
  const details = useId()
  const text = useId()
  const active = c.s.mode === 'points' && c.s.attribute === f.key && (!f.model || f.model === c.model)
  const title = f.label + (f.model ? ' · ' + f.model.label : '')
  const chart = { field: f, ramp: c.s.ramp, reverse: c.s.reverse }
  const note = description(f, c)
  const source = sourceField(f, c.cloud.id)
  const ids = ['sourceId', 'instance', 'species'].includes(f.key) ? f.distributions[0].distinct : undefined
  const background = f.distributions[0].background
  const extra = [
    ids ? num(ids) + (ids === 1 ? ' ID' : ' IDs') : '',
    background ? num(background) + ' background' : '',
    f.missing ? missingLabel(f) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const any = f.valid > 0
  const viewModel = f.key === 'agreement' && c.cloud.models.indexOf(c.model) > 1 ? c.cloud.models[0].id : f.model?.id
  return (
    <div className="border-t first:border-t-0">
      <div className={'flex min-w-0 items-stretch gap-1 ' + (active ? 'bg-teal-50 dark:bg-teal-950/50' : '')}>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={'Colour points by ' + title}
          aria-describedby={text}
          aria-pressed={active}
          disabled={!any}
          className="h-auto min-h-12 min-w-0 flex-1 flex-col items-start gap-0.5 whitespace-normal px-2.5 py-2 text-left disabled:opacity-80"
          onClick={() => c.goToAttribute(f.key, viewModel)}
        >
          <span className="flex w-full min-w-0 items-center gap-1.5">
            {active && <Check className="text-teal-700 dark:text-teal-300" aria-hidden />}
            <span className="min-w-0 break-words">{f.label}</span>
          </span>
          <span
            id={text}
            className="w-full break-words text-[11px] font-normal leading-4 tabular-nums text-muted-foreground"
          >
            {source && <span className="block text-[10px] tracking-wide">{source}</span>}
            {summary(f)}
            {extra && <span className="block">{extra}</span>}
          </span>
        </Button>
        {any && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-auto w-[34%] max-w-[124px] shrink-0 gap-1 px-1.5"
            aria-expanded={open}
            aria-controls={details}
            title={'Inspect ' + title + ' distribution'}
            aria-label={'Inspect distribution of ' + title}
            onClick={() => setOpen((v) => !v)}
          >
            {f.constant ? <Badge>Constant</Badge> : <MiniChart {...chart} />}
            <ChevronDown
              className={'text-muted-foreground transition-transform ' + (open ? 'rotate-180' : '')}
              aria-hidden
            />
          </Button>
        )}
      </div>
      <div id={details} hidden={!open} role="group" aria-label={'Distribution of ' + title}>
        {open && (
          <div className="space-y-2 bg-muted/40 p-2.5">
            {note && <p className="break-words text-[11px] leading-4 text-muted-foreground">{note}</p>}
            <DistributionView {...chart} />
          </div>
        )}
      </div>
    </div>
  )
}

export function AttributeInventory({ c }: { c: SceneController }) {
  const { cloud } = c
  const { standard, products, productCount } = useMemo(() => attributeInventory(cloud), [cloud])
  if (!standard.length && !productCount)
    return (
      <Section title="Attributes">
        <p className="text-muted-foreground">Load point data to inspect field distributions.</p>
      </Section>
    )
  const rows = (fields: InventoryField[]) => fields.map((f) => <Field key={f.key} f={f} c={c} />)
  return (
    <Section title="Attributes" action={<Badge>{standard.length + productCount} fields</Badge>}>
      <div className="space-y-1 text-[11px] leading-4 text-muted-foreground">
        <p className="tabular-nums text-foreground">
          {cloud.ids.length < cloud.sourceCount
            ? 'Loaded sample · ' + num(cloud.ids.length) + ' of ' + num(cloud.sourceCount) + ' returns'
            : num(cloud.ids.length) + ' loaded returns'}
        </p>
        <p>
          Ranges include all loaded points before filters. Choose a field to colour the points or its chart to inspect
          counts.
        </p>
      </div>
      <CollapsibleSection
        label="Standard"
        toggleProps={{ 'aria-label': 'Standard' }}
        defaultOpen
        collapseOn="always"
        summary={String(standard.length)}
        className="overflow-hidden rounded-md border"
        contentClassName="border-t"
      >
        {rows(standard)}
      </CollapsibleSection>
      {productCount > 0 && (
        <CollapsibleSection
          label="Products"
          toggleProps={{ 'aria-label': 'Products' }}
          defaultOpen
          collapseOn="always"
          summary={String(productCount)}
          className="overflow-hidden rounded-md border"
          contentClassName="border-t"
        >
          {products.map((group, i) => (
            <section key={group.label + '-' + group.model} aria-label={group.label + ' · ' + group.model}>
              <h4 className="break-words bg-muted/60 px-2.5 py-2 text-[11px] font-semibold">
                {group.label} <span className="font-normal text-muted-foreground">· {group.model}</span>
              </h4>
              {group.label === 'Species' && products[i - 1]?.label !== 'Species' && (
                <p className="px-2.5 pt-2 text-[11px] leading-4 text-muted-foreground">
                  Experimental predictions. Numeric IDs have no verified local interpretation.
                </p>
              )}
              {rows(group.fields)}
            </section>
          ))}
        </CollapsibleSection>
      )}
    </Section>
  )
}
