import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { examples, type Example } from './grid'
import { lessons, lessonUrl, deck, type Lesson } from './lessons'

export interface Scenario {
  lesson: Lesson
  site: Example
  testing: boolean
  reset: () => void
}

export function ScenarioControls({
  scenario,
  children,
  result,
  plot,
  ready,
}: {
  scenario: Scenario
  children?: ReactNode
  result?: string
  plot?: string
  ready: boolean
}) {
  const { lesson, site, testing, reset } = scenario
  const navigate = useNavigate()
  const index = lessons.indexOf(lesson)
  const jump = (i: number) => navigate(lessonUrl(lessons[i].id, site.value))
  return (
    <div aria-label="Scenario controls" role="group" className="space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <span>
          Scenario {index + 1} of {lessons.length}
        </span>
        <a className="underline" href={deck + '#page=' + parseInt(lesson.pages)} target="_blank" rel="noreferrer">
          PDF · {lesson.pages}
        </a>
      </div>
      <SelectField
        hideLabel
        label="Scenario"
        value={lesson.id}
        onChange={(e) => navigate(lessonUrl(e.target.value, site.value))}
      >
        {lessons.map((item, i) => (
          <option key={item.id} value={item.id}>
            {i + 1}. {item.title}
          </option>
        ))}
      </SelectField>
      {children ?? (
        <SelectField
          label="Study area · 9 ha"
          value={site.value}
          onChange={(e) => navigate(lessonUrl(lesson.id, e.target.value, testing))}
        >
          {examples.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </SelectField>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="outline" onClick={() => jump(index - 1)} disabled={!index}>
          <ChevronLeft />
          Previous
        </Button>
        <Button size="sm" variant="outline" onClick={() => jump(index + 1)} disabled={index === lessons.length - 1}>
          Next
          <ChevronRight />
        </Button>
        <Button size="sm" variant="ghost" onClick={reset} aria-label="Reset scenario">
          <RotateCcw />
          Reset
        </Button>
      </div>
      <p>{lesson.note}</p>
      {ready && (
        <div className="space-y-1">
          <output aria-label="Scenario result" className="block rounded-md bg-muted p-2 font-medium tabular-nums">
            {testing ? 'Test' : 'Baseline'} · {result}
          </output>
          <Button size="sm" asChild>
            <Link to={lessonUrl(lesson.id, site.value, !testing) + (plot ? '&plot=' + plot : '')}>
              {testing ? 'Return to baseline' : lesson.trial.label}
            </Link>
          </Button>
        </div>
      )}
    </div>
  )
}
