import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ArrowRight, Calculator, Flame, type LucideIcon } from 'lucide-react'
import { TextButton } from '@/components/ui/text-button'
import { BOUNDARY_SOURCE_OPTIONS, getLevelOptionsForSource, type BoundarySource } from '@/lib/studyArea'
import { cn } from '@/lib/utils'
import { SCORE_LABS, labHref, type LabStudyArea, type ScoreLabKind } from '@/maps/scorebuilder/lib/labs'
import { forgetLabStudyArea, recallLabStudyArea } from '@/maps/scorebuilder/lib/labStudyArea'

const LAB_CARDS: Record<ScoreLabKind, { icon: LucideIcon; color: string; detail: string }> = {
  index: {
    icon: Calculator,
    color: 'bg-cyan-600',
    detail: 'Weigh several metrics into one score, rank regions, and export the results.',
  },
  density: {
    icon: Flame,
    color: 'bg-amber-500',
    detail: 'Pick a single metric and see where it is highest and lowest.',
  },
  correlate: {
    icon: Activity,
    color: 'bg-indigo-500',
    detail: 'Pick two metrics and see how strongly they move together, region by region.',
  },
}

/** The starting study area needs no carrying, so it never shows as remembered. */
const DEFAULT_STUDY_SOURCE = 'cityCommunity'

function studyAreaLabel(area: LabStudyArea): string {
  const source = BOUNDARY_SOURCE_OPTIONS.find((option) => option.value === area.source)
  const level = getLevelOptionsForSource(area.source as BoundarySource).find((option) => option.value === area.level)
  return [source?.label ?? area.source, level?.label].filter(Boolean).join(' · ')
}

/**
 * The Labs landing page. Each lab is a separate page that shows only its own concept;
 * this page is the one place they are listed side by side.
 */
export default function Labs() {
  const [recalled, setRecalled] = useState(recallLabStudyArea)
  const studyArea = recalled?.source === DEFAULT_STUDY_SOURCE ? null : recalled

  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] sm:pb-12 md:py-12">
        <div className="mb-6 text-center sm:mb-10">
          <h1 className="mb-3 text-3xl font-bold tracking-tight sm:text-5xl">Labs</h1>
          <p className="mx-auto max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-lg">
            Three ways to analyze Prince George regions. Each lab focuses on one question; come back here to switch.
          </p>
          {studyArea && (
            <p className="mt-3 text-sm text-muted-foreground" data-labs-study-area="true">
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
        </div>

        <div className="grid gap-4 sm:gap-5 md:grid-cols-3" data-labs-grid="true">
          {SCORE_LABS.map((lab) => {
            const { icon: Icon, color, detail } = LAB_CARDS[lab.kind]
            return (
              <Link
                key={lab.kind}
                to={labHref(lab, studyArea)}
                data-lab-card={lab.kind}
                className="group flex h-full flex-col rounded-lg border bg-card p-4 transition-all duration-200 hover:border-primary/50 hover:shadow-lg sm:rounded-xl sm:p-6"
              >
                <div
                  className={cn(
                    // The tile colour is the lab's own, so it keeps its palette under an Appearance theme.
                    'fixed-palette mb-3 flex h-10 w-10 items-center justify-center rounded-lg sm:mb-4 sm:h-12 sm:w-12',
                    color,
                  )}
                >
                  <Icon className="h-4 w-4 text-white sm:h-6 sm:w-6" />
                </div>
                <h2 className="mb-2 text-lg font-semibold text-foreground sm:text-xl">{lab.title}</h2>
                <p className="text-sm leading-6 text-muted-foreground sm:text-base">{lab.description}</p>
                <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{detail}</p>
                <div className="mt-3 flex items-center gap-1 text-sm font-medium text-primary transition-all group-hover:gap-2 sm:mt-5">
                  Open {lab.title}
                  <ArrowRight className="h-4 w-4" />
                </div>
              </Link>
            )
          })}
        </div>
      </div>
    </div>
  )
}
