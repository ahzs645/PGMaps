import { Check } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { Button } from '@/components/ui/button'
import { sendWords } from './actions'
import {
  clock,
  formatReading,
  hazardLine,
  levelColors,
  levelWords,
  type TwinAction,
  type TwinCondition,
  isDrill,
  onRecord,
} from './model'
import { chanceText, Dot, likelihoodNote, readingText, Drill } from './parts'
import { useTwin, type Live } from './store'

const stages = ['Detecting', 'Working the case', 'Waiting for your approval', 'Under way', 'Closed']

/** How far the answer to a condition has come, from its level now and what has been sent. */
export function stageOf(level: Live['level'], actions: readonly TwinAction[], steps: readonly (number | undefined)[]) {
  const sent = steps.filter((step) => step !== undefined && step >= 0)
  if (actions.length && sent.length === actions.length) return sent.every((step) => step === 99) ? 4 : 3
  if (sent.length) return 2
  return level === 'low' ? 0 : 2
}

/** The top of every condition: where the case stands, its three numbers, what made it and what is ready to send. */
export function CaseCard({ item }: { item: Live }) {
  const { site, live, go, time } = useTwin()
  const { condition, level } = item
  const stepOf = useStepOf(condition)
  const stage = stageOf(level, condition.actions, condition.actions.map(stepOf))
  const { high } = condition.rule
  const siblings = condition.hazard
    ? site.conditions
        .filter((other) => other.hazard === condition.hazard && other !== condition)
        .map((other) => live(other))
    : []
  return (
    <>
      <ol className="tw-stages" aria-label="Where this case stands">
        {stages.map((name, i) => (
          <li
            key={name}
            data-state={i < stage ? 'done' : i === stage ? 'on' : 'next'}
            aria-current={i === stage ? 'step' : undefined}
          >
            <i />
            {i === stage ? (
              <b>{i === 0 ? 'Watching, nothing to approve yet' : name}</b>
            ) : (
              <span className="sr-only">{name}</span>
            )}
          </li>
        ))}
      </ol>
      <ul className="tw-stats">
        <li>
          <strong>{readingText(item)}</strong>
          <span>{condition.readingOf}</span>
        </li>
        <li>
          {condition.kind === 'clearance' ? (
            <>
              <strong>{formatReading({ ...condition, digits: 0 }, high)}</strong>
              <span>least allowed</span>
            </>
          ) : (
            <>
              <strong className={onRecord(condition) ? 'is-words' : undefined}>{chanceText(item)}</strong>
              <span title="Share of the varied runs that pass the high-risk threshold">{likelihoodNote(item)}</span>
            </>
          )}
        </li>
        <li>
          <strong style={{ color: cssPictureColour(levelColors[level]) }}>{levelWords[level].split(' ')[0]}</strong>
          <span>risk at this time</span>
        </li>
      </ul>
      {Math.abs(time) > 0.05 && (
        <p className="tw-legend">
          The numbers above are for {clock(site, time)}. The words and drafts below were written at {clock(site, 0)}.
        </p>
      )}
      {isDrill(condition) && (
        <p className="tw-legend">
          <Drill condition={condition} /> Made up for practice. Nothing like this is on record here.
        </p>
      )}
      <p>{condition.about}</p>
      {condition.clues && (
        <ul className="tw-clues">
          {condition.clues.map((clue) => (
            <li key={clue}>
              <Check size={12} aria-hidden="true" /> {clue}
            </li>
          ))}
        </ul>
      )}
      {siblings.length > 0 && (
        <div className="tw-siblings">
          The same fire is also watched from
          {siblings.map((other) => (
            <button key={other.condition.id} type="button" onClick={() => go({ condition: other.condition.id })}>
              <Dot level={other.level} /> {hazardLine(other.condition)}, {readingText(other)}
            </button>
          ))}
        </div>
      )}
      <Drafts condition={condition} quiet={stage === 0} />
    </>
  )
}

/** How far each request for a condition has come; undefined before anyone asks. */
function useStepOf(condition: TwinCondition) {
  const { runs } = useTwin()
  return (action: TwinAction) => runs[condition.id]?.find((run) => run.id === action.id)?.step
}

/** What is ready to send for a condition, and how far each has come. */
export function Drafts({ condition, quiet = false }: { condition: TwinCondition; quiet?: boolean }) {
  const { go, send } = useTwin()
  const stepOf = useStepOf(condition)
  if (!condition.actions.length) return null
  return (
    <section className="tw-drafts">
      <h3>
        Drafted for you <small>nothing leaves this page</small>
      </h3>
      <ul>
        {condition.actions.map((action) => {
          const step = stepOf(action)
          const sent = step !== undefined && step >= 0
          return (
            <li key={action.id}>
              <span>
                <b>{action.title}</b>
                <small>{action.detail}</small>
              </span>
              {sent ? (
                <span className="tw-ok" role="status">
                  <Check size={12} /> {action.steps[Math.min(step, action.steps.length - 1)]}
                </span>
              ) : (
                <Button size="xs" variant={quiet ? 'outline' : 'default'} onClick={() => send(condition.id, action.id)}>
                  {sendWords(action, condition.kind)}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      <button type="button" className="tw-link" onClick={() => go({ page: 'session', condition: condition.id })}>
        Read the drafts and how they were checked
      </button>
    </section>
  )
}
