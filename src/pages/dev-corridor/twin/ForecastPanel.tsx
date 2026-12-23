import { useMemo, useState } from 'react'
import { ensembleBand, valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { StyledSelect } from '@/components/ui/styled-select'
import { cellWords, forecastWords, missWords } from './forecast'
import { clip, daySums } from './models'
import { clock, isDrill, type Station, type TwinCondition, type TwinSite, type Weather } from './model'
import { OutlookChart, Section, Sources } from './parts'
import { sources } from './sources'
import { useTwin } from './store'

/** One switch for the whole page: what was recorded after now is shown only to a reader who asks for it. */
export function HappenedSwitch({ label = 'What happened' }: { label?: string }) {
  const { happened, setHappened } = useTwin()
  return (
    <label title="Shows what was recorded after now. No outlook reads it, but the pace of the river bank was set on it">
      <input type="checkbox" checked={happened} onChange={() => setHappened(!happened)} />
      {label}
    </label>
  )
}

/** What followed, and how far off the weather forecast was, beside a condition whose outlook ran on it. */
export function ForecastMiss({ site, condition }: { site: TwinSite; condition: TwinCondition }) {
  const { happened } = useTwin()
  if (!happened || isDrill(condition) || !condition.members.length) return null
  return (
    <>
      {condition.happened && <p>{condition.happened}</p>}
      <p className="tw-legend">{missWords(site.stations[0])}</p>
    </>
  )
}

const readings = {
  rain: { name: 'Rain in 24 h', unit: 'mm', digits: 0, read: (of: Weather) => daySums(of.rain) },
  wind: { name: 'Wind', unit: 'km/h', digits: 0, read: (of: Weather) => of.wind },
  temp: { name: 'Air temperature', unit: '°C', digits: 0, read: (of: Weather) => of.temp },
  humidity: { name: 'Humidity', unit: '%', digits: 0, read: (of: Weather) => of.humidity },
}
type Reading = keyof typeof readings
const names = Object.keys(readings) as Reading[]
/** The members of a station whose ensemble was kept for its rain alone differ in nothing else. */
const varies = ({ forecast }: Station, reading: Reading) =>
  forecast.members.length > 0 &&
  (reading === 'rain' || forecast.members.some((member) => member[reading] !== forecast.members[0][reading])) &&
  forecast.members.some((member) => valueAt(member[reading], 24) !== valueAt(forecast.members[0][reading], 24))

/** A station's forecast against its record, which run it came from, and what the model cannot see there. */
export function ForecastSection({ station }: { station: Station }) {
  const { site, time, setTime, happened } = useTwin()
  const [reading, setReading] = useState<Reading>('rain')
  const { name, unit, digits, read } = readings[reading]
  const { series, band, recorded } = useMemo(() => {
    const end = Math.min(72, site.end)
    const series = clip(read(station), -24, end)
    const ahead = series.map(([at]) => at).filter((at) => at >= 0)
    const known = (samples: WatchSample[]) => samples.filter(([at]) => at >= 0 && at <= end)
    return {
      series,
      band: varies(station, reading) ? ensembleBand(station.forecast.members.map(read), ahead) : [],
      recorded: known(read(station.record)),
    }
  }, [station, reading, read, site.end])
  const gust = station.forecast.gust.filter(([at]) => at > 0 && at <= 48)
  const strongest = gust.length ? gust.reduce((a, b) => (b[1] > a[1] ? b : a)) : null
  return (
    <Section title="Forecast" detail={band.length ? `shaded: 8 in 10 of ${station.forecast.members.length} runs` : ''}>
      <StyledSelect aria-label="Reading" value={reading} onValueChange={(value) => setReading(value as Reading)}>
        {names.map((id) => (
          <option key={id} value={id}>
            {readings[id].name}
          </option>
        ))}
      </StyledSelect>
      <OutlookChart
        label={`${name} at ${station.name}`}
        seriesLabel="Forecast"
        series={series}
        band={band.length ? band : undefined}
        compare={happened && recorded.length > 1 ? { series: recorded, label: 'Recorded since' } : undefined}
        unit={unit}
        formatValue={(value) => value.toFixed(digits)}
        fromZero={reading !== 'temp'}
        time={time}
        now={0}
        formatTime={(at) => clock(site, at)}
        onTimeChange={setTime}
        height={112}
      />
      <p className="tw-legend">
        <HappenedSwitch label="What happened (dashed)" />
      </p>
      {happened && <p>{missWords(station)}</p>}
      <p className="tw-legend">
        {forecastWords(station, site.now)}
        {strongest &&
          ` The strongest gust forecast in the next 48 h is ${strongest[1].toFixed(0)} km/h, ${clock(site, strongest[0])}.`}
      </p>
      <p className="tw-legend">{cellWords(station)}</p>
      <Sources list={[sources.forecast, sources.ensemble]} />
    </Section>
  )
}
