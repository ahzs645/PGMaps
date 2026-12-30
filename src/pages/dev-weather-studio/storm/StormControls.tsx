import { useMemo } from 'react'
import { Cloud, CloudRain, Grid2X2, Map, MapPin, Route, Wind, Zap } from 'lucide-react'
import { InfoTip } from '@/components/ui/info-tip'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ExternalLink } from '@/components/ui/text-button'
import { GFS_SOURCE } from '../forecast/types'
import { RAIN_MIN, LIGHTNING_MIN } from './effects'
import { hasRelief } from './ground'
import { humidityStats, modelName } from './humidity'
import { domainKm } from './projection'
import { sectionCaption } from './section'
import { SectionPlot } from './SectionPlot'
import type { StormProps, StormSettings } from './types'
import { displaySettings, isEstimated, stormWind, summarize, verticalScale, windHeightKm } from './volume'
import { windTime } from './wind'

export function StormControls({ settings: rawSettings, volume, onChange }: StormProps) {
  const settings = useMemo(() => displaySettings(volume, rawSettings), [volume, rawSettings])
  const update = (change: Partial<StormSettings>) => onChange({ ...rawSettings, ...change })
  const stats = useMemo(() => (volume ? summarize(volume) : null), [volume])
  const rh = useMemo(
    () => (volume?.atmosphere ? humidityStats(volume, settings.humidityThreshold) : null),
    [volume, settings.humidityThreshold],
  )
  if (!volume || !stats) return null
  const estimated = isEstimated(volume)
  const satellite = volume.satellite
  const wind = stormWind(volume)
  const upper = volume.upperWind
  const companion = volume.companion
  const source = upper ?? (settings.wind ? wind : null)
  const windUrl = source?.sourceUrl.startsWith('https://noaa-gfs-bdp-pds.s3.amazonaws.com/')
    ? GFS_SOURCE
    : source?.sourceUrl
  const offset = source ? Math.round((source.time - Date.parse(volume.time)) / 60000) : 0
  const [east, north] = domainKm(volume, 1)
  const scale = verticalScale(volume, settings.exaggeration)
  return (
    <div className="space-y-4 text-xs">
      {!satellite && !rh && (
        <div className="space-y-2">
          <StatGroup
            columns={3}
            size="sm"
            items={[
              { label: estimated ? 'Est. peak' : 'Peak', value: stats.maximum == null ? '—' : stats.maximum + ' dBZ' },
              {
                label: '18 dBZ top',
                value: stats.echoTopKm == null ? '—' : stats.echoTopKm.toFixed(volume.sourceLevelsKm ? 2 : 1) + ' km',
              },
              {
                label: estimated ? 'Approx. km' : 'Extent (km)',
                value: Math.round(east) + '×' + Math.round(north),
                valueClassName: east > 990 ? 'text-xs' : undefined,
              },
            ]}
          />
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {volume.sourceLevelsKm
              ? `${new Set(volume.sourceLevelsKm).size} radar levels above sea level. The display repeats the nearest level. Terrain and gaps in coverage can hide echoes.`
              : estimated
                ? `Estimated from the mean precipitation rate over the model’s ${volume.estimate.frame.accumulationHours} h step using the Marshall–Palmer rain relation. The threshold filters precipitation echoes only.`
                : 'Heights above the radar antenna. Beam gaps and the upper grid limit can hide higher echoes.'}
          </p>
          {estimated && volume.estimate.missingRates > 0 && (
            <p className="text-[11px] leading-relaxed text-amber-400">
              {volume.estimate.missingRates === volume.width * volume.height
                ? 'No precipitation rates for this step. Only the cloud cover can be shown.'
                : `Missing rates in ${volume.estimate.missingRates} of ${volume.width * volume.height} cells. These cells have no echo estimate.`}
            </p>
          )}
        </div>
      )}
      {rh && volume.atmosphere ? (
        <>
          <div className="space-y-2">
            <StatGroup
              columns={3}
              size="sm"
              items={[
                { label: 'Peak RH', value: rh.maximum == null ? '—' : rh.maximum + '%' },
                {
                  label: '≥ ' + settings.humidityThreshold + '% RH',
                  value: rh.fraction == null ? '—' : (100 * rh.fraction).toFixed(1) + '%',
                },
                { label: 'Levels', value: String(volume.atmosphere.levels.length) },
              ]}
            />
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Relative humidity between {volume.atmosphere.levels[0].level} and{' '}
              {volume.atmosphere.levels[volume.atmosphere.levels.length - 1].level} hPa, sampled every 200 m. The
              percentage meeting the threshold counts valid cells only. High humidity alone does not establish cloud
              cover.
            </p>
          </div>
          <SegmentedControl
            label="Humidity appearance"
            variant="solid"
            value={settings.humidityStyle}
            options={[
              { value: 'humidity', label: 'RH colours' },
              { value: 'white', label: 'White volume' },
            ]}
            onChange={(humidityStyle) => update({ humidityStyle })}
          />
          <NumericRangeField
            label="Minimum humidity"
            min={0}
            max={100}
            step={1}
            unit="%"
            value={settings.humidityThreshold}
            onChange={(humidityThreshold) => update({ humidityThreshold })}
          />
        </>
      ) : satellite ? (
        <>
          <div className="space-y-2">
            <StatGroup
              columns={3}
              size="sm"
              items={[
                { label: 'Highest top', value: stats.tops ? stats.tops.maximum.toFixed(1) + ' km' : '—' },
                { label: 'Lowest top', value: stats.tops ? stats.tops.minimum.toFixed(1) + ' km' : '—' },
                {
                  label: 'Valid pixels',
                  value: (((stats.tops?.count ?? 0) * 100) / (volume.width * volume.height)).toFixed(0) + '%',
                },
              ]}
            />
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {satellite.startTime.slice(11, 16)}–{satellite.endTime.slice(11, 16)} UTC · {volume.width}×{volume.height}{' '}
              grid · km above sea level
            </p>
          </div>
          <SegmentedControl
            label="Cloud-top appearance"
            variant="solid"
            value={settings.satelliteStyle}
            options={[
              { value: 'height', label: 'Height' },
              { value: 'white', label: 'White clouds' },
            ]}
            onChange={(satelliteStyle) => update({ satelliteStyle })}
          />
          <NumericRangeField
            label="Minimum top"
            min={0}
            max={20}
            step={0.25}
            unit="km"
            value={settings.minimumTopKm}
            onChange={(minimumTopKm) => update({ minimumTopKm })}
          />
        </>
      ) : (
        <>
          <SegmentedControl
            label="Storm appearance"
            variant="solid"
            value={settings.style}
            options={[
              { value: 'reflectivity', label: 'Reflectivity' },
              { value: 'cloud', label: 'Clouds' },
            ]}
            onChange={(style) => update(estimated ? { forecastStyle: style } : { style })}
          />
          <NumericRangeField
            label="Minimum echo"
            min={-10}
            max={70}
            step={1}
            unit="dBZ"
            value={settings.threshold}
            onChange={(threshold) => update(estimated ? { forecastThreshold: threshold } : { threshold })}
          />
        </>
      )}
      <NumericRangeField
        label="Vertical scale"
        min={1}
        max={6}
        step={0.25}
        display={scale + '×'}
        value={settings.exaggeration}
        onChange={(exaggeration) => update({ exaggeration })}
      />
      <NumericRangeField
        label={satellite ? 'Surface density' : 'Volume density'}
        min={10}
        max={220}
        step={1}
        display={settings.density + '%'}
        value={settings.density}
        onChange={(density) => update({ density })}
      />
      <div className="space-y-3 border-t border-border pt-3">
        <div className="flex items-center justify-between gap-1">
          <span className="font-semibold">Cross-section</span>
          <InfoTip label="How sections work">
            A vertical cut removes the near side. A level removes everything above it. The plot shows individual grid
            cells in {rh ? 'relative humidity' : satellite ? 'height' : 'reflectivity'} colours.{' '}
            {estimated &&
              settings.style === 'cloud' &&
              'Grey shows forecast clouds at illustrative heights. Colours show estimated echoes. '}
            {rh
              ? 'Select a cell to read humidity at its height and the highest level meeting the threshold in its column.'
              : satellite
                ? 'Select a location to read the retrieved top, even if the slice hides it.'
                : 'Column readings include levels hidden by the cut. The top is the highest sampled level at or above the selected dBZ threshold.'}
          </InfoTip>
        </div>
        <SegmentedControl
          label="Cross-section"
          value={settings.section}
          variant="solid"
          size="sm"
          options={[
            { value: 'none', label: 'Off' },
            { value: 'ew', label: 'W–E', title: 'West to east' },
            { value: 'ns', label: 'S–N', title: 'South to north' },
            { value: 'level', label: 'Level' },
          ]}
          onChange={(section) => update({ section })}
        />
        {settings.section !== 'none' && volume && (
          <>
            <NumericRangeField
              label={settings.section === 'level' ? 'Height' : settings.section === 'ns' ? 'Longitude' : 'Latitude'}
              min={0}
              max={100}
              step={0.25}
              display={sectionCaption(volume, settings)}
              value={settings.cut}
              onChange={(cut) => update({ cut })}
            />
            <SectionPlot
              key={[settings.section, volume.site, volume.width, volume.height, ...volume.bounds].join()}
              volume={volume}
              settings={settings}
            />
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
        <ToggleRow
          label="Grid"
          icon={Grid2X2}
          tone="cyan"
          active={settings.grid}
          onClick={() => update({ grid: !settings.grid })}
        />
        <ToggleRow
          label="Imagery"
          title="Load Esri World Imagery from ArcGIS"
          icon={Map}
          tone="cyan"
          active={settings.imagery}
          onClick={() => update({ imagery: !settings.imagery })}
        />
        <ToggleRow
          label="Places"
          icon={MapPin}
          tone="cyan"
          active={settings.places}
          onClick={() => update({ places: !settings.places })}
        />
        {(estimated || wind || volume.surfaceFlow === null) && (
          <ToggleRow
            label="Wind"
            title={
              upper || estimated
                ? 'Show wind arrows and streaks. Flight readings stay available separately.'
                : undefined
            }
            icon={Wind}
            tone="cyan"
            active={settings.wind}
            disabled={!wind}
            description={!wind ? 'Unavailable' : undefined}
            onClick={() => update({ wind: !settings.wind })}
          />
        )}
        {!estimated && !satellite && !rh && (
          <ToggleRow
            label="Cores"
            icon={Route}
            tone="cyan"
            active={settings.cores}
            onClick={() => update({ cores: !settings.cores })}
          />
        )}
        {companion && (
          <ToggleRow
            label="GOES tops"
            title={'Show ' + companion.site + ' cloud tops within the radar height range'}
            icon={Cloud}
            tone="cyan"
            active={settings.cloudTops}
            onClick={() => update({ cloudTops: !settings.cloudTops })}
          />
        )}
      </div>
      {companion && settings.cloudTops && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          <ExternalLink href={companion.sourceUrl}>{companion.site} · NetCDF</ExternalLink>{' '}
          {companion.startTime.slice(0, 16).replace('T', ' ')}–
          {companion.startTime.slice(0, 10) === companion.endTime.slice(0, 10)
            ? companion.endTime.slice(11, 16)
            : companion.endTime.slice(0, 16).replace('T', ' ')}{' '}
          UTC. Cloud tops are above sea level. The {volume.site} antenna is {volume.antennaMetres} m above sea level. No
          parallax correction.
        </p>
      )}
      {settings.imagery && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Check the{' '}
          <ExternalLink href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9">
            Esri World Imagery terms
          </ExternalLink>{' '}
          before sharing images or video.
        </p>
      )}
      {source && (
        <div className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
          <p>
            {windUrl ? <ExternalLink href={windUrl}>{source.provider}</ExternalLink> : source.provider}
            {' · '}Valid {windTime(source.time)}
            {offset !== 0 && ` (${Math.abs(offset)} min ${offset < 0 ? 'before' : 'after'} scan)`}
            {source.issuedAt != null && <span className="block">Issued {windTime(source.issuedAt)}</span>}
          </p>
          {upper && (
            <p>
              Flight estimates wind at camera height using {modelName(upper.provider)} geopotential heights. The hPa
              values identify the pressure levels used for interpolation.{' '}
              {satellite && 'GOES supplies the cloud top separately.'}
            </p>
          )}
          {settings.wind && wind && (
            <p>
              {rh
                ? '10 m wind follows model terrain. '
                : wind.level === 'surface' && (volume.terrain || hasRelief(volume))
                  ? '10 m wind follows local terrain where available. '
                  : wind.level === 'surface'
                    ? `${wind.provider === 'NOAA RTMA' ? 'Analysed' : 'Forecast'} wind at 10 m above ground, fixed to the base of the scene. `
                    : `Model wind at ${wind.level} hPa, about ${windHeightKm(wind.level).toFixed(1)} km in a standard atmosphere. `}
              Arrows show {wind.gust ? 'speed / gust where available' : 'speed'} in km/h. Streaks follow the wind at
              accelerated speed.
            </p>
          )}
        </div>
      )}
      {upper === null && (
        <p className="text-[11px] leading-relaxed text-amber-400">
          The wind profile for flight is unavailable. {satellite && 'GOES cloud tops remain available.'}
        </p>
      )}
      {estimated && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {volume.estimate.flightWinds.length
            ? 'Flight shows model wind at the nearest pressure level using International Standard Atmosphere (ISA) heights. Actual heights can differ by hundreds of metres. Arrows stay at the selected level.'
            : 'No upper-air winds are available for flight in this forecast.'}
        </p>
      )}
      {!estimated && !satellite && !rh && settings.cores && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {volume?.cores?.some((c) => c.peak >= settings.threshold)
            ? 'Gold markers show centres of strong echo regions. Trails connect earlier scans. Their labels show each region’s peak dBZ.'
            : 'No qualifying cores in this scan.'}
        </p>
      )}
      {!satellite && !rh && (
        <div className="space-y-2">
          <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            Simulated effects
            <InfoTip label="About simulated effects">
              Rain streaks follow columns with strong echoes. Lightning is drawn near the strongest return. These
              effects are illustrative and do not indicate observed strikes or rainfall.
            </InfoTip>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <ToggleRow
              label="Rain"
              icon={CloudRain}
              tone="cyan"
              active={settings.rain}
              onClick={() => update({ rain: !settings.rain })}
            />
            <ToggleRow
              label="Lightning"
              icon={Zap}
              tone="cyan"
              active={settings.lightning}
              onClick={() => update({ lightning: !settings.lightning })}
            />
          </div>
          {(settings.lightning || settings.rain) && (
            <p className="text-[11px] text-muted-foreground">
              {settings.rain &&
                'Rain appears under echoes of at least ' + Math.max(RAIN_MIN, settings.threshold) + ' dBZ. '}
              {settings.lightning &&
                'Lightning appears near echoes of at least ' + Math.max(LIGHTNING_MIN, settings.threshold) + ' dBZ.'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
