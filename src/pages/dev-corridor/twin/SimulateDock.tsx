import { Plus, X } from 'lucide-react'
import { StyledSelect } from '@/components/ui/styled-select'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { movesWords } from './compare'
import { failsAt, failureWords } from './failure'
import {
  clock,
  formatReading,
  kindDetails,
  kindNames,
  midSentence,
  onRecord,
  phone,
  workKinds,
  type InterventionKind,
} from './model'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { Dot, readingText } from './parts'
import { useTwin, type Branch } from './store'
import { chosenAt, movedBy, offered, whenWords, windWhatIf } from './whatIf'

const isWork = (kind: InterventionKind) => (workKinds as readonly string[]).includes(kind)

/** What can be tried at a place, on which branch, and what has been added to it. */
export function SimulateDock({ onCompare }: { onCompare: () => void }) {
  const { site, condition, branch, setBranch, comparing, setComparing, items, setItems, intervene, saved, time, live } =
    useTwin()
  const compact = useMediaQuery(phone)
  const chosen = chosenAt(site, condition)
  const name = midSentence(chosen.name)
  const here = saved.filter((item) => item.site === site.id)
  const { own, rest, left } = offered(site, chosen)
  const several = site.conditions.length > 1
  const group = (title: string, kinds: readonly InterventionKind[], others: boolean) =>
    kinds.length > 0 && (
      <div className="tw-kinds" role="group" aria-label={title}>
        <b>{title}</b>
        {(
          [
            ['Events', kinds.filter((kind) => !isWork(kind))],
            ['Work', kinds.filter(isWork)],
          ] as const
        ).map(
          ([label, list]) =>
            list.length > 0 && (
              <div key={label}>
                <span>{label}</span>
                {list.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className={isWork(kind) ? 'is-work' : ''}
                    title={`${kindDetails[kind]}. Acts on ${movesWords(site, kind)}.`}
                    onClick={() => intervene(kind)}
                  >
                    <Plus size={11} /> {kindNames[kind]}
                    {others && <small>{movesWords(site, kind)}</small>}
                  </button>
                ))}
              </div>
            ),
        )}
      </div>
    )
  const now = live(chosen)
  const plain = formatReading(chosen, valueAt(chosen.series, time))
  const fails = failsAt(chosen, now.series)
  return (
    <div className="tw-dock tw-card" role="group" aria-label="What if">
      <header>
        <b>What if, {several ? site.name : `${name} at ${chosen.place}`}</b>
        <span className="tw-seg" role="group" aria-label="Branch">
          {(['A', 'B'] as Branch[]).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={!comparing && branch === id}
              onClick={() => {
                setBranch(id)
                setComparing(false)
              }}
            >
              Branch {id}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={comparing}
            onClick={() => {
              setComparing(true)
              onCompare()
            }}
          >
            Compare
          </button>
        </span>
        {here.length > 0 && (
          <StyledSelect
            aria-label="Saved simulations"
            value=""
            onValueChange={(picked) => setItems(() => here.find((item) => item.name === picked)?.items ?? [])}
          >
            <option value="">Saved {here.length}</option>
            {here.map((item) => (
              <option key={item.name}>{item.name}</option>
            ))}
          </StyledSelect>
        )}
      </header>
      {comparing && (
        <p>
          The map shows branch {branch}, and what you add goes to branch {branch}. Press Branch{' '}
          {branch === 'A' ? 'B' : 'A'} to change that one.
        </p>
      )}
      {/* On a phone the panel with the answer is under a button, so the answer is here too. */}
      {compact && (
        <p className="tw-docknow">
          <Dot level={now.level} />
          <span>
            {clock(site, time)}: {chosen.readingOf} <b>{readingText(now)}</b>
            {plain !== readingText(now) && `, ${plain} in the outlook`}
            {fails !== null && `. ${failureWords(site, fails, time)}`}
          </span>
        </p>
      )}
      {group(several ? `Acts on ${name}` : 'Try', own, false)}
      {!own.length && rest.length > 0 && (
        <p>{onRecord(chosen) ? `The ${name} is on record: nothing changes it.` : `Nothing to try acts on ${name}.`}</p>
      )}
      {group(own.length ? 'Acts only on the rest here' : 'Acts on the rest here', rest, true)}
      {items.length ? (
        <ul aria-label={`In branch ${branch}`}>
          {items.map((item) => (
            <li key={item.id} className={isWork(item.kind) ? 'is-work' : ''}>
              <span>
                <b>{kindNames[item.kind]}</b> {whenWords(site, item)}
                <small>
                  {item.kind === 'wind' ? windWhatIf(site, item.at) : kindDetails[item.kind]}
                  {!movedBy(site, item.kind).includes(chosen) && `. Not on ${name}`}
                </small>
              </span>
              <button
                type="button"
                aria-label={`Remove ${kindNames[item.kind]}, ${whenWords(site, item)}`}
                onClick={() => setItems((old) => old.filter((other) => other.id !== item.id))}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : own.length + rest.length > 0 ? (
        <p>
          Branch {branch} is empty. What you add lands{' '}
          {time > 0.05 ? `at ${clock(site, time)}` : 'an hour from now, or at the time on the timeline'}.
          {left.length > 0 && (
            <span title={`Left out: ${left.map((kind) => kindNames[kind].toLowerCase()).join(', ')}`}>
              {' '}
              {left.includes('wind') && site.lines.some((line) => line.asset && line.kind === 'pipe')
                ? 'Wind is left out: it does nothing to a buried pipe.'
                : 'What would change nothing here is left out.'}
            </span>
          )}
        </p>
      ) : (
        <p>What is watched here is on record, so there is nothing to try on it.</p>
      )}
    </div>
  )
}
