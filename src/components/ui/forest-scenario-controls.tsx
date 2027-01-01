import { ToggleRow } from './toggle-row'
import { lazy, Suspense, useState } from 'react'
import { drylandKey, drylandKeys, drylandNames, type DrylandKey } from '@/lib/trees/dryland'
import { fetchJson } from '@/lib/fetchJson'
import { baseline, catalog, mortalityFraction, type ForestScenario } from '@/lib/forestry/forestSimulation'
import { StyledSelect, FORM_INPUT_CLASS } from './form-field'
import { Button } from './button'

const CatalogueModel = lazy(async () => ({ default: (await import('./dryland-viewer')).CatalogueModel }))

type Plant = { id: number; name: string; botanicalName: string; kind: string }
const regional = [...catalog.entries].sort((a, b) => a.name.localeCompare(b.name))
function Catalogue({ choose }: { choose: (key: string) => void }) {
  const [preview, inspect] = useState<DrylandKey>()
  const [query, setQuery] = useState('')
  const [plants, setPlants] = useState<Plant[]>()
  const [failed, setFailed] = useState(false)
  const matches = plants?.filter((p) =>
    [p.name, p.botanicalName, p.kind].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  async function load() {
    try {
      setFailed(false)
      const index = await fetchJson<{ revision: string; catalog: Plant[] }>(
        new URL('../../lib/forestry/treegen.catalog.json.gz', import.meta.url).href,
      )
      if (index.revision !== catalog.revision) throw Error('TreeGen revision mismatch')
      setPlants(index.catalog)
    } catch {
      setFailed(true)
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) inspect(undefined)
        else if (!plants) void load()
      }}
    >
      <summary className="cursor-pointer py-1 font-medium">
        Browse {catalog.total.toLocaleString('en-CA')} TreeGen entries
      </summary>
      <div className="space-y-1.5 pt-1">
        <input
          className={FORM_INPUT_CLASS}
          type="search"
          aria-label="Search TreeGen catalogue"
          placeholder="Common or scientific name"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            inspect(undefined)
          }}
        />
        {!matches ? (
          <p role="status">{failed ? 'Catalogue unavailable. Reopen to retry.' : 'Loading catalogue…'}</p>
        ) : (
          <>
            <p className="text-muted-foreground" role="status">
              {matches.length.toLocaleString('en-CA')} matches · {regional.length} regional models ·{' '}
              {drylandKeys.length} dryland previews
            </p>
            <ul className="max-h-40 divide-y overflow-y-auto overscroll-contain">
              {matches.slice(0, 50).map((p) => {
                const model = regional.find((x) => x.id === p.id)
                const subject = drylandKey(p.name)
                return (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span>
                      {p.name}
                      <span className="block text-muted-foreground italic">{p.botanicalName}</span>
                    </span>
                    <span className="flex shrink-0 flex-wrap items-center gap-1">
                      {subject && (
                        <Button
                          size="xs"
                          variant="outline"
                          aria-label={'Preview ' + p.name}
                          aria-pressed={preview === subject}
                          onClick={() => inspect(subject === preview ? undefined : subject)}
                        >
                          3D
                        </Button>
                      )}
                      {model ? (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={'Use ' + p.name}
                          onClick={() => choose(model.key)}
                        >
                          Use
                        </Button>
                      ) : (
                        !subject && <span className="text-muted-foreground">Reference</span>
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
            {preview && (
              <div className="space-y-1 rounded-md border p-2">
                <div className="flex items-center justify-between gap-1">
                  <strong>{drylandNames[preview]}</strong>
                  <Button size="xs" variant="ghost" onClick={() => inspect(undefined)}>
                    Close preview
                  </Button>
                </div>
                <Suspense fallback={<span role="status">Opening model…</span>}>
                  <CatalogueModel selected={preview} />
                </Suspense>
                <p className="text-muted-foreground">Dryland scenery preview. Survey settings stay unchanged.</p>
              </div>
            )}
            {matches.length > 50 && (
              <p className="text-muted-foreground">Showing the first 50. Refine your search for more.</p>
            )}
          </>
        )}
      </div>
    </details>
  )
}

export function ForestScenarioControls({
  scenario = baseline,
  observations,
  change,
}: {
  scenario?: ForestScenario
  observations?: React.ReactNode
  change: (next: ForestScenario) => void
}) {
  const { preset, mortalityPercent, years } = scenario
  const percent = (100 * mortalityFraction(scenario)).toFixed(1)
  const active = Boolean(preset || mortalityPercent || scenario.sentinel)
  return (
    <details
      className="group/scenario scroll-mt-2 border-t pt-1 text-xs"
      onToggle={(event) => {
        if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block: 'start' })
      }}
    >
      <summary className="cursor-pointer py-1 font-medium">
        TreeGen &amp; mortality
        {active && (
          <span className="ml-1 text-muted-foreground group-open/scenario:hidden">
            {' '}
            · {scenario.sentinel ? 'Sentinel-2' : mortalityPercent ? percent + '% expected' : 'Custom'}
          </span>
        )}
      </summary>
      <div className="space-y-2 pt-1">
        <label className="block">
          TreeGen species
          <StyledSelect
            className={FORM_INPUT_CLASS + ' mt-1'}
            aria-label="TreeGen species"
            value={preset ?? ''}
            onChange={(e) => change({ ...scenario, preset: e.target.value || undefined })}
          >
            <option value="">Automatic mix</option>
            {regional.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </StyledSelect>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label>
            Annual mortality
            <StyledSelect
              className={FORM_INPUT_CLASS + ' mt-1'}
              aria-label="Annual mortality"
              value={mortalityPercent}
              onChange={(e) => change({ ...scenario, mortalityPercent: Number(e.target.value) })}
            >
              {[...new Set([0, 0.5, 1, 2, 3, 5, 10, 20, 50, 100, mortalityPercent])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? 'Off' : n + '%'}
                  </option>
                ))}
            </StyledSelect>
          </label>
          <label>
            Years elapsed
            <StyledSelect
              className={FORM_INPUT_CLASS + ' mt-1'}
              aria-label="Years elapsed"
              value={years}
              onChange={(e) => change({ ...scenario, years: Number(e.target.value) })}
            >
              {[...new Set([0, 1, 5, 10, 20, 30, 50, 100, years])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
            </StyledSelect>
          </label>
        </div>
        {observations && (
          <ToggleRow
            label="Use Sentinel-2 changes"
            tone="teal"
            active={!!scenario.sentinel}
            onClick={() => change({ ...scenario, sentinel: !scenario.sentinel })}
          />
        )}
        {scenario.sentinel && (
          <div className="space-y-2">
            {observations}
            <p className="leading-relaxed text-muted-foreground">
              Declines in greenness, moisture and NBR can narrow live crowns by up to 20% and double annual risk. Off
              keeps mortality at zero. Unpaired plots keep baseline settings.
            </p>
          </div>
        )}
        <p className="leading-relaxed text-muted-foreground">
          {mortalityPercent > 0 && (
            <span className="block font-medium text-foreground">
              {scenario.sentinel ? 'Baseline risk over' : 'Expected standing dead after'} {years} years · {percent}%
            </span>
          )}
          {!scenario.sentinel && 'Constant annual risk. '}Species and deaths are illustrative. Mortality needs field
          calibration. Survey data and scores stay unchanged.
        </p>
        {active && (
          <Button size="sm" variant="outline" onClick={() => change(baseline)}>
            Reset scenario
          </Button>
        )}
        <Catalogue choose={(key) => change({ ...scenario, preset: key })} />
      </div>
    </details>
  )
}
