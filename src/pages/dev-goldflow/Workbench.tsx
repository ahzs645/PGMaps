import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, Drill, CloudRain, Dices, FileText, Info, SquareSplitHorizontal, Waves } from 'lucide-react'
import { csvRows } from '@pgmaps/geo-toolkit/export/csv'
import { Button } from '@/components/ui/button'
import { DashboardPanel, TabbedDashboard } from '@/components/ui/dashboard-workspace'
import { FileButton } from '@/components/ui/file-button'
import { TabBar } from '@/components/ui/tab-bar'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { useSetUrlParams } from '@/hooks/useUrlState'
import { downloadText } from '@/lib/download'
import { readWaterTable, type ReadFile, type Study } from '@/lib/goldflow/study'
import type { Flow } from '@/lib/goldflow/water'
import { Across } from './Across'
import { Ground } from './Ground'
import { CREDITS, flowRows, limitsOf, zoneRows, type ReportInput } from './report'
import { ReportDialog } from './ReportDialog'
import {
  grainDefaults,
  readSettings,
  seasonOf,
  settingsText,
  storageDefaults,
  storageOptions,
  storageRequest,
  temperatureProblem,
  transportRequest,
  waterProblem,
  zoneDefaults,
} from './settings'
import { Storage } from './Storage'
import { GOLDFLOW_URL } from './studyFiles'
import { Transport } from './Transport'
import { Trials } from './Trials'
import type { StudyFiles } from './studyFiles'
import { useGround } from './useGround'
import { useRun } from './useRun'

const TITLE = 'Creek gold model'
const VIEWS = [
  { value: 'flow', label: 'Steady flows', icon: Waves },
  { value: 'storage', label: 'Floods and storage', icon: CloudRain },
  { value: 'across', label: 'Across the creek', icon: SquareSplitHorizontal },
  { value: 'ground', label: 'Underground', icon: Drill },
  { value: 'trials', label: 'Sensitivity', icon: Dices },
] as const

/** A water table of the study, read when it is chosen. Null for water worked out here. */
function useWaterTable(study: Study, read: ReadFile, id: string, wanted: boolean) {
  const files = study.waters.find((table) => table.id === id)?.files ?? null
  const [loaded, setLoaded] = useState<
    { files: string[]; table: Map<number, Flow> } | { files: string[]; error: string } | null
  >(null)
  const reaches = study.network.reaches.length
  useEffect(() => {
    if (!files || !wanted) return
    let current = true
    Promise.all(files.map(read))
      .then((texts) => {
        const found = texts.filter((text) => text !== null)
        if (!found.length) throw Error('This study does not have that water table.')
        return new Map(found.flatMap((text) => [...readWaterTable(text, reaches)]))
      })
      .then(
        (table) => current && setLoaded({ files, table }),
        (error: unknown) =>
          current &&
          setLoaded({ files, error: error instanceof Error ? error.message : 'The water table could not be read.' }),
      )
    return () => {
      current = false
    }
  }, [files, read, reaches, wanted])
  if (!files) return { table: null, ready: true, error: null, fills: false }
  const mine = loaded?.files === files ? loaded : null
  return {
    table: mine && 'table' in mine ? mine.table : null,
    ready: !!mine && 'table' in mine,
    error: mine && 'error' in mine ? mine.error : null,
    fills: !!study.waters.find((table) => table.id === id)?.fills,
  }
}

export function Workbench({ study, files, aside }: { study: Study; files: StudyFiles; aside: ReactNode }) {
  const { read } = files
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const view = VIEWS.find(({ value }) => value === params.get('view'))?.value ?? 'flow'
  const [grains, setGrains] = useState(() => grainDefaults(study))
  const [settings, setSettings] = useState(() => storageDefaults(study))
  const [zones, setZones] = useState(zoneDefaults)
  const [size, setSize] = useState<number | null>(null)
  const [reporting, setReporting] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const found = study.scenarios.findIndex(({ id }) => id === params.get('flow'))
  const scenario = found < 0 ? Math.min(1, study.scenarios.length - 1) : found

  // The days take a file and a run of their own, so they wait until something asks for them, and then stay.
  const asks = view === 'storage' || view === 'trials' || reporting
  const [asked, setAsked] = useState(asks)
  if (asks && !asked) setAsked(true)

  const ground = useGround(files.ground, view === 'across')
  const place = params.get('place')
  const flows = useRun(useMemo(() => transportRequest(study, grains), [study, grains]))
  const season = seasonOf(study, settings)
  const water = useWaterTable(study, read, settings.water, asked)
  const problem =
    water.error ?? waterProblem(season, water.table, water.fills) ?? temperatureProblem(study, season, settings)
  const options = useMemo(
    () =>
      asked && season && water.ready && !problem ? storageOptions(study, grains, settings, season, water.table) : null,
    [asked, study, grains, settings, season, water.ready, water.table, problem],
  )
  const storage = useRun(useMemo(() => options && storageRequest(options), [options]))

  // Waits for the runs of these settings, so a report never mixes one setting's words with another's numbers.
  const settled = !flows.busy && !storage.busy && (!season || !!problem || !!storage.done)
  const input = useMemo<ReportInput | null>(
    () =>
      reporting && settled && flows.done
        ? {
            study,
            scenario,
            transport: flows.done,
            storage: storage.done && season ? { done: storage.done, settings, season, zones } : null,
            temperature: grains.temperature,
          }
        : null,
    [reporting, settled, study, scenario, flows.done, storage.done, settings, season, zones, grains.temperature],
  )
  const save = (rows: (string | number)[][], name: string) =>
    downloadText(csvRows(rows, { quote: 'needed' }), `${name}-${study.id}.csv`, 'text/csv;charset=utf-8')

  return (
    <TabbedDashboard
      title={TITLE}
      aside={
        <>
          {aside}
          <ToolbarPopover
            label="About this model"
            icon={<Info className="size-4" aria-hidden />}
            align="end"
            width={360}
            buttonSize="sm"
          >
            <div className="space-y-3 p-3 text-xs leading-5">
              <ul className="list-disc space-y-1.5 pl-4">
                {limitsOf(study).map((limit) => (
                  <li key={limit}>{limit}</li>
                ))}
              </ul>
              <p>
                The method follows{' '}
                <a href={GOLDFLOW_URL} target="_blank" rel="noreferrer" className="underline">
                  goldflow
                </a>
                ’s documents, written again for this page.
              </p>
              <ul className="space-y-1 text-muted-foreground">
                {CREDITS[study.id].map(({ text }) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </div>
          </ToolbarPopover>
          <ToolbarPopover
            label="Save"
            icon={<Download className="size-4" aria-hidden />}
            align="end"
            width={240}
            buttonSize="sm"
          >
            <div className="flex flex-col items-stretch gap-1.5 p-2.5">
              <Button size="sm" onClick={() => setReporting(true)}>
                <FileText className="mr-1.5 size-4" aria-hidden />
                Report
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!flows.done}
                onClick={() => flows.done && save(flowRows({ study, transport: flows.done }), 'flows')}
              >
                Flows compared (CSV)
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!storage.done}
                onClick={() => storage.done && save(zoneRows(storage.done, zones), 'zones')}
              >
                Storage zones (CSV)
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadText(
                    settingsText(study, { grains, storage: settings, zones }),
                    `settings-${study.id}.json`,
                    'application/json',
                  )
                }
              >
                Settings
              </Button>
              <FileButton
                label="Saved settings file"
                accept=".json,application/json"
                size="sm"
                onFiles={(files) => {
                  void files[0]
                    ?.text()
                    .then((text) => {
                      const next = readSettings(text, study)
                      setGrains(next.grains)
                      setSettings(next.storage)
                      setZones(next.zones)
                      setNote(null)
                    })
                    .catch((error: unknown) =>
                      setNote(error instanceof Error ? error.message : 'That file could not be read.'),
                    )
                }}
              >
                Open saved settings
              </FileButton>
              {note && (
                <p role="alert" className="text-xs text-danger">
                  {note}
                </p>
              )}
            </div>
          </ToolbarPopover>
        </>
      }
      tabs={
        <TabBar
          value={view}
          options={VIEWS}
          onChange={(next) => setParams({ view: next === 'flow' ? null : next })}
          label={TITLE}
          idPrefix="creek"
          variant="underline"
          className="min-w-0 max-w-full flex-wrap border-b-0"
        />
      }
    >
      <DashboardPanel id={`creek-panel-${view}`} aria-labelledby={`creek-tab-${view}`}>
        <section
          aria-label={VIEWS.find(({ value }) => value === view)!.label}
          className="flex min-h-0 min-w-0 flex-1 flex-col gap-3"
        >
          {view === 'flow' && (
            <Transport
              study={study}
              grains={grains}
              onGrains={setGrains}
              runs={flows}
              scenario={scenario}
              onScenario={(index) => setParams({ flow: study.scenarios[index].id })}
              size={size}
              onSize={setSize}
            />
          )}
          {view === 'storage' && (
            <Storage
              study={study}
              settings={settings}
              onSettings={setSettings}
              zones={zones}
              onZones={setZones}
              season={season}
              runs={storage}
              problem={problem}
              size={size}
              grains={grains}
              onGrains={setGrains}
            />
          )}
          {view === 'across' && (
            <Across
              study={study}
              ground={ground}
              scenario={scenario}
              onScenario={(index) => setParams({ flow: study.scenarios[index].id })}
              roughness={grains.roughness}
              place={place !== null && /^\d+$/.test(place) ? Number(place) : null}
              onPlace={(next) => setParams({ place: String(next) })}
            />
          )}
          {view === 'ground' && (
            <Ground study={study} selected={params.get('hole')} onSelect={(hole) => setParams({ hole })} />
          )}
          {view === 'trials' && (
            <Trials
              study={study}
              grains={grains}
              discharge={study.scenarios[scenario].discharge}
              settings={settings}
              season={season}
              storage={options}
              zones={zones}
              onZones={setZones}
            />
          )}
        </section>
      </DashboardPanel>
      {input && <ReportDialog input={input} onClose={() => setReporting(false)} />}
    </TabbedDashboard>
  )
}
