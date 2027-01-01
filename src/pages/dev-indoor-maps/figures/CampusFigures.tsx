import { lazy, Suspense } from 'react'
import {
  ArrowLeftRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Compass,
  DoorOpen,
  GitFork,
  Hash,
  Layers3,
  LayoutDashboard,
  Route,
  Waypoints,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ListState } from '@/components/ui/result-list'
import { AppSelect } from '@/components/ui/select'
import { TabBar } from '@/components/ui/tab-bar'
import type { FigureProps } from './figureTypes'
import TimeBudget from './TimeBudget'

const figures = [
  { value: 'time', label: 'Walk times', icon: Clock3, title: 'What can you reach on a short walk?', Chart: TimeBudget },
  {
    value: 'stairs',
    label: 'Avoiding stairs',
    icon: ArrowLeftRight,
    title: 'Where does avoiding stairs add time?',
    Chart: lazy(() => import('./StairComparison')),
  },
  {
    value: 'detours',
    label: 'Detours',
    icon: Waypoints,
    title: 'How much farther is the walk than the straight line?',
    Chart: lazy(() => import('./WalkDetours')),
  },
  {
    value: 'shapes',
    label: 'Route shapes',
    icon: Route,
    title: 'Walks at the same scale',
    Chart: lazy(() => import('./WalkShapes')),
  },
  {
    value: 'destinations',
    label: 'Shared destinations',
    short: 'Destinations',
    icon: DoorOpen,
    title: 'How many rooms share the same destination?',
    Chart: lazy(() => import('./DestinationShare')),
  },
  {
    value: 'buildings',
    label: 'Between buildings',
    short: 'Buildings',
    icon: Building2,
    title: 'When the closest destination is in another building',
    Chart: lazy(() => import('./BuildingFlows')),
  },
  {
    value: 'next',
    label: 'Next closest',
    icon: GitFork,
    title: 'How much longer is the next closest walk?',
    Chart: lazy(() => import('./NextChoice')),
  },
  {
    value: 'use',
    label: 'Room use',
    icon: LayoutDashboard,
    title: 'Walking distance by room use',
    Chart: lazy(() => import('./RoomUses')),
  },
  {
    value: 'elevation',
    label: 'Elevation',
    icon: Layers3,
    title: 'Walking distance by elevation',
    Chart: lazy(() => import('./CampusSection')),
  },
  {
    value: 'numbers',
    label: 'Room numbers',
    icon: Hash,
    title: 'Which floor is that room on?',
    Chart: lazy(() => import('./RoomNumbers')),
  },
  {
    value: 'directions',
    label: 'Path directions',
    short: 'Directions',
    icon: Compass,
    title: 'Which way do the paths run?',
    Chart: lazy(() => import('./HallDirections')),
  },
] as const

const label = 'Campus diagrams'
const id = 'campus-figure'

/** One active figure at a time. The address keeps the choice through a trip to the map and back. */
export function CampusFigures({
  figure,
  onFigure,
  ...props
}: FigureProps & { figure: string | null; onFigure: (value?: string) => void }) {
  const index = Math.max(
    0,
    figures.findIndex((choice) => choice.value === figure),
  )
  const { Chart, title, value } = figures[index]
  const choose = (next: string) => onFigure(next === figures[0].value ? undefined : next)
  const step = (by: number) => choose(figures[(index + by + figures.length) % figures.length].value)
  return (
    <section
      aria-label={label}
      className="min-w-0 rounded-lg border bg-card text-card-foreground lg:grid lg:grid-cols-[12rem_minmax(0,1fr)]"
    >
      <div className="hidden border-r p-2 lg:block">
        <h2 className="px-3 pb-2 pt-1 text-xs font-medium text-muted-foreground">{label}</h2>
        <TabBar
          idPrefix={id}
          orientation="responsive"
          className="flex-col gap-0.5 bg-transparent p-0 [&>button]:justify-start [&>button]:gap-2 [&>button]:py-2"
          activeClassName="bg-selected font-semibold ring-1 ring-inset ring-selected-border shadow-none"
          options={figures}
          value={value}
          label={label}
          onChange={choose}
        />
      </div>
      <div className="flex items-center gap-1.5 border-b p-2 lg:hidden">
        <AppSelect
          triggerAriaLabel={label}
          className="min-w-0 flex-1"
          options={figures.map((option, i) => ({
            value: option.value,
            label: option.label,
            selectedLabel: i + 1 + ' / ' + figures.length + ' · ' + ('short' in option ? option.short : option.label),
          }))}
          value={value}
          onValueChange={choose}
        />
        <Button
          size="icon-sm"
          touchSize="default"
          variant="outline"
          aria-label="Previous diagram"
          onClick={() => step(-1)}
        >
          <ChevronLeft />
        </Button>
        <Button size="icon-sm" touchSize="default" variant="outline" aria-label="Next diagram" onClick={() => step(1)}>
          <ChevronRight />
        </Button>
      </div>
      {figures.map((option) => (
        <div
          key={option.value}
          id={id + '-panel-' + option.value}
          role="tabpanel"
          aria-label={option.label}
          hidden={option.value !== value}
          className="min-w-0 space-y-3 p-3 sm:p-5"
        >
          {option.value === value && (
            <>
              <h2 className="text-base font-semibold tracking-tight" aria-live="polite">
                {title}
              </h2>
              <Suspense fallback={<ListState loading loadingLabel="Drawing the diagram…" />}>
                <Chart {...props} />
              </Suspense>
            </>
          )}
        </div>
      ))}
    </section>
  )
}
