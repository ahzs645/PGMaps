import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  bareWords,
  landOf,
  landWords,
  parcelColors,
  parcelKind,
  parcelName,
  planWords,
  type Dig,
  type Parcel,
} from './land'
import { Section, Sources } from './parts'
import { sources } from './sources'
import { useTwin } from './store'

/** Whose land a dig could be on. The report's position is too rough to say which, so it never points at one owner. */
export function LandSection({ dig }: { dig: Dig }) {
  const { parcel, setParcel, setDialog } = useTwin()
  const [all, setAll] = useState(false)
  const land = landOf(dig)
  const lots = [...land.private, ...land.public]
  const shown = all ? lots : lots.slice(0, 4)
  const row = (item: Parcel) => (
    <li key={item.id}>
      <button
        type="button"
        aria-pressed={parcel === item.id}
        onClick={() => setParcel(parcel === item.id ? null : item.id)}
      >
        <i className="tw-dot" style={{ background: parcelColors[parcelKind(item)] }} />
        <span>
          <b>{parcelName(item)}</b>
          <small>
            {item.pid ? `PID ${item.pid}, ` : ''}
            {item.ha} ha
          </small>
        </span>
        <span className="tw-right">
          <small>{item.pipeM ? `${item.pipeM} m of pipe` : 'beside the pipe'}</small>
        </span>
      </button>
    </li>
  )
  return (
    <Section title="Whose land" detail={`${lots.length} it could be`}>
      <p>The report is good to about 1 km, so the work could be on {landWords(dig)}. It does not say which.</p>
      <ul className="tw-list">{shown.map(row)}</ul>
      {lots.length > 4 && (
        <button type="button" className="tw-link" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${lots.length}`}
        </button>
      )}
      {bareWords(dig) && <p>{bareWords(dig)}</p>}
      {planWords(dig) && <p>The pipe is drawn inside right-of-way {planWords(dig)} here.</p>}
      <p className="tw-legend">
        The faint lots on the map are not among these. Owner names are not public in this map. Search the title by its
        PID to find who to write to.
      </p>
      <Sources list={[sources.parcels]} />
      <Button size="xs" variant="outline" onClick={() => setDialog({ kind: 'digs' })}>
        Compare with the other digs
      </Button>
    </Section>
  )
}
