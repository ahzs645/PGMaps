import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAtom, useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { ToolState } from '@/lib/state/web/ToolState'
import type { ChangeEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { downloadText } from '@/lib/download'
import { encodeFindingsReport, FINDINGS_REPORT_FORMAT } from '@ahzs645/legalkit/rules'
import { assessmentFindingEntries } from '@/lib/legal/review/legalKitFinding'
import { assess, READABLE_ENGINE_VERSIONS } from '../../../packages/legal-rules/engine/evaluate'
import {
  accepts,
  parseFacts,
  parsePack,
  releaseKey,
  type Pack,
  type FactSet,
  type Scalar,
} from '../../../packages/legal-rules/src/contract'
import profile from '../../../packages/legal-rules/forestry-profile.json'
import {
  libraryAtom,
  libraryOpenAtom,
  loadedScenarioAtom,
  packLibraryAtom,
  workbenchReviewAtom,
} from './state/workbench'
import { workbenchWebBindings } from './state/web'
import { currentReleases } from '@/lib/legal/review/releaseHistory'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { replayOn, scenarioById, scenarioReview, type LegalScenario } from '@/lib/legal/scenarios/scenarios'
import { SCENARIOS } from '@/lib/legal/scenarios/scenarios'
import { OverviewPanel } from './OverviewPanel'
import { PackagesPanel } from './PackagesPanel'
import { ReviewPanel } from './ReviewPanel'
import { ScenariosPanel } from './ScenariosPanel'
import { instrumentRows, libraryTotals } from './packageIndex'
import '@/components/legal/legal-page.css'

const CoverageMap = lazy(() => import('./CoverageMap'))

type WorkbenchTab = 'overview' | 'scenarios' | 'review' | 'packages' | 'coverage'
const TAB_IDS: WorkbenchTab[] = ['overview', 'scenarios', 'review', 'packages', 'coverage']
const TAB_LABEL: Record<WorkbenchTab, string> = {
  overview: 'Overview',
  scenarios: 'Scenarios',
  review: 'Review',
  packages: 'Packages',
  coverage: 'Law coverage',
}

const save = (data: unknown, file: string) => downloadText(JSON.stringify(data, null, 2), file, 'application/json')
const blank = (p: Pack): FactSet => ({
  format: 'pgmaps-legal-facts/v1',
  pack: p.id,
  version: p.version,
  source: 'Case inputs',
  facts: [],
})
const failure = (e: unknown) => (e instanceof Error ? e.message : 'Unable to process the file.')
/** The landscape releases a workbench case starts with, each instrument's current one. */
const emptyReview = (): ReviewCase => ({
  selected: currentReleases(profile.releases),
  sets: {},
  date: profile.assessmentDate,
})

/**
 * The legal rules workbench: what the rule library holds and reaches, example scenarios shared
 * with the legal review tool, one case reviewed against any releases, and the law coverage map.
 */
export default function LegalWorkbench() {
  return (
    <ToolState initialValues={[...workbenchWebBindings, [workbenchReviewAtom, emptyReview()]]}>
      <LegalWorkbenchPage />
    </ToolState>
  )
}

/**
 * The page inside its registry: the library and the case reviewed are atoms (`state/workbench.ts`), the library read
 * once as the page opens (`libraryOpenAtom`).
 */
function LegalWorkbenchPage() {
  useDocumentTitle('Legal rules workbench · PGMaps')
  const [params, setParams] = useSearchParams()
  const [review, setReview] = useAtom(workbenchReviewAtom)
  const { selected, sets, date } = review
  const [library, setLibrary] = useAtom(libraryAtom)
  const packLibrary = useAtomValue(packLibraryAtom)
  const opening = useAtomValue(libraryOpenAtom)
  const [info, setInfo] = useState('')
  const [reading, setReading] = useState(false)
  const busy = reading || !AsyncResult.isSuccess(opening) || opening.waiting
  const initialTab = params.get('tab') as WorkbenchTab | null
  const [tab, setTab] = useState<WorkbenchTab>(
    initialTab && TAB_IDS.includes(initialTab) ? initialTab : params.get('scenario') ? 'review' : 'overview',
  )
  /** The scenario loaded, and whether the case still holds only its answers. */
  const [scenario, setScenario] = useAtom(loadedScenarioAtom)
  const [coverageSeen, setCoverageSeen] = useState(tab === 'coverage')
  // Read before the address is rewritten to the tab shown.
  const [startScenario] = useState(() => {
    const id = params.get('scenario')
    return id ? scenarioById(id) : undefined
  })
  const showTab = useCallback((next: WorkbenchTab) => {
    setTab(next)
    if (next === 'coverage') setCoverageSeen(true)
    window.scrollTo({ top: 0 })
  }, [])

  function change(part: Partial<ReviewCase>) {
    setReview((r) => ({ ...r, ...part }))
    setScenario((s) => (s ? { ...s, untouched: false } : s))
  }
  const loadScenario = useCallback(
    (s: LegalScenario, on?: string, from: readonly Pack[] = library) => {
      const { review: next, dropped } = scenarioReview(s, from, on ?? s.date)
      setReview(next)
      setScenario({ id: s.id, untouched: true })
      setInfo(
        `Loaded the scenario “${s.title}” on ${next.date}: ${next.selected.length} releases, ${Object.values(
          next.sets,
        ).reduce((n, set) => n + set.facts.length, 0)} answers.` +
          (dropped.length ? ` Not asked by the releases for this date: ${dropped.join(', ')}.` : ''),
      )
      setTab('review')
      window.scrollTo({ top: 0 })
    },
    [library, setReview, setScenario],
  )

  // Once the library is read (or could not be): say why it could not, and open the scenario a link from the legal
  // review tool names, against the library as read.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || !AsyncResult.isSuccess(opening)) return
    opened.current = true
    if (opening.value.error) setInfo('Local pack storage unavailable. ' + opening.value.error)
    if (startScenario) loadScenario(startScenario, undefined, library)
    // Opened once; a later scenario is chosen on the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opening])
  // Keep the address on the tab shown, so a link opens the same view.
  useEffect(() => {
    const current = new URLSearchParams(window.location.search)
    const want = tab === 'overview' ? null : tab
    if (current.get('tab') === want) return
    if (want) current.set('tab', want)
    else current.delete('tab')
    current.delete('scenario')
    setParams(current, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  const packs = useMemo(() => library.filter((p) => selected.includes(releaseKey(p))), [library, selected])
  function select(p: Pack, on: boolean) {
    change({ selected: [...selected.filter((key) => !key.startsWith(p.id + '@')), ...(on ? [releaseKey(p)] : [])] })
  }
  function edit(p: Pack, id: string, value?: Scalar | null, evidence?: string) {
    const field = p.facts.find((f) => f.id === id)!
    if (value != null && !accepts(field, value)) {
      setInfo('Enter a valid value for ' + field.label)
      return
    }
    const key = releaseKey(p)
    const set = sets[key] ?? blank(p)
    change({
      sets: {
        ...sets,
        [key]: {
          ...set,
          facts: [
            ...set.facts.filter((f) => f.id !== id),
            ...(value === undefined ? [] : [{ id, value, evidence: evidence?.trim() || 'Entered in workbench' }]),
          ],
        },
      },
    })
  }
  const inputs = packs.map((p) => sets[releaseKey(p)] ?? blank(p))
  let report: ReturnType<typeof assess> | undefined,
    problem = ''
  try {
    report = assess(date, packs, inputs)
  } catch (e) {
    problem = failure(e)
  }

  async function readFiles(e: ChangeEvent<HTMLInputElement>, mode: 'packs' | 'case') {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length) return
    setReading(true)
    setInfo('')
    try {
      const payload = await Promise.all(files.map(async (f) => JSON.parse(await f.text())))
      if (mode === 'packs') {
        const installed = await packLibrary.install(payload)
        const updated = await packLibrary.load()
        setLibrary(updated)
        const chosen = new Map(packs.map((p) => [p.id, releaseKey(p)]))
        installed.forEach((p) => chosen.set(p.id, releaseKey(p)))
        change({ selected: [...chosen.values()] })
        setInfo('Installed ' + installed.map(releaseKey).join(', '))
      } else {
        const data = payload[0]
        if (data?.format === 'pgmaps-legal-assessment/v1') {
          if (!READABLE_ENGINE_VERSIONS.includes(data.engineVersion))
            throw Error('Unsupported assessment engine version.')
          if (!Array.isArray(data.releases) || !data.releases.length) throw Error('Assessment has no releases.')
          const ps: Pack[] = data.releases.map((r: { pack: unknown }) => parsePack(r.pack))
          const fs = ps.map((p, i) => parseFacts(data.releases[i].facts, p))
          assess(data.assessmentDate, ps, fs)
          await packLibrary.install(ps)
          setLibrary(await packLibrary.load())
          setScenario(null)
          setReview({
            selected: ps.map(releaseKey),
            date: data.assessmentDate,
            sets: Object.fromEntries(ps.map((p, i) => [releaseKey(p), fs[i]])),
          })
          setInfo('Restored case and recalculated findings from the included releases.')
        } else {
          const raw =
            data?.legalFacts ??
            (data?.format === 'pgmaps-patch-assessment-v1'
              ? await (await import('../forest-patches/legacyFacts')).legacyPatchFacts(data)
              : data)
          // Read the library as stored now: an install started just before may not have reached this render.
          const current = await packLibrary.load()
          const p = current.find((p) => p.id === raw?.pack && p.version === raw?.version)
          if (!p) throw Error('Install the matching pack release before importing its fact set.')
          const incoming = parseFacts(raw, p)
          const ids = new Set(incoming.facts.map((f) => f.id))
          setReview((r) => {
            const old = r.sets[releaseKey(p)] ?? blank(p)
            return {
              ...r,
              selected: [...r.selected.filter((k) => !k.startsWith(p.id + '@')), releaseKey(p)],
              sets: {
                ...r.sets,
                [releaseKey(p)]: {
                  ...old,
                  facts: [
                    ...old.facts.filter((f) => !ids.has(f.id)),
                    ...incoming.facts.map((f) => ({
                      ...f,
                      evidence: [incoming.source, f.evidence].filter(Boolean).join(' · '),
                    })),
                  ],
                },
              },
            }
          })
          setScenario((s) => (s ? { ...s, untouched: false } : s))
          setInfo('Imported ' + incoming.facts.length + ' measured or supplied facts from ' + incoming.source)
        }
        showTab('review')
      }
    } catch (e) {
      setInfo(failure(e))
    } finally {
      setReading(false)
    }
  }

  const loaded = scenario ? scenarioById(scenario.id) : undefined
  const totals = libraryTotals(useMemo(() => instrumentRows(library), [library]))
  const counts: Partial<Record<WorkbenchTab, number>> = {
    scenarios: SCENARIOS.length,
    review: report?.releases.reduce((n, r) => n + r.findings.filter((f) => f.status === 'review_required').length, 0),
    packages: totals.instruments + totals.installed,
  }
  return (
    <div className="lw" data-testid="legal-workbench">
      <div className="lw-wrap">
        <header className="lw-header">
          <div className="lw-eyebrow">PGMaps · /dev/legal-rules · rule library of {profile.assessmentDate}</div>
          <h1>Legal rules workbench</h1>
          <p className="lw-lead">
            The rule library the block planner, visual quality, the road designer and the legal review tool read:{' '}
            {totals.instruments} instruments in {totals.releases} releases, {totals.rules} rules and {totals.exceptions}{' '}
            exceptions, each citing the provision it rests on. Load an example scenario, review a case against any
            releases, browse every package and see how much of the law the rules reach.
          </p>
          <div className="lw-legend" aria-label="Legend">
            <span>
              <i className="lw-sw rule" />
              Drives a rule, or settled
            </span>
            <span>
              <i className="lw-sw screen" />
              Map screen, or waiting on an answer
            </span>
            <span>
              <i className="lw-sw gap" />
              Gap, or raised for review
            </span>
            <span>
              <i className="lw-sw other" />
              Not about a block, or not assessed on the date
            </span>
          </div>
        </header>

        <nav className="lw-tabs" role="tablist" aria-label="Legal rules workbench">
          {TAB_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`legal-workbench-tab-${id}`}
              aria-controls={`legal-workbench-panel-${id}`}
              aria-selected={tab === id}
              className="lw-tab"
              onClick={() => showTab(id)}
            >
              {TAB_LABEL[id]}
              {counts[id] !== undefined && <span className="lw-count">{counts[id]}</span>}
            </button>
          ))}
        </nav>

        {info && (
          <p role="status" className="lw-status">
            {info}
          </p>
        )}

        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div
            role="tabpanel"
            id="legal-workbench-panel-overview"
            aria-labelledby="legal-workbench-tab-overview"
            hidden={tab !== 'overview'}
            className="lw-panel"
          >
            {tab === 'overview' && (
              <OverviewPanel
                library={library}
                date={date}
                activeScenario={scenario?.id}
                onLoad={(s, on) => loadScenario(s, on)}
                onShow={showTab}
              />
            )}
          </div>
          <div
            role="tabpanel"
            id="legal-workbench-panel-scenarios"
            aria-labelledby="legal-workbench-tab-scenarios"
            hidden={tab !== 'scenarios'}
            className="lw-panel"
          >
            <ScenariosPanel active={scenario?.id} onLoad={(s, on) => loadScenario(s, on)} />
          </div>
          <div
            role="tabpanel"
            id="legal-workbench-panel-review"
            aria-labelledby="legal-workbench-tab-review"
            hidden={tab !== 'review'}
            className="lw-panel"
          >
            <ReviewPanel
              packs={packs}
              inputs={inputs}
              date={date}
              report={report}
              problem={problem}
              scenario={loaded}
              onDate={(d) => change({ date: d })}
              onReplay={(d) => {
                if (!loaded || !scenario) return
                setReview(replayOn(loaded, review, d, library, scenario.untouched))
                setInfo(`Reviewing “${loaded.title}” on ${d}.`)
              }}
              onEdit={edit}
              onOpenFile={(e) => void readFiles(e, 'case')}
              onNew={() => {
                change({ sets: {} })
                setScenario(null)
                setInfo('Started an empty case for the selected releases.')
              }}
              onExport={() => report && save(report, 'legal-assessment.json')}
              onExportFindings={() => {
                if (!report) return
                try {
                  const name = loaded?.title ?? 'Rules workbench assessment'
                  const entries = assessmentFindingEntries(report, {
                    id: loaded?.id ?? 'workbench',
                    name,
                    scope: loaded?.scope,
                  })
                  const text = encodeFindingsReport({
                    format: FINDINGS_REPORT_FORMAT,
                    producer: 'pgmaps',
                    title: name,
                    entries,
                  })
                  downloadText(text, 'legal-assessment.findings.json', 'application/json')
                } catch (error) {
                  setInfo(failure(error))
                }
              }}
              onShowPackages={() => showTab('packages')}
            />
          </div>
          <div
            role="tabpanel"
            id="legal-workbench-panel-packages"
            aria-labelledby="legal-workbench-tab-packages"
            hidden={tab !== 'packages'}
            className="lw-panel"
          >
            <PackagesPanel
              library={library}
              selected={selected}
              date={date}
              onSelect={select}
              onInstall={(e) => void readFiles(e, 'packs')}
            />
          </div>
        </fieldset>
        <div
          role="tabpanel"
          id="legal-workbench-panel-coverage"
          aria-labelledby="legal-workbench-tab-coverage"
          hidden={tab !== 'coverage'}
          className="lw-panel"
        >
          {coverageSeen && (
            <Suspense fallback={<p className="lw-muted">Loading the coverage map…</p>}>
              <CoverageMap />
            </Suspense>
          )}
        </div>

        <p className="lw-fine">
          Advisory findings. An instrument selection does not establish applicability, and a scenario’s answers are the
          scenario’s. Source windows describe coverage of the installed releases. BC materials are unofficial
          transcriptions derived from the Province of British Columbia under the{' '}
          <a href="https://www.bclaws.gov.bc.ca/standards/Licence.html">King’s Printer Licence</a>; they are not an
          official version and were not produced with the Province’s endorsement.
        </p>
      </div>
    </div>
  )
}
