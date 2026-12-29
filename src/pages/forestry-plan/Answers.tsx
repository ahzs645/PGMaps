import { Fragment, useState } from 'react'
import { CircleCheck, CircleHelp, CircleMinus, CircleX, Clock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { FormField, FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import type { FspUnit } from '@/lib/legal/ground/fspUnits'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import { overall, spoken, type Given } from './answers'
import type { Shape } from '../block-planning/plan'
import type { LawSection } from './law'
import { PlanReader } from './PlanReader'
import { TakeOut } from './TakeOut'
import { HazardTable, WaterTable } from './AnswerTables'
import { TONES, TOPICS, VERDICTS, type Topic, type Verdict } from './rulings'
import { checks, type Check } from './selection'

const icons = { meets: CircleCheck, short: CircleX, settle: CircleHelp, none: CircleMinus, later: Clock }
const colours: Record<Verdict, string> = {
  meets: 'text-success',
  short: 'text-danger',
  settle: 'text-warning',
  none: 'text-muted-foreground',
  later: 'text-muted-foreground',
}
/** What a reviewer can answer. */
const order: Verdict[] = ['short', 'settle', 'meets', 'none']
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

/** One answer in full: what to do, what it rests on, and the reviewer's way to change it. */
function Detail({
  answer: a,
  busy,
  give,
  withdraw,
  statePlan,
  openReview,
  openCheck,
  units,
  answers,
  ground,
  boundary,
  cut,
}: Actions & { answer: Given; answers: Given[] }) {
  const [editing, setEditing] = useState(false)
  const { verdict, words } = spoken(a)
  const { open } = a
  // The plan is read below, so its answer needs only the next step here.
  const brief = a.topic === 'fsp' && verdict === 'settle' && !a.ruling ? a.next : undefined
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <Badge tone={TONES[verdict]}>{VERDICTS[verdict]}</Badge>
        <InfoTip label="What this answer rests on">
          <span className="block space-y-1.5 [&>span]:block">
            {brief && <span>{words}</span>}
            {a.ruling && (
              <span>
                Worked out as “{VERDICTS[a.verdict].toLowerCase()}”: {a.words}
              </span>
            )}
            <span>
              {a.from === 'review'
                ? 'Rests on what you answered in Review.'
                : 'Rests on public maps, your design and PGMaps’ measurements. Nobody has confirmed them.'}
            </span>
            {a.more && !a.ruling && <span>{a.more}</span>}
            {a.assumes && <span>Assumes: {a.assumes}</span>}
            {a.law && <span className="text-muted-foreground">{a.law}</span>}
          </span>
        </InfoTip>
        {a.ruling && <span className="text-xs text-muted-foreground">Your answer · {a.ruling.date}</span>}
        {!editing && (
          <span className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              aria-label={'Change the answer on ' + TOPICS[a.topic].toLowerCase()}
              onClick={() => setEditing(true)}
            >
              Change
            </Button>
            {open && (
              <Button size="sm" onClick={() => ('review' in open ? openReview(open.review) : openCheck(open.check))}>
                {'review' in open ? 'Open in Review' : 'Open ' + checks[open.check][0]}
              </Button>
            )}
          </span>
        )}
      </div>
      <p className="mt-2">{brief ?? words}</p>
      {!brief && !a.ruling && a.next && <p className="mt-1 font-medium">{a.next}</p>}
      {a.stale && (
        <p className="mt-1 text-warning" role="status">
          Something changed since you answered. It now works out as “{VERDICTS[a.verdict].toLowerCase()}”: {a.words}{' '}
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
      {editing && (
        <Edit
          answer={a}
          busy={busy}
          save={(v, w) => {
            give(a, v, w)
            setEditing(false)
          }}
          clear={() => {
            withdraw(a.topic)
            setEditing(false)
          }}
          close={() => setEditing(false)}
        />
      )}
      {a.closed && (verdict === 'short' || verdict === 'settle') && !editing && (
        <TakeOut
          ids={a.closed}
          geometry={boundary.geometry}
          hectares={boundary.hectares}
          road={boundary.road}
          followers={boundary.followers}
          busy={busy}
          use={(geometry) => cut(a.topic, geometry)}
        />
      )}
      {a.water && !editing && <WaterTable bodies={a.water} />}
      {a.hazard && !editing && <HazardTable form={a.hazard} />}
      {a.topic === 'fsp' && (
        <PlanReader
          units={units}
          answers={answers}
          ground={ground}
          chosen={a.plan}
          busy={busy}
          use={statePlan}
          ask={() => openReview('fsp')}
        />
      )}
    </div>
  )
}

/** One rule in the list: what is left to do, or what falls short. The rest is a press away. */
function Row({ answer: a, show }: { answer: Given; show: () => void }) {
  const { verdict, words } = spoken(a)
  const Icon = icons[verdict]
  return (
    <li aria-label={TOPICS[a.topic]} className="relative min-w-0 border-b">
      <button
        type="button"
        onClick={show}
        className="flex h-full w-full gap-2 rounded-sm py-2.5 text-left text-sm hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className={'mt-0.5 size-4 shrink-0 ' + colours[verdict]} aria-hidden="true" />
        <span className="min-w-0">
          <span className="font-semibold">{TOPICS[a.topic]}</span>
          <span className="sr-only">: {VERDICTS[verdict]}.</span>{' '}
          <span className="block text-muted-foreground">
            {verdict === 'settle' && !a.ruling ? (a.next ?? words) : words}
          </span>
          {a.stale && <span className="block text-warning">Something changed since you answered. Look again.</span>}
        </span>
      </button>
    </li>
  )
}

interface Actions {
  busy: boolean
  give: (answer: Given, verdict: Verdict, words: string) => void
  withdraw: (topic: Topic) => void
  statePlan: (id: string, amendment?: string) => void
  openReview: (section: LawSection) => void
  openCheck: (check: Check) => void
  /** The block as the schedule cuts it, and the way to save a boundary without the ground a rule closes. */
  boundary: Pick<Parameters<typeof TakeOut>[0], 'geometry' | 'hectares' | 'road' | 'followers'>
  cut: (topic: Topic, geometry: Shape) => void
  /** The stewardship plans in force over the block, and the ground read they come from. */
  units: readonly FspUnit[]
  ground?: GroundRead
}

/** The block's answer in one line, for the top of the page. */
export function Headline({
  name,
  answers,
  unread,
}: {
  name: string
  answers: Given[]
  /** Its public records have not been read, so nothing falling short says little. */
  unread: boolean
}) {
  const { verdict, brief } = overall(answers)
  const Lead = icons[verdict]
  return (
    <p className="flex min-w-0 gap-2 text-sm" role="status" aria-label="Does it meet the rules, in short">
      <Lead className={'size-5 shrink-0 ' + colours[verdict]} aria-hidden="true" />
      <span className="min-w-0">
        <span className="font-semibold">Does {name} meet the rules?</span>{' '}
        {unread && verdict !== 'short' ? 'Not known until its public records are read.' : brief}
        <InfoTip label="About these answers">
          Worked out from your answers in Review, your design and public maps, so it is a planning answer. The
          professional who signs the plan decides. Change any answer you see differently.
        </InfoTip>
      </span>
    </p>
  )
}

/** The answer to each rule for the working block: what needs doing first, then the settled ones by name. */
export default function Answers({ answers, ...actions }: Actions & { answers: Given[] }) {
  const [shown, setShown] = useState<Topic>()
  const answer = answers.find((a) => a.topic === shown)
  const of = (...verdicts: Verdict[]) =>
    verdicts.flatMap((v) => answers.filter((a) => spoken(a).verdict === v && !a.stale && !a.known))
  // A settled answer whose ground changed is work again.
  const open = [...of('short', 'settle'), ...answers.filter((a) => a.stale)]
  const lists = [
    { title: 'Settled', answers: of('meets', 'none') },
    { title: 'After logging', answers: of('later') },
  ].filter((l) => l.answers.length)
  const known = answers.filter((a) => a.known)
  const [showsKnown, setShowsKnown] = useState(false)
  if (showsKnown && known.length) lists.push({ title: 'What you already know', answers: known })
  return (
    <section aria-label="Does it meet the rules" id="rules" className="min-w-0 scroll-mt-20">
      {open.length > 0 && (
        <>
          <h2 className="text-lg font-semibold">To do</h2>
          <ul className="mt-1 grid gap-x-8 border-t md:grid-cols-2">
            {open.map((a) => (
              <Row key={a.topic} answer={a} show={() => setShown(a.topic)} />
            ))}
          </ul>
        </>
      )}
      {lists.map((list, i) => (
        <Fragment key={list.title}>
          <h2 className={'text-lg font-semibold' + (open.length || i ? ' mt-5' : '')}>{list.title}</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {list.answers.map((a) => {
              const { verdict } = spoken(a)
              const Icon = icons[verdict]
              return (
                <li key={a.topic} aria-label={TOPICS[a.topic]} className="relative">
                  <Button size="sm" variant="outline" onClick={() => setShown(a.topic)}>
                    <Icon className={colours[verdict]} aria-hidden="true" />
                    {TOPICS[a.topic]}
                    <span className="sr-only">: {VERDICTS[verdict]}</span>
                  </Button>
                </li>
              )
            })}
          </ul>
        </Fragment>
      ))}
      {known.length > 0 && !showsKnown && (
        <p className="mt-5 flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
          Not counted: {known.map((a) => TOPICS[a.topic].toLowerCase()).join(', ')}.
          <Button size="sm" variant="ghost" onClick={() => setShowsKnown(true)}>
            Show
          </Button>
          <InfoTip label="What is not counted">
            Most planners know these before they draw a block. If the block falls short of one, it moves to the list
            above. My defaults can count them always.
          </InfoTip>
        </p>
      )}
      {answer && (
        <PanelDialog
          title={TOPICS[answer.topic]}
          size={answer.topic === 'fsp' ? 'lg' : 'md'}
          // One height for every part of a plan, so its tabs stay under the pointer.
          className={answer.topic === 'fsp' ? 'h-[88dvh] bg-card' : undefined}
          onClose={() => setShown(undefined)}
        >
          <div className="text-sm">
            <Detail
              answer={answer}
              answers={answers}
              {...actions}
              cut={(topic, geometry) => {
                setShown(undefined)
                actions.cut(topic, geometry)
              }}
            />
          </div>
        </PanelDialog>
      )}
    </section>
  )
}
