import { FigureMenu } from '@/components/FigureMenu'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { formatReading, type TwinCondition, type TwinSite } from './model'
import { Dot, Section, Sources } from './parts'
import {
  isPast,
  recordOf,
  reportsAfter,
  spellDays,
  spellsAt,
  splitAt,
  stationDay,
  tally,
  tallyWords,
  whyNone,
  yearKind,
  type LimitRecord,
  type Match,
  type RecordData,
  type Spell,
} from './record'
import { RecordChart, recordFigure } from './RecordChart'
import { sources } from './sources'
import { useTwin } from './store'

const SHOWN = 6
const many = (count: number, one: string) => `${count.toLocaleString('en-CA')} ${one}${count === 1 ? '' : 's'}`

/** Beside a condition's limit, how often it was passed in the years on record. */
export function RecordSection({ condition, site }: { condition: TwinCondition; site: TwinSite }) {
  const { twin } = useTwin()
  const match = recordOf(twin.record.records, site, condition)
  if (match)
    return (
      <Record key={condition.id} condition={condition} site={site} match={match} incidents={twin.record.incidents} />
    )
  const why = whyNone(condition)
  return why ? (
    <Section title="How often this happened before">
      <p>
        <b>No record to compare.</b> {why}
      </p>
    </Section>
  ) : null
}

/** What the readings are, and which way they miss if they do not match the page's own. */
function How({ record, today }: { record: LimitRecord; today: string }) {
  const { metric, limits, moments } = record
  if (metric === 'flow') {
    const known = (moments ?? []).filter(([day]) => day < today)
    const top = known.reduce((a, b) => (b[1] > a[1] ? b : a))
    const same = spellsAt(record, 'medium')!.find((spell) => spell.peakDay === top[0])
    return (
      <p className="tw-legend">
        Columns are the average flow over a day. Blue dots are the highest moment of a year. Both limits come from those
        moments: {top[1]} m³/s was the highest, on {spellDays({ start: top[0], end: top[0] })}
        {same && `, when the whole day averaged ${same.peak}`}. A day's average is never above its highest moment, so
        this counts too few: {known.filter(([, value]) => value >= limits.medium).length} of the {known.length} yearly
        moments known before this replay got past {limits.medium}. A new spell starts after a week under the limit.
      </p>
    )
  }
  if (metric === 'rain_24h')
    return (
      <p className="tw-legend">
        This page counts rain in any 24 hours in a row. The long record has one total a day, which splits a storm that
        runs past the day's end, so it counts too few. Snow is counted as the water in it. Hope's airport has had four
        stations in turn, joined here.
      </p>
    )
  return (
    <p className="tw-legend">
      {metric === 'wind'
        ? 'Wind is read once an hour, as on the rest of this page. Gusts between readings are not in it.'
        : `Dryness is worked out from each hour's temperature and humidity, with the formula this page uses. A column hangs from the top, so a longer one is a drier year, and a limit is passed at ${limits.high}% or less.`}{' '}
      Days in a row past the limit count as one time.
    </p>
  )
}

function Row({
  spell,
  followed,
  after,
  record,
  condition,
}: {
  spell: Spell
  /** Undefined where nobody looked. */
  followed?: string
  after?: boolean
  record: LimitRecord
  condition: Pick<TwinCondition, 'digits' | 'unit'>
}) {
  return (
    <li data-after={after || undefined}>
      <div>
        <Dot level={isPast(record.limits, 'high', spell.peak) ? 'high' : 'medium'} />
        <b>{spellDays(spell)}</b>
        <span className="tw-right">{formatReading(condition, spell.peak)}</span>
      </div>
      {spell.past > 1 && <small>{many(spell.past, 'day')} past the limit</small>}
      {followed !== undefined && <p>{followed}</p>}
    </li>
  )
}

function Record({
  condition,
  site,
  match,
  incidents,
}: {
  condition: TwinCondition
  site: TwinSite
  match: Match
  incidents: RecordData['incidents']
}) {
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const { record, level, cause } = match
  const today = stationDay(site.now)
  const main = tally(record, level, today)
  // A reading just past a limit must not round back onto it.
  const shown = {
    digits: record.metric === 'wind' ? 0 : 1,
    unit: record.metric === 'flow' ? 'm³/s' : condition.unit,
  }
  const limit = (at: 'high' | 'medium') =>
    formatReading({ ...shown, digits: record.limits[at] % 1 ? 1 : 0 }, record.limits[at])
  const listed = spellsAt(record, record.listed)!
  const { before, after } = splitAt(listed, today)
  const latest = [...before].reverse()
  const water = record.metric === 'flow' || record.metric === 'rain_24h'
  const next = (spell: Spell) => {
    if (!water) return undefined
    const reports = reportsAfter(spell, listed, incidents)
    const note = record.followed?.[spell.start]
    const said = [
      note && `${note}.`,
      reports &&
        `${many(reports, 'pipeline incident')} with a natural cause reported between Hope and Merritt in the weeks after.`,
    ].filter(Boolean)
    return said.length ? said.join(' ') : 'What followed: not known.'
  }
  const extra = record.hourly && splitAt(spellsAt({ ...record, spells: record.hourly.spells }, 'high')!, today).before
  const missed = extra?.filter((item) => !before.some((spell) => spell.start <= item.end && spell.end >= item.start))
  const other = level === 'high' ? tally(record, 'medium', today) : null
  const chart = { record, today, unit: shown.unit, name: record.name }
  return (
    <Section
      title={cause ? 'How often the river ran this high' : 'How often this limit was passed'}
      detail={record.name}
    >
      <p>
        <b>{limit(level)}:</b> {tallyWords(main)}
        {!!missed?.length &&
          ` Hourly readings, kept since ${record.hourly!.from.slice(0, 4)}, add ${missed.length}, the last in ${spellDays(missed.at(-1)!).slice(-4)}.`}
        {other && main.passed === 0 && !main.times && (
          <>
            {' '}
            <b>{limit('medium')}:</b> {tallyWords(other)}
          </>
        )}
        {record.moments && ' This counts the average flow over a day.'}
      </p>
      {cause && (
        <p className="tw-legend">
          This is the flow at which the model starts to take the bank. Nobody has kept a record of the bank itself.
        </p>
      )}
      <button type="button" className="tw-next" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <b>Year by year</b>
          <small>
            {record.from.slice(0, 4)} to {record.to.slice(0, 4)}, with the gaps
          </small>
        </span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          {other && !(main.passed === 0 && !main.times) && (
            <p>
              <b>{limit('medium')}, the medium limit:</b> {tallyWords(other)}
            </p>
          )}
          <FigureMenu build={() => recordFigure(chart)}>
            <RecordChart {...chart} />
          </FigureMenu>
          <p className="tw-legend">
            Each column is a year's {record.limits.direction === 'above' ? 'highest' : 'lowest'} reading. The dashed
            lines are the high limit in red and the medium one in amber. Faded columns are from this replay's year on.
          </p>
          <How record={record} today={today} />
          <Gaps record={record} />
          <h4>Times past {limit(record.listed)} before this replay</h4>
          {latest.length ? (
            <ul className="tw-spells">
              {(all ? latest : latest.slice(0, SHOWN)).map((spell) => (
                <Row key={spell.start} {...{ spell, record }} condition={shown} followed={next(spell)} />
              ))}
            </ul>
          ) : (
            <p className="tw-legend">None in the days that were read.</p>
          )}
          {latest.length > SHOWN && (
            <button type="button" className="tw-link" onClick={() => setAll(!all)}>
              {all ? `Show the latest ${SHOWN}` : `Show all ${latest.length}`}
            </button>
          )}
          {after.length > 0 && (
            <>
              <h4>From this replay's day on, not counted above</h4>
              <ul className="tw-spells">
                {after.slice(0, all ? undefined : SHOWN).map((spell) => (
                  <Row key={spell.start} {...{ spell, record }} after condition={shown} followed={next(spell)} />
                ))}
              </ul>
              {!all && after.length > SHOWN && (
                <p className="tw-legend">
                  And {after.length - SHOWN} more, to {record.to.slice(0, 4)}.
                </p>
              )}
            </>
          )}
          {!water && <p className="tw-legend">What followed these is not known.</p>}
          <Sources
            list={
              record.metric === 'flow'
                ? [sources.gauge, sources.floods1980, sources.incidents]
                : record.metric === 'rain_24h'
                  ? [sources.climate, sources.weather, sources.floods1950, sources.floods1980, sources.incidents]
                  : [sources.weather]
            }
          />
        </>
      )}
    </Section>
  )
}

/** The years a quiet record says nothing about, by name. */
function Gaps({ record }: { record: LimitRecord }) {
  const missing = record.years.filter((year) => yearKind(year) === 'none').map(([year]) => year)
  const part = record.years.filter((year) => yearKind(year) === 'part')
  if (!missing.length && !part.length) return null
  return (
    <p className="tw-legend">
      {missing.length > 0 && `No readings in ${missing.join(', ')} (hatched). `}
      {part.length > 0 &&
        `Only some days in ${part.map(([year, read]) => `${year} (${read})`).join(', ')}, marked with dots. `}
      A year like that may look quieter than it was.
    </p>
  )
}
