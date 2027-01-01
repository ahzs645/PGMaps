import { useDeferredValue, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { ArrowLeft, ExternalLink, Plus } from 'lucide-react'
import type { SignRecord } from 'signforge/bc'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { ListState } from '@/components/ui/result-list'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { roadSignArtAtom, roadSignsAtom, takeRoadSignAtom } from '../state/roadSigns'
import { signForgePage } from './roadSignNumber'
import type { SignDesign } from './signArt'

/** How many pictures at first, and with each press for more. */
const SHOWN = 24

function Picture({ id, values, className }: { id: string; values?: Record<string, string>; className: string }) {
  const { data: record, error } = useRead(roadSignArtAtom(id))
  const picture = useMemo(() => {
    if (!record) return undefined
    try {
      return 'data:image/svg+xml,' + encodeURIComponent(record.draw(values ?? record.example))
    } catch {
      return null
    }
  }, [record, values])
  return (
    <span className={'flex items-center justify-center bg-slate-300 p-2 dark:bg-slate-600 ' + className}>
      {picture ? (
        <img src={picture} alt="" className="size-full object-contain" />
      ) : (
        <span className="text-xs text-slate-900 dark:text-slate-50">
          {error ? 'No picture' : picture === null ? 'One of these letters cannot be drawn.' : 'Loading…'}
        </span>
      )}
    </span>
  )
}

/** SignForge's catalogue, to take a sign from it for the campus. `into` is the design that it would replace. */
export function RoadSignPicker({
  into,
  onTake,
  onClose,
}: {
  into?: string
  onTake: (design: Omit<SignDesign, 'id'>) => void
  onClose: () => void
}) {
  const { data: catalogue, error } = useRead(roadSignsAtom)
  const [search, setSearch] = useState('')
  const [section, setSection] = useState('')
  const [most, setMost] = useState(SHOWN)
  const [asked, ask] = useState<SignRecord>()
  const words = useDeferredValue(search)
  const found = useMemo(
    () => catalogue?.signGroupsFor(section || null, words).flatMap(({ records }) => records) ?? [],
    [catalogue, section, words],
  )
  return (
    <PanelDialog
      title="British Columbia road signs"
      subtitle={into ? `One of these in place of “${into}”.` : 'Take one for the campus.'}
      size="xl"
      onClose={onClose}
      toolbar={
        asked ? undefined : (
          <div className="flex flex-wrap items-center gap-2 p-1">
            <SearchInput
              icon
              autoFocus
              value={search}
              aria-label="Search the road signs"
              placeholder="Number, name or words"
              onChange={(event) => {
                setSearch(event.target.value)
                setMost(SHOWN)
              }}
              onClear={() => setSearch('')}
              wrapperClassName="min-w-48 flex-1"
            />
            <SelectField
              label="Section"
              hideLabel
              value={section}
              onChange={(event) => {
                setSection(event.target.value)
                setMost(SHOWN)
              }}
            >
              <option value="">All sections</option>
              {catalogue?.ROAD_GROUPS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>
        )
      }
    >
      {asked ? (
        <RoadSign key={asked.id} record={asked} into={into} onBack={() => ask(undefined)} onTake={onTake} />
      ) : (
        <ListState
          loading={!catalogue && !error}
          loadingLabel="Opening the catalogue…"
          error={error ? 'Close this and try once more.' : undefined}
          errorTitle="The road signs could not be read"
          empty={!!catalogue && !found.length}
          emptyLabel="No road sign has this number, name or words."
        >
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-3">
            {found.slice(0, most).map((record) => (
              <li key={record.key}>
                <button
                  type="button"
                  onClick={() => ask(record)}
                  className="flex h-full w-full flex-col overflow-hidden rounded-lg border text-left hover:border-primary focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <Picture id={record.id} className="h-32 w-full" />
                  <span className="space-y-0.5 p-2">
                    <span className="line-clamp-2 text-sm leading-5">{record.name}</span>
                    <span className="block text-xs text-muted-foreground">{record.number}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {found.length > most && (
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setMost(most + 2 * SHOWN)}>
              Show more of {found.length}
            </Button>
          )}
        </ListState>
      )}
    </PanelDialog>
  )
}

function RoadSign({
  record,
  into,
  onBack,
  onTake,
}: {
  record: SignRecord
  into?: string
  onBack: () => void
  onTake: (design: Omit<SignDesign, 'id'>) => void
}) {
  const [values, setValues] = useState(record.example)
  const own = record.size().width
  const sizes = record.sizes ?? []
  const [wide, setWide] = useState(own)
  const [result, take] = useOwnedRun(takeRoadSignAtom)
  const design = settledSuccess(result)
  const give = useEffectEvent(onTake)
  useEffect(() => {
    if (design) give(design)
  }, [design])
  const failure = failureText(result, 'This sign could not be taken.')
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_18rem]">
      <Picture id={record.id} values={values} className="h-80 rounded-lg" />
      <div className="space-y-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft /> All road signs
        </Button>
        <div>
          <h3 className="text-sm font-semibold">{record.name}</h3>
          <a
            href={signForgePage(record.number)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-4"
          >
            {record.number} in SignForge <ExternalLink className="size-3" />
          </a>
        </div>
        {record.fields.map(({ key, label, placeholder, maxLength }) => (
          <FormField key={key} label={label}>
            <input
              className={FORM_INPUT_CLASS}
              value={values[key] ?? ''}
              placeholder={placeholder}
              maxLength={maxLength}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            />
          </FormField>
        ))}
        {sizes.length > 1 && (
          <SelectField label="Size" value={wide} onChange={(event) => setWide(Number(event.target.value))}>
            {sizes.map(({ code, width, height }) => (
              <option key={code} value={width}>
                {width / 10} × {height / 10} cm
              </option>
            ))}
          </SelectField>
        )}
        {failure && <InlineAlert tone="error">{failure}</InlineAlert>}
        <Button disabled={result.waiting} onClick={() => take({ record, values, wide })}>
          <Plus /> {into ? 'Use it for this sign' : 'Take this sign'}
        </Button>
        <p className="text-xs leading-5 text-muted-foreground">
          Every shape of it can be changed afterwards. The designs belong to the Province of British Columbia.
        </p>
      </div>
    </div>
  )
}
