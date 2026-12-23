import { useId } from 'react'
import { Ban, TriangleAlert } from 'lucide-react'
import type { Clearance, Hazard } from './hazardGate'
import { sources } from './sources'

/** What stops a mission, then what to watch for, each with the rule or the reading behind it. */
export function HazardNotes({ hazards }: { hazards: readonly Hazard[] }) {
  return (
    <ul className="tw-hazards">
      {hazards.map((item) => (
        <li key={item.id} data-stop={item.stop || undefined}>
          {item.stop ? <Ban size={15} aria-hidden="true" /> : <TriangleAlert size={15} aria-hidden="true" />}
          <div>
            <b>
              {item.title} {item.drill && <em className="tw-drill">Drill</em>}
            </b>
            <p>
              {item.text}
              {item.source && (
                <>
                  {' '}
                  {(item.id === 'fire-airspace' ? [item.source, sources.dronesAtFires] : [item.source]).map(
                    (source, i) => (
                      <span key={source.href}>
                        {i > 0 && ', '}
                        <a className="tw-textlink" href={source.href} target="_blank" rel="noreferrer">
                          {source.label}
                        </a>
                      </span>
                    ),
                  )}
                </>
              )}
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Who lets a mission past what holds it, and on what terms. Both go on the mission and in the shift log. */
export function ClearanceFields({
  held,
  value,
  onChange,
}: {
  held: readonly Hazard[]
  value: Pick<Clearance, 'who' | 'why'>
  onChange: (value: Pick<Clearance, 'who' | 'why'>) => void
}) {
  const id = useId()
  const by = [...new Set(held.map((item) => item.by).filter(Boolean))]
  return (
    <div className="tw-clearance">
      <p>
        It cannot go until it is cleared by {by.join(', and by ')}. The name and the reason are kept on the mission and
        in the shift log.
      </p>
      <div className="tw-fields">
        <label htmlFor={`${id}-who`}>
          Cleared by
          <input
            id={`${id}-who`}
            value={value.who}
            maxLength={90}
            placeholder="Name and role"
            onChange={(event) => onChange({ ...value, who: event.target.value })}
          />
        </label>
        <label htmlFor={`${id}-why`}>
          Why it may go
          <input
            id={`${id}-why`}
            value={value.why}
            maxLength={240}
            placeholder="What they said, and on what terms"
            onChange={(event) => onChange({ ...value, why: event.target.value })}
          />
        </label>
      </div>
    </div>
  )
}
