import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pentagon, BookOpen, ChevronLeft, ChevronRight, LocateFixed, Satellite, Sprout, Trees } from 'lucide-react'
import { MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/form-field'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { years } from './dev-sentinel/analysis'
import { makeExamples, type Examples, type Point } from './dev-sentinel/examples'
import deltaUrl from './dev-sentinel/delta.generated.json?url'
import forestUrl from './dev-sentinel/pg.generated.json?url'
import { LandMap, type Mode } from './dev-sentinel/LandMap'
import { Calendar, ForestWindows, Records, SoilSummary } from './dev-sentinel/Evidence'
import { AreaPanel, useStudy } from './dev-sentinel/AreaPanel'
import { AreaMap } from './dev-sentinel/AreaMap'
import { PointCheck } from './dev-sentinel/PointCheck'
import canladReadme from '../../docs/sentinel-canlad-readme.txt?url'

type PageMode = Mode | 'area'
function Method() {
  const [open, setOpen] = useState(false)
  return (
    <DialogShell
      size="md"
      title="Reading the land history"
      eyebrow="Experimental · Sentinel-2"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="outline" size="sm">
          <BookOpen />
          Method
        </Button>
      }
    >
      <div className="space-y-4 text-sm leading-relaxed [&_a]:underline [&_h3]:font-semibold">
        <section>
          <h3>How to read a drawn area</h3>
          Finishing a polygon sends its bounding box to DataBC. We clip returned records to your shape in B.C. Albers
          and combine overlaps within each source. A fire perimeter may include unaffected trees. A harvest uses the
          completion year when known, then the midpoint or start year. Records can lag.
        </section>
        <section>
          <h3>How much has grown back?</h3>
          Select an event to measure only its intersection with the polygon. The B.C. vegetation inventory gives
          projected height and age of the leading species, excluding stands with no usable survey after that event.
          Satellites cannot measure tree height here. We compare median normalized burn ratio (NBR) from the least
          cloudy summer tile before activity, the summer after it ended and the latest complete summer. At least ten of
          the same 20 m cells and 60% of the footprint must be usable on all three dates. For an initial drop of 0.10 or
          more, the percentage is the subsequent increase divided by that drop. Above 100% means a stronger signal than
          before. Negative means further decline. It cannot measure the fraction of trees restored.
        </section>
        <section>
          <h3>How to read the soil grid</h3>
          Green share is the fraction of usable months with a vegetation index (NDVI) of at least 0.50. Possible bare
          soil needs NDVI from 0 to 0.30 and a shortwave infrared ratio (NBR2) at or below 0.175. Other clear scenes
          stay uncertain. The <a href="https://doi.org/10.3390/rs15092410">bare-soil criteria</a> come from research in
          France. We chose the green and data coverage thresholds for this experiment. Wet soil, dry residue, buildings
          and mixed pixels can mislead them. In a separate Delta field study, 812 of 2,907 usable field-months (27.9%)
          met the bare-soil criteria. Trying NDVI ceilings from 0.25 to 0.35 and NBR2 ceilings from 0.10 to 0.20 gave
          16.6% to 34.2%.
        </section>
        <section>
          <h3>Why the number of days is approximate</h3>
          Each usable scene represents the days in its calendar month. The five-year view divides the total by five.
          Gaps remain unknown. We hide bare-day estimates and map scores below six usable months per year on average. At
          one test point in Delta, July 2024 changed from possible bare soil on the 8th to green on the 18th. A single
          monthly image missed that change.
        </section>
        <section>
          <h3>What counts as a usable month</h3>
          We choose the scene with the lowest tile cloud cover each month and keep Sentinel-2 L2A land classes 4 and 5
          with positive reflectance. Delta squares are 1 km across and can mix farms, roads and water. They use median
          indices on a 20 m grid with at least 60% valid cells. Live points use one pixel per band. Red and near
          infrared are 10 m, shortwave infrared and the mask are 20 m. Snow and clouds bias the sample toward summer. A
          green winter signal can prompt a check of farm records. Imagery alone cannot establish cover cropping, no-till
          or regenerative practice.
        </section>
        <section>
          <h3>Fire and harvest records</h3>
          The B.C.{' '}
          <a href="https://catalogue.data.gov.bc.ca/dataset/bc-wildfire-fire-perimeters-historical">
            fire perimeters
          </a>{' '}
          and{' '}
          <a href="https://catalogue.data.gov.bc.ca/dataset/harvested-areas-of-bc-consolidated-cutblocks-">
            consolidated cutblocks
          </a>{' '}
          report separate events. Harvest years use the calendar midpoint where available.{' '}
          <a href="https://catalogue.data.gov.bc.ca/dataset/results-openings-svw">Managed openings</a> on the map can
          include retained forest. The normalized burn ratio (NBR) compares near infrared with shortwave infrared.
          Dryness or harvest can also lower it.
        </section>
        <section>
          <h3>National comparison</h3>
          <a href="https://doi.org/10.23687/902801fd-4d9d-4df4-9e95-319e429545cc">CanLaD v1.1</a> uses Landsat to
          classify disturbance at 30 m. This extract shows the most recent mapped event and its start year in two local
          windows through 2025. Harvest includes human clearing and combined defoliation and harvest. Small events may
          be missed. A detection can lag a year or two. In the combined class, the start year dates defoliation. The end
          year dates harvest. The annual grids show a separate classification for each year around the selected site.
        </section>
        <section>
          <h3>Access and attribution</h3>
          Contains modified Copernicus Sentinel data (2021–2025) via{' '}
          <a href="https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a">Earth Search</a> and{' '}
          <a href="https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a">Planetary Computer</a>. Saved
          examples need no satellite queries. Live services may throttle requests. Consolidated cutblocks are Access
          Only. The fire and managed-opening maps contain information licensed under the{' '}
          <a href="https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc">
            Open Government Licence – British Columbia
          </a>
          . CanLaD by Perbet et al., NRCan, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
          Extracted and recoloured here.{' '}
          <a href={canladReadme} download="canlad-readme.txt">
            Download the CanLaD release notes
          </a>
          .
        </section>
      </div>
    </DialogShell>
  )
}

export default function DevSentinel() {
  const [examples, setExamples] = useState<Examples>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const job = new AbortController()
    Promise.all(
      [deltaUrl, forestUrl].map(async (url) => {
        const response = await fetch(url, { signal: job.signal })
        if (!response.ok) throw Error('Example unavailable')
        return response.json()
      }),
    )
      .then(([delta, forest]) => {
        if (!job.signal.aborted) setExamples(makeExamples(delta, forest))
      })
      .catch(() => {
        if (!job.signal.aborted) setFailed(true)
      })
    return () => job.abort()
  }, [attempt])
  if (!examples)
    return (
      <div className="flex h-full items-center justify-center gap-3 text-sm" role="status">
        {failed ? (
          <>
            Could not load the land history examples.
            <Button
              onClick={() => {
                setFailed(false)
                setAttempt(attempt + 1)
              }}
            >
              Retry
            </Button>
          </>
        ) : (
          'Loading land history…'
        )}
      </div>
    )
  return <Workspace examples={examples} />
}

function Workspace({ examples }: { examples: Examples }) {
  const { fields, forests } = examples
  const [mode, setMode] = useState<PageMode>('area')
  const study = useStudy()
  const workspace = useRef<HTMLDivElement>(null)
  const [fieldIndex, setField] = useState(12)
  const [forestIndex, setForest] = useState(0)
  const [year, setYear] = useState('all')
  const [month, setMonth] = useState<string | null>(null)
  const [probe, setProbe] = useState<Point>()
  const [pin, setPin] = useState<Point>(fields[12].point)
  const [pointView, setPointView] = useState<'field' | 'forest'>('field')
  const field = fields[fieldIndex]
  const forest = forests[forestIndex]
  const point = mode === 'fields' ? field.point : mode === 'forest' ? forest.point : pin
  const period = useMemo(() => (year === 'all' ? years : [Number(year)]), [year])
  useDocumentTitle('Land history · PGMaps Dev')
  function changeMode(next: PageMode) {
    if (mode === next) return
    if (mode === 'area') study.stop()
    if (next === 'point') {
      setPin(mode === 'area' && study.study ? (study.study.polygon.coordinates[0][0] as Point) : (probe ?? point))
      setPointView(mode === 'fields' ? 'field' : 'forest')
    }
    setProbe(undefined)
    setMode(next)
    setMonth(null)
  }
  function select(id: string) {
    setProbe(undefined)
    if (mode === 'fields') setField(fields.findIndex((s) => s.id === id))
    else setForest(forests.findIndex((s) => s.id === id))
  }
  return (
    <div
      ref={workspace}
      className="flex flex-col bg-background pt-[calc(env(safe-area-inset-top)+3.5rem)] md:h-full md:flex-row md:pt-0"
    >
      <div className="relative h-[43dvh] min-h-[300px] md:order-2 md:h-full md:min-h-0 md:min-w-0 md:flex-1">
        {mode === 'area' ? (
          <AreaMap polygon={study.study?.polygon ?? null} onChange={study.draw} events={study.events} />
        ) : (
          <LandMap
            examples={examples}
            mode={mode}
            point={point}
            selected={mode === 'forest' ? forest.id : field.id}
            select={select}
            pick={setPin}
            probe={probe}
            setProbe={setProbe}
            period={period}
            month={month}
          />
        )}
      </div>
      <aside className="md:w-[388px] md:shrink-0 xl:w-[420px]">
        <MapSidebarShell
          icon={Satellite}
          title="Land history"
          subtitle="Sentinel-2 · Experimental"
          iconClassName="bg-emerald-700 text-white"
          actions={<Method />}
          metadata={
            <SegmentedControl<PageMode>
              className="mx-2 my-3"
              variant="solid"
              label="Explore land history"
              value={mode}
              onChange={changeMode}
              options={[
                { value: 'area', label: 'Area', icon: Pentagon },
                { value: 'fields', label: 'Soil', icon: Sprout },
                { value: 'forest', label: 'Forest', icon: Trees },
                { value: 'point', label: 'Point', icon: LocateFixed },
              ]}
            />
          }
        >
          {mode === 'area' ? (
            <AreaPanel
              model={study}
              showMap={() => {
                if (window.innerWidth < 768) workspace.current?.scrollIntoView({ block: 'start' })
              }}
            />
          ) : mode === 'fields' ? (
            <>
              <SidebarSection className="space-y-4 border-t">
                <p className="text-xs text-muted-foreground">Delta, B.C. · 1 km grid · Mixed land cover</p>
                <div className="flex items-center gap-2">
                  <StyledSelect aria-label="Grid square" value={field.id} onChange={(e) => select(e.target.value)}>
                    {fields.map((f) => (
                      <option key={f.id} value={f.id}>
                        Square {f.id} · {f.hectares.toFixed(1)} ha
                      </option>
                    ))}
                  </StyledSelect>
                  <Button
                    aria-label="Previous sample"
                    size="icon"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => setField((fieldIndex + fields.length - 1) % fields.length)}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    aria-label="Next sample"
                    size="icon"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => setField((fieldIndex + 1) % fields.length)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
                <SegmentedControl
                  size="sm"
                  label="Grid period"
                  value={year}
                  onChange={(v) => {
                    setYear(v)
                    setMonth(null)
                  }}
                  options={[
                    { value: 'all', label: '5 yrs' },
                    ...years.map((y) => ({ value: String(y), label: String(y) })),
                  ]}
                />
                <SoilSummary samples={field.samples} period={period} />
              </SidebarSection>
              <Calendar
                key={year}
                samples={field.samples}
                period={period}
                point={point}
                site={field.id}
                forest={false}
                onFocusMonth={setMonth}
              />
              <SidebarSection title={fields.length + ' squares · Delta, B.C.'} icon={Sprout}>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Each 1 km square can mix crops, buildings and water. Straw and mulch can look like bare soil. These
                  estimates cannot verify regenerative farming.
                </p>
              </SidebarSection>
            </>
          ) : mode === 'forest' ? (
            <>
              <SidebarSection className="space-y-3 border-t">
                <StyledSelect aria-label="Forest sample" value={forest.id} onChange={(e) => select(e.target.value)}>
                  {forests.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · B.C.
                    </option>
                  ))}
                </StyledSelect>
                <Records history={forest.history} />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {forest.id === 'overlap'
                    ? 'The opening lists harvest completion in April 2023. The fire followed in July.'
                    : forest.id === 'harvest'
                      ? 'Opening 1777992 reports activity from November 2022 to March 2023. CanLaD shows no harvest at this pixel.'
                      : 'This point is inside a broader managed opening. The consolidated cutblock does not cover this spot.'}
                </p>
              </SidebarSection>
              <ForestWindows annual={forest.annual} />
              <SidebarSection title="Compare with Sentinel-2">
                <p className="mb-2 text-xs text-muted-foreground">
                  The false-colour image shows vegetation in June 2021, before the recorded events. Sample this site in
                  two different summers to compare its burn ratio.
                </p>
                <Button variant="outline" className="w-full" onClick={() => changeMode('point')}>
                  {probe ? 'Check selected cell' : 'Check this point'}
                </Button>
              </SidebarSection>
            </>
          ) : (
            <PointCheck point={pin} locate={setPin} initialView={pointView} />
          )}
        </MapSidebarShell>
      </aside>
    </div>
  )
}
