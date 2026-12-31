import { cssPictureColour } from '@/lib/theme/picture'
import { useState } from 'react'
import { metresBetween } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import type { Crossing } from './exposure'
import { Section, Dot } from './parts'
import { wallDate, wallTime } from './shiftLog'
import { missionOver, useTwin } from './store'

/** Two buried pipes seen from the side where they cross: one end on, the other running past. */
function Crossover({ top, bottom, cover }: { top: string; bottom: string; cover?: [number?, number?] }) {
  return (
    <figure className="tw-crossover">
      <svg viewBox="0 0 160 92" role="img" aria-label={`${top} over ${bottom}`}>
        <rect y="16" width="160" height="76" fill="hsl(var(--muted))" />
        <line x2="160" y1="16" y2="16" stroke="hsl(var(--muted-foreground))" />
        <rect y="60" width="160" height="13" fill={cssPictureColour('#6f5560')} />
        <circle cx="80" cy="44" r="9" fill="hsl(var(--muted))" stroke={cssPictureColour('#ffc4d8')} strokeWidth="3" />
        {cover?.[0] !== undefined && <line x1="80" x2="80" y1="17" y2="33" stroke={cssPictureColour('#8ce4ff')} />}
        {cover?.[1] !== undefined && <line x1="126" x2="126" y1="17" y2="59" stroke={cssPictureColour('#8ce4ff')} />}
        {cover?.[0] !== undefined && (
          <text x="75" y="29" textAnchor="end">
            {cover[0]} m
          </text>
        )}
        {cover?.[1] !== undefined && (
          <text x="131" y="40">
            {cover[1]} m
          </text>
        )}
      </svg>
      <figcaption>{top} on top</figcaption>
    </figure>
  )
}

/** Where two pipelines cross: what one event does to both, what is not known, and how to find it out. */
export function CrossingSection({ crossing }: { crossing: Crossing }) {
  const { site, twin, live, go, setDialog, missions, checks, checkCrossing } = useTwin()
  const pair = [crossing.line, crossing.otherLine!].map((id) => {
    const line = site.lines.find((item) => item.id === id)!
    return { id, name: line.name, asset: twin.assets.find((item) => item.site === site.id && item.id === line.asset) }
  })
  const [a, b] = pair
  const found = checks[crossing.id]
  const [editing, setEditing] = useState(false)
  const [top, setTop] = useState(found?.top ?? '')
  const [cover, setCover] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(found?.cover ?? {}).map(([id, depth]) => [id, String(depth)])),
  )
  const operators = [...new Set(pair.map((item) => item.asset?.operator ?? item.name))]
  const place = `${a.name} and ${b.name}, km ${(crossing.along / 1000).toFixed(1)}`
  const sent = missions.find((item) => item.place?.name === place && !item.stopped)
  const near = site.conditions
    .map((item) => ({ item: live(item), distance: metresBetween(item.point, crossing.point) }))
    .filter(({ distance }) => distance < 2000)
    .sort((x, y) => x.distance - y.distance)
  const over = pair.find((item) => item.id === found?.top)
  const under = pair.find((item) => item !== over)
  const wrong = pair.some(({ id }) => cover[id] && !(Number(cover[id]) >= 0 && Number(cover[id]) < 30))
  const upside = cover[top] && pair.some(({ id }) => id !== top && cover[id] && Number(cover[id]) <= Number(cover[top]))
  return (
    <Section title="Two pipelines meet here" detail={operators.length > 1 ? 'two companies' : 'one company'}>
      <p>
        {a.name} and {b.name} cross, so one event here can reach both.
      </p>
      <ul className="tw-readings is-plain tw-events">
        <li>
          <span>Digging</span>
          <small>
            {operators.length > 1
              ? `${operators.join(' and ')} each have to agree, and both pipes have to be located.`
              : 'Both pipes have to be located.'}
          </small>
        </li>
        <li>
          <span>A break</span>
          <small>The other line is checked, and may be shut in too, as the line beside the Shelley break was.</small>
        </li>
        <li>
          <span>Washout or slide</span>
          <small>The upper pipe is bared first. The lower one can lose the ground between them.</small>
        </li>
      </ul>
      {near.length > 0 ? (
        <ul className="tw-list">
          {near.slice(0, 3).map(({ item, distance }) => (
            <li key={item.condition.id}>
              <button type="button" onClick={() => go({ condition: item.condition.id })}>
                <Dot level={item.level} />
                <span>
                  <b>{item.condition.name}</b>
                  <small>
                    {distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(1)} km`} away
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="tw-muted">No open condition is within 2 km of it.</p>
      )}
      {over && under ? (
        <>
          <div className="tw-crossovers">
            <Crossover top={over.name} bottom={under.name} cover={[found.cover[over.id], found.cover[under.id]]} />
          </div>
          <p className="tw-legend">
            Entered here by {found.who}, {wallDate(found.at)} {wallTime(found.at)}. It is kept in this tab only, and the
            map now draws it this way.
          </p>
        </>
      ) : (
        <>
          <div className="tw-crossovers">
            <Crossover top={a.name} bottom={b.name} />
            <Crossover top={b.name} bottom={a.name} />
          </div>
          <p className="tw-legend">
            It is one of these two. OpenStreetMap marks both pipes as underground at the same level, and no public
            record gives their depths. Only a locate or a test hole settles it.
          </p>
        </>
      )}
      {editing ? (
        <form
          className="tw-form tw-found"
          onSubmit={(event) => {
            event.preventDefault()
            const depths = Object.fromEntries(
              pair.filter(({ id }) => cover[id]).map(({ id }) => [id, Number(cover[id])]),
            )
            if (!top) return
            const name = pair.find((item) => item.id === top)!.name
            checkCrossing(
              site.id,
              crossing.id,
              { top, cover: depths },
              `Crossing of ${place}: ${name} is on top${pair
                .filter(({ id }) => depths[id] !== undefined)
                .map((item) => `, ${depths[item.id]} m of ground over ${item.name}`)
                .join('')}${sent ? `. Crew ${sent.id}` : ''}.`,
            )
            setEditing(false)
          }}
        >
          <label>
            On top
            <StyledSelect aria-label="Pipe on top" value={top} onValueChange={setTop}>
              <option value="" disabled>
                Choose what was found
              </option>
              {pair.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </StyledSelect>
          </label>
          {pair.map((item) => (
            <label key={item.id}>
              Ground over {item.name}, metres
              <input
                inputMode="decimal"
                placeholder="Leave empty if not measured"
                value={cover[item.id] ?? ''}
                onChange={(event) => setCover({ ...cover, [item.id]: event.target.value.replace(',', '.') })}
              />
            </label>
          ))}
          {(wrong || upside) && (
            <p className="tw-warn" role="alert">
              {wrong ? 'Depths are metres, from 0 to 30.' : 'The pipe on top has more ground over it than the other.'}
            </p>
          )}
          {!wrong && pair.some(({ id }) => Number(cover[id]) > 6) && (
            <p className="tw-warn">Over 6 m is unusually deep for a pipeline. Check the decimal point.</p>
          )}
          {sent && !missionOver(sent) && (
            <p className="tw-warn">{sent.id} is not back yet. Enter only what the crew has already told you.</p>
          )}
          <div className="tw-foot">
            <Button size="xs" type="submit" disabled={!top || wrong || !!upside}>
              Save what was found
            </Button>
            <Button size="xs" type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="tw-foot">
          {sent ? (
            <Button size="xs" variant="outline" onClick={() => go({ page: 'missions', mission: sent.id })}>
              Open {sent.id}
            </Button>
          ) : (
            <Button
              size="xs"
              variant={found ? 'outline' : 'default'}
              onClick={() =>
                setDialog({
                  kind: 'mission',
                  mission: 'crew',
                  place: {
                    name: place,
                    point: crossing.point,
                    pipe: crossing.line,
                    asset: a.asset?.id ?? '',
                    objective: `Locate both pipes at ${place}: which is on top, and how much ground is over each.`,
                  },
                })
              }
            >
              Send a crew to locate both
            </Button>
          )}
          <Button size="xs" variant="outline" onClick={() => setEditing(true)}>
            {found ? 'Change' : 'Enter what was found'}
          </Button>
          {found && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => checkCrossing(site.id, crossing.id, null, `Took back what was found at ${place}.`)}
            >
              Take back
            </Button>
          )}
        </div>
      )}
    </Section>
  )
}
