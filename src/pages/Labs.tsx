import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Activity, ArrowRight, Calculator, Flame, type LucideIcon } from 'lucide-react'
import { TextButton } from '@/components/ui/text-button'
import { BOUNDARY_SOURCE_OPTIONS, getLevelOptionsForSource, type BoundarySource } from '@/lib/studyArea'
import { cn } from '@/lib/utils'
import {
  IndexCatalogue,
  IndexCatalogueFilters,
  type IndexFilterState,
} from '@/maps/scorebuilder/components/IndexCatalogue'
import { INDEX_THEMES, filterIndexCatalogue } from '@/maps/scorebuilder/lib/indexCatalogue'
import { SCORE_LABS, labHref, type LabStudyArea, type ScoreLabKind } from '@/maps/scorebuilder/lib/labs'
import { forgetLabStudyArea, recallLabStudyArea } from '@/maps/scorebuilder/lib/labStudyArea'
import { loadSavedIndexes } from '@/maps/scorebuilder/lib/savedIndexes'
import { encodeScoreBuilderShareState } from '@/maps/scorebuilder/lib/shareState'

const LAB_CARDS: Record<
  ScoreLabKind,
  { icon: LucideIcon; color: string; question: string; starters: Array<{ label: string; href: string }> }
> = {
  index: {
    icon: Calculator,
    color: 'bg-cyan-600',
    question: 'Which places score highest on several things at once?',
    starters: [
      { label: 'Start from scratch', href: '/score-builder?view=build&src=census&level=da&w=0&ds=census' },
      { label: 'Extreme heat', href: '/score-builder?src=census&level=da&recipe=climateHeatPg' },
    ],
  },
  density: {
    icon: Flame,
    color: 'bg-amber-500',
    question: 'Where is one measure highest and lowest?',
    starters: [
      { label: 'Deprivation', href: '/density-lab?src=census&level=da&dm=cimdComposite' },
      { label: 'Climate vulnerability', href: '/density-lab?src=postal&level=fsa&dm=publishedIndex.cviObserved' },
    ],
  },
  correlate: {
    icon: Activity,
    color: 'bg-indigo-500',
    question: 'Do two measures rise and fall together?',
    starters: [
      {
        label: 'Deprivation and tree canopy',
        href: '/correlation-lab?src=census&level=da&cx=cimdComposite&cy=canopyProxyRatio',
      },
    ],
  },
}

/** The starting study area needs no carrying, so it never shows as remembered. */
const DEFAULT_STUDY_SOURCE = 'cityCommunity'

function studyAreaLabel(area: LabStudyArea): string {
  const source = BOUNDARY_SOURCE_OPTIONS.find((option) => option.value === area.source)
  const level = getLevelOptionsForSource(area.source as BoundarySource).find((option) => option.value === area.level)
  return [source?.label ?? area.source, level?.label].filter(Boolean).join(' · ')
}

function readFilter(params: URLSearchParams): IndexFilterState {
  const area = params.get('area')
  return {
    query: params.get('q') ?? '',
    theme: INDEX_THEMES.find((theme) => theme.id === params.get('topic'))?.id ?? null,
    coverage: area === 'pg' || area === 'bc' ? area : null,
  }
}

/** The indices saved on this device, each with a link that opens it. */
function useSavedIndexLinks() {
  const [links, setLinks] = useState<Array<{ id: string; label: string; href: string }>>([])
  useEffect(() => {
    let cancelled = false
    Promise.all(
      loadSavedIndexes().map(async ({ id, label, state }) => {
        const share = await encodeScoreBuilderShareState(state)
        return { id, label, href: `/score-builder?${new URLSearchParams({ s: share })}` }
      }),
    )
      .then((next) => {
        if (!cancelled) setLinks(next)
      })
      .catch(() => {
        // An entry this version cannot read stays in the Index Lab's own list.
      })
    return () => {
      cancelled = true
    }
  }, [])
  return links
}

/**
 * The Labs landing page: the three labs, then every index PGMaps holds. Each lab is a separate page
 * that shows only its own concept; this page is the one place they are listed side by side.
 */
export default function Labs() {
  const [recalled, setRecalled] = useState(recallLabStudyArea)
  const studyArea = recalled?.source === DEFAULT_STUDY_SOURCE ? null : recalled
  const saved = useSavedIndexLinks()

  const [searchParams, setSearchParams] = useSearchParams()
  const [filter, setFilter] = useState(() => readFilter(searchParams))
  const entries = useMemo(() => filterIndexCatalogue(filter), [filter])
  const changeFilter = (next: IndexFilterState) => {
    setFilter(next)
    // Built on the address as it stands: router params can lag it.
    const params = new URLSearchParams(window.location.search)
    for (const [key, value] of [
      ['q', next.query],
      ['topic', next.theme],
      ['area', next.coverage],
    ] as const) {
      if (value) params.set(key, value)
      else params.delete(key)
    }
    setSearchParams(params, { replace: true })
  }

  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] sm:pb-12 md:py-10">
        <header className="mb-5 sm:mb-6">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Labs</h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Open one of the indices below, or build, map and compare your own.
          </p>
          {studyArea && (
            <p className="mt-2 text-sm text-muted-foreground" data-labs-study-area="true">
              Opening on your last study area:{' '}
              <span className="font-medium text-foreground">{studyAreaLabel(studyArea)}</span>.{' '}
              <TextButton
                onClick={() => {
                  forgetLabStudyArea()
                  setRecalled(null)
                }}
              >
                Reset
              </TextButton>
            </p>
          )}
        </header>

        <div className="grid gap-3 md:grid-cols-3" data-labs-grid="true">
          {SCORE_LABS.map((lab) => {
            const { icon: Icon, color, question, starters } = LAB_CARDS[lab.kind]
            return (
              <div
                key={lab.kind}
                className="relative flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-primary/50"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={cn(
                      // The tile colour is the lab's own, so it keeps its palette under an Appearance theme.
                      'fixed-palette flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                      color,
                    )}
                  >
                    <Icon className="h-4 w-4 text-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold text-foreground">
                      <Link
                        to={labHref(lab, studyArea)}
                        data-lab-card={lab.kind}
                        className='after:absolute after:inset-0 after:rounded-lg after:content-[""] focus-visible:outline-none'
                      >
                        {lab.title}
                      </Link>
                    </h2>
                    <p className="text-sm leading-relaxed text-muted-foreground">{question}</p>
                  </div>
                  <ArrowRight aria-hidden className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                </div>
                <div className="relative z-10 mt-auto flex flex-wrap gap-x-4 gap-y-1 text-sm sm:pl-12">
                  {starters.map((starter) => (
                    <Link
                      key={starter.href}
                      to={starter.href}
                      className="rounded font-medium text-link hover:text-link-hover touch:inline-flex touch:min-h-9 touch:items-center"
                    >
                      {starter.label}
                    </Link>
                  ))}
                </div>
              </div>
            )
          })}
        </div>

        {saved.length > 0 && (
          <section className="mt-6" aria-labelledby="labs-saved" data-labs-saved="true">
            <h2 id="labs-saved" className="mb-2 text-lg font-semibold text-foreground">
              Your indices
            </h2>
            <ul className="flex flex-wrap gap-2">
              {saved.map((entry) => (
                <li key={entry.id}>
                  <Link
                    to={entry.href}
                    className="inline-flex items-center rounded-md border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent touch:min-h-10"
                  >
                    {entry.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-8" aria-labelledby="labs-indices">
          <h2 id="labs-indices" className="mb-3 text-lg font-semibold text-foreground">
            All indices
          </h2>
          <IndexCatalogueFilters value={filter} onChange={changeFilter} count={entries.length} className="mb-5" />
          <IndexCatalogue entries={entries} />
        </section>
      </div>
    </div>
  )
}
