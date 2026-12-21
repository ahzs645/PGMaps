import { useState } from 'react'
import { CircleCheck, CircleHelp, CircleMinus, CircleX, PenLine } from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FormField, FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { overall, spoken, type Given } from './answers'
import type { LawSection } from './law'
import { TOPICS, VERDICTS, type Topic, type Verdict } from './rulings'
import { checks, type Check } from './selection'

const tones: Record<Verdict, BadgeTone> = { meets: 'success', short: 'danger', settle: 'warning', none: 'neutral' }
const icons = { meets: CircleCheck, short: CircleX, settle: CircleHelp, none: CircleMinus }
const colours: Record<Verdict, string> = {
  meets: 'text-success',
  short: 'text-danger',
  settle: 'text-warning',
  none: 'text-muted-foreground',
}
const order: Verdict[] = ['short', 'settle', 'meets', 'none']
const sections: Record<LawSection, string> = {
  landscape: 'landscape order',
  block: 'block rules',
  crossings: 'stream crossings',
  fsp: 'stewardship plan',
  records: 'records',
  ground: 'mapped orders',
}

function Edit({
  answer,
  busy,
  save,
  clear,
  close,
}: {
  answer: Given
  busy: boolean
  save: (verdict: Verdict, words: string) => void
  clear: () => void
  close: () => void
}) {
  const now = spoken(answer)
  const [verdict, setVerdict] = useState(now.verdict)
  const [words, setWords] = useState(now.words)
  const label = TOPICS[answer.topic]
  return (
    <form
      className="mt-2 space-y-3 rounded-md bg-muted/60 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (words.trim()) save(verdict, words.trim())
      }}
    >
      <SelectField label="Your answer" value={verdict} onValueChange={(v) => setVerdict(v as Verdict)}>
        {order.map((v) => (
          <option key={v} value={v}>
            {VERDICTS[v]}
          </option>
        ))}
      </SelectField>
      <FormField label="In your words">
        <textarea
          className={FORM_INPUT_CLASS + ' min-h-20'}
          maxLength={5000}
          value={words}
          onChange={(e) => setWords(e.target.value)}
        />
      </FormField>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" disabled={busy || !words.trim()}>
          Save my answer
        </Button>
        {answer.ruling && (
          <Button size="sm" variant="outline" type="button" disabled={busy} onClick={clear}>
            Go back to the worked-out answer
          </Button>
        )}
        <Button size="sm" variant="ghost" type="button" onClick={close} aria-label={'Cancel changing ' + label}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** The answer to each rule for the working block, worst first, each open to the reviewer's own. */
export default function Answers({
  name,
  answers,
  schedule,
  busy,
  give,
  withdraw,
  statePlan,
  openReview,
  openCheck,
}: {
  name: string
  answers: Given[]
  schedule: string
  busy: boolean
  give: (answer: Given, verdict: Verdict, words: string) => void
  withdraw: (topic: Topic) => void
  statePlan: (id: string, amendment?: string) => void
  openReview: (section: LawSection) => void
  openCheck: (check: Check) => void
}) {
  const [editing, setEditing] = useState<Topic | null>(null)
  const total = overall(answers)
  const Lead = icons[total.verdict]
  const sorted = order.flatMap((v) => answers.filter((a) => spoken(a).verdict === v))
  return (
    <section aria-label="Does it meet the rules" className="min-w-0">
      <h2 className="text-lg font-semibold">Does {name} meet the rules?</h2>
      <p className="mt-2 flex items-start gap-2 rounded-md bg-muted/60 p-3 text-sm font-medium" role="status">
        <Lead className={'mt-0.5 size-5 shrink-0 ' + colours[total.verdict]} aria-hidden="true" />
        <span>{total.words}</span>
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        For {schedule}. Worked out from your answers in Review, your design and public maps, so it is a planning answer.
        The professional who signs the plan decides. Change any answer you see differently.
      </p>
      <ul className="mt-2 divide-y">
        {sorted.map((a) => {
          const { verdict, words } = spoken(a)
          const label = TOPICS[a.topic]
          const open = a.open
          return (
            <li key={a.topic} aria-label={label} className="py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{label}</h3>
                <Badge tone={tones[verdict]}>{VERDICTS[verdict]}</Badge>
                {a.ruling && <span className="text-xs text-muted-foreground">Your answer · {a.ruling.date}</span>}
              </div>
              <p className="mt-1">{words}</p>
              {a.stale && (
                <p className="mt-1 text-warning" role="status">
                  Something changed since you answered. It now works out as “{VERDICTS[a.verdict].toLowerCase()}”:{' '}
                  {a.words}{' '}
                  <button
                    type="button"
                    className="font-medium underline"
                    disabled={busy}
                    onClick={() => give(a, a.ruling!.verdict, a.ruling!.words)}
                  >
                    Keep my answer
                  </button>
                </p>
              )}
              {!a.ruling && a.next && <p className="mt-1 text-muted-foreground">{a.next}</p>}
              {!a.ruling && a.plans && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {a.plans.map((plan) => (
                    <Button
                      key={plan.id}
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => statePlan(plan.id, plan.amendment)}
                    >
                      Use FSP {plan.id}
                    </Button>
                  ))}
                </div>
              )}
              {editing === a.topic ? (
                <Edit
                  answer={a}
                  busy={busy}
                  save={(v, w) => {
                    give(a, v, w)
                    setEditing(null)
                  }}
                  clear={() => {
                    withdraw(a.topic)
                    setEditing(null)
                  }}
                  close={() => setEditing(null)}
                />
              ) : (
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-primary">
                  {open && (
                    <button
                      type="button"
                      className="underline"
                      onClick={() => ('review' in open ? openReview(open.review) : openCheck(open.check))}
                    >
                      {'review' in open
                        ? 'Open ' + sections[open.review] + ' in Review'
                        : 'Open ' + checks[open.check][0]}
                    </button>
                  )}
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 underline"
                    aria-label={'Change the answer on ' + label.toLowerCase()}
                    onClick={() => setEditing(a.topic)}
                  >
                    <PenLine className="size-3" aria-hidden="true" />
                    Change answer
                  </button>
                </div>
              )}
              <details className="mt-1 text-xs text-muted-foreground">
                <summary className="cursor-pointer">Why</summary>
                <div className="mt-1 space-y-1">
                  {a.ruling && (
                    <p>
                      Worked out as “{VERDICTS[a.verdict].toLowerCase()}”: {a.words}
                    </p>
                  )}
                  <p>
                    {a.from === 'review'
                      ? 'Rests on what you answered in Review.'
                      : 'Rests on public maps, your design and PGMaps’ measurements. Nobody has confirmed them.'}
                  </p>
                  {a.assumes && <p>Assumes: {a.assumes}</p>}
                  {a.law && <p>{a.law}</p>}
                </div>
              </details>
              {a.commitments && a.commitments.length > 0 && (
                <details className="mt-1 text-xs">
                  <summary className="cursor-pointer text-muted-foreground">
                    {a.commitments.length} commitments that bear on this block
                  </summary>
                  <ul className="mt-1 divide-y">
                    {a.commitments.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center gap-2 py-1.5">
                        <Badge tone={tones[c.verdict]}>{VERDICTS[c.verdict]}</Badge>
                        <span className="min-w-0 grow basis-48">
                          {c.id} {c.heading}. <span className="text-muted-foreground">{c.words}</span>
                        </span>
                        <a className="text-primary underline" href={c.url} target="_blank" rel="noreferrer">
                          Page {c.page}
                        </a>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
