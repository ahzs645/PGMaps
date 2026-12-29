/**
 * A study's runs written up as one document-kit document: the settings, what the flows did, what the floods left and
 * what the holes say, with the limits first. Written as a web page, a Word file or a PDF by
 * `@/branding/kitDocumentFiles`. Free of DOM access and network: the caller draws each figure's fallback picture.
 */
import type { Block, Document, ImageData } from 'document-kit'
import { linePanel, panelsFigure } from '@/lib/analysisFigures'
import { b, heading, link, list, p, REPORT_THEME, t, table } from '@/lib/documentKit/blocks'
import type { StorageRequest, TransportRequest } from '@/lib/goldflow/runs.worker'
import { cappedShare } from '@/lib/goldflow/storage'
import type { Season, Study } from '@/lib/goldflow/study'
import { countsOverTime, summarize } from '@/lib/goldflow/transport'
import { inventory, zonesBetween } from '@/lib/goldflow/zones'
import { digits, flowText, percent, REST_LOOK, sizeText, STATE_LOOK, STAYED } from './look'
import { edgesOf, firstDay, repeatsOf, spellsOf, STARTS, type StorageSettings, type ZoneSettings } from './settings'
import { GOLDFLOW_COMMIT, GOLDFLOW_URL } from './studyFiles'
import type { Done } from './useRun'

export interface ReportInput {
  study: Study
  scenario: number
  transport: Done<TransportRequest>
  storage: { done: Done<StorageRequest>; settings: StorageSettings; season: Season; zones: ZoneSettings } | null
  /** Of the water, °C, for the flows, and for the days unless each has its own. */
  temperature: number
}

/** What no reader should miss, on the page as in the report. */
const LIMITS = [
  'The grains are let go by the model. Nobody has measured how much gold is in this creek, so nothing here is a grade, a resource or a place to dig.',
  'The rules for how gold moves come from published laboratory work on sand and gravel. None has been checked against tracer grains in this creek.',
  'Reaches are treated as one even channel. Bends, boulders and pools, where gold often settles, are not in it.',
]

export const limitsOf = ({ id }: Study): string[] =>
  id === 'terrain'
    ? [
        ...LIMITS,
        'The creek was drawn on this page by following bare ground downhill. Nobody has checked its route, width or roughness.',
      ]
    : LIMITS

export const CREDITS: Record<Study['id'], readonly { text: string; url?: string }[]> = {
  example: [{ text: 'The creek, holes, survey and flows are made up.' }],
  own: [{ text: 'The study’s files were opened by the reader.' }],
  terrain: [
    { text: 'The creek was drawn on this page from terrain. Any other files were opened by the reader.' },
    {
      text: 'Where Wingdam’s terrain was used: LidarBC, Province of British Columbia, with daily flows at 08KE004, Water Survey of Canada, read through goldflow',
      url: GOLDFLOW_URL,
    },
  ],
  wingdam: [
    {
      text: 'Reaches, 2D water, stone sizes and tables: goldflow’s Wingdam study, read from GitHub',
      url: GOLDFLOW_URL,
    },
    { text: 'Terrain, streams, mapped rock and assessment reports: Province of British Columbia' },
    {
      text: 'Water temperatures at LIG001, Lightning Creek at Swift River FSR: Province of British Columbia',
      url: 'https://bcmoe-prod.aquaticinformatics.net/Data/Location/Summary/Location/LIG001/Interval/Latest',
    },
    { text: 'Daily flows at 08KE004: Water Survey of Canada, Environment and Climate Change Canada' },
    {
      text: 'Stream samples of 2021: Van Breugel and Kocsis, assessment report 40787',
      url: 'https://apps.nrs.gov.bc.ca/pub/aris/Detail/40787',
    },
    {
      text: 'Fisheries card of 1995: Imhof and Sutherland, EcoCat 7460',
      url: 'https://a100.gov.bc.ca/pub/acat/public/viewReport.do?reportId=7460',
    },
    {
      text: 'Flow readings of 16 June 1987: B. Godin, Environment Canada, 1988',
      url: 'https://publications.gc.ca/site/eng/9.889815/publication.html',
    },
  ],
}

export function flowFigure({ study, transport, scenario }: ReportInput) {
  const run = transport.result[scenario]
  const counts = countsOverTime(run)
  return panelsFigure(
    'What the grains are doing',
    'Minutes',
    [
      linePanel(
        `${study.scenarios[scenario].label}, ${flowText(run.discharge)}`,
        '% of grains',
        STATE_LOOK.map(({ label, color }, state) => ({
          label,
          color,
          points: counts[state].map((count, frame) => ({
            x: run.times[frame] / 60,
            y: (count / run.size.length) * 100,
          })),
        })).filter(({ points }) => points.some(({ y }) => y > 0)),
      ),
    ],
    { source: study.name },
  )
}

/** The first and last day of the comparison, counted from 0. */
export function spanOf({ request, result }: Done<StorageRequest>, zones: ZoneSettings): [first: number, last: number] {
  return [firstDay(zones, request.options.releaseDays, result.days), result.days - 1]
}

export function storageFigure(study: Study, done: Done<StorageRequest>, zones: ZoneSettings) {
  const [first] = spanOf(done, zones)
  const { rests, stayed } = inventory(done.result, first)
  const points = (values: readonly (number | null)[]) => values.map((y, day) => ({ x: day + 1, y }))
  return panelsFigure(
    'Flow, and grains at rest',
    'Day',
    [
      linePanel('Flow', 'm³/s', [
        {
          label: 'Daily flow',
          color: '#2563eb',
          points: points(done.request.options.days.map(({ discharge }) => discharge)),
        },
      ]),
      linePanel('Grains', 'grains', [
        { ...REST_LOOK[2], points: points(rests[2]) },
        { ...REST_LOOK[3], points: points(rests[3]) },
        { label: `Not moved since day ${first + 1}`, color: STAYED, points: points(stayed) },
      ]),
    ],
    { source: study.name },
  )
}

export interface Drawn {
  svg: string
  png: Uint8Array
  width: number
  height: number
}
const figure = ({ svg, png, width, height }: Drawn, caption: string): Block => ({
  type: 'figure',
  image: { bytes: png, format: 'png', width, height, svg } satisfies ImageData,
  alt: caption,
  fit: { width: 468, height: 300 },
  caption: { text: caption },
})

function flowBlocks({ study, transport, temperature }: ReportInput, drawn: Drawn): Block[] {
  const { release, options, roughness } = transport.request
  return [
    heading(2, 'Steady flows'),
    p(
      `${digits(release.count)} grains of ${release.sizes.map(sizeText).join(', ')} and ${digits(release.kind.density)} kg/m³, let go over ${digits(release.window)} seconds at the top of the creek and followed for ${digits(options.duration / 60)} minutes, in water of ${digits(temperature, 1)} °C. Roughness is ${digits(roughness, 2)} times the study’s own; the random seed is ${options.seed}.`,
    ),
    table(
      ['Flow', 'Never moved', 'Moved, then rested', 'Still moving', 'Gone', 'Mean travel'],
      transport.result.map((run, index) => {
        const row = summarize(run)
        return [
          `${flowText(run.discharge)}, ${study.scenarios[index].label}`,
          percent(row.neverMoved),
          percent(row.restedAfterTravel),
          percent(row.moving),
          percent(row.exited),
          `${digits(row.meanTravel)} m`,
        ]
      }),
      [30, 14, 16, 14, 12, 14],
    ),
    figure(drawn, 'Share of the grains doing each thing through the run.'),
  ]
}

function storageBlocks({ study, storage, temperature }: ReportInput, drawn: Drawn): Block[] {
  if (!storage) return []
  const { done, settings, season, zones: counting } = storage
  const { options } = done.request
  const { network, bed, days } = options
  const [first, last] = spanOf(done, counting)
  const { stayed } = inventory(done.result, first)
  const found = zonesBetween(done.result, edgesOf(network.length, counting), first, last)
  const zones = found
    .map((zone, index) => ({ ...zone, index }))
    .sort((a, b) => b.stayed - a.stayed)
    .slice(0, 5)
  const [group, left] = [stayed[first] ?? 0, stayed[last] ?? 0]
  const water = study.waters.find(({ id }) => id === settings.water)?.label ?? 'worked out reach by reach'
  const { slots } = bed
  const warmth =
    settings.daily && study.temperatures
      ? `each day’s own temperature (${study.temperatures.label})`
      : `${digits(temperature, 1)} °C all through`
  const repeats = repeatsOf(season, settings)
  const filled = days.filter((day) => day.filled).length
  const start =
    settings.start === 'stretch'
      ? `${digits(Math.min(settings.startFrom, settings.startTo))} to ${digits(Math.max(settings.startFrom, settings.startTo))} m down the creek`
      : STARTS.find(({ id }) => id === settings.start)!.label.toLowerCase()
  const spells = spellsOf(season, settings, days, stayed, first)
  return [
    heading(2, 'Floods and storage'),
    p(
      `${season.label}, run ${repeats === 1 ? 'once' : `${repeats} times over`}: ${days.length} days. Water: ${water}${filled ? ` (${digits(filled)} days filled in from the flows it has)` : ''}. The water is taken at ${warmth}. Grains start from: ${start}. Stones: ${study.stones.find(({ id }) => id === settings.stone)?.label ?? ''}. ${digits(bed.open * 100)}% of the gaps between stones are open, ${bed.layers === 1 ? 'one layer' : `${bed.layers} layers`} deep.${slots ? ` The rock is taken to have ${digits(slots.aperture * 1000, 1)} mm cracks over ${digits(slots.open * 100)}% of the bed, which nobody has measured.` : ''}`,
    ),
    p([
      b(`${digits(left)} of ${digits(group)} grains`),
      t(
        ` at rest at the end of day ${first + 1} had not moved by day ${last + 1}${group ? ` (${percent(left / group)})` : ''}. The stirring formula was at its limit on ${percent(cappedShare(network, days, bed))} of reaches and days.`,
      ),
    ]),
    figure(drawn, 'Daily flow, and the grains at rest at the end of each day.'),
    ...(spells.length > 1
      ? [
          table(
            ['Days', 'Highest flow', 'Not moved by its end', 'Share'],
            spells.map(({ label, peak, left: still }) => [
              label,
              flowText(peak),
              still === null ? '–' : digits(still),
              still === null || !group ? '–' : percent(still / group),
            ]),
            [40, 20, 24, 16],
          ),
        ]
      : []),
    table(
      ['Zone', 'Along the creek', `At rest, day ${first + 1}`, `Never moved, day ${last + 1}`],
      zones.map((zone) => [
        String(zone.index + 1),
        `${digits(zone.from)} to ${digits(zone.to)} m`,
        digits(zone.group),
        digits(zone.stayed),
      ]),
      [12, 36, 26, 26],
    ),
    p(
      `The five zones with the most left, of ${found.length}. Run the repeats under Sensitivity before reading much into their order.`,
      {
        style: 'small',
      },
    ),
  ]
}

function evidenceBlocks({ evidence }: Study): Block[] {
  if (!evidence.length) return []
  return [
    heading(2, 'Seen at the creek'),
    table(
      ['What', 'Date', 'Recorded', 'Place'],
      evidence.map(({ title, date, rows, place, source }) => [
        `${title} (${source})`,
        date || 'Not given',
        rows.map(([label, value]) => `${label}: ${value}`).join('; '),
        place,
      ]),
      [26, 14, 38, 22],
    ),
    p('None of these tells how much gold is in the creek.', { style: 'small' }),
  ]
}

function holeBlocks({ holes }: Study): Block[] {
  if (!holes.length) return []
  return [
    heading(2, 'Drillholes'),
    table(
      ['Hole', 'Length', 'Rock at', 'Report'],
      holes.map(({ site, rock, level }) => [
        site.name,
        site.length === null ? 'Not given' : `${digits(site.length, 1)} m`,
        level ? 'Drilled from a tunnel' : rock === null ? 'Not given' : `${digits(rock, 1)} m`,
        site.report || '–',
      ]),
      [30, 20, 30, 20],
    ),
  ]
}

export function goldflowReport(
  input: ReportInput & { made: string },
  figures: { flow: Drawn; storage: Drawn | null },
): Document {
  const { study, made } = input
  return {
    metadata: { title: `${study.name}: where gold would settle` },
    theme: REPORT_THEME,
    sections: [
      {
        body: [
          heading(1, study.name),
          p(`Where modelled gold grains would settle · prepared ${made}`, { style: 'note' }),
          heading(2, 'Before using this'),
          list(limitsOf(study)),
          ...flowBlocks(input, figures.flow),
          ...(figures.storage ? storageBlocks(input, figures.storage) : []),
          ...evidenceBlocks(study),
          ...holeBlocks(study),
          heading(2, 'Sources and method'),
          list([
            [
              t('The method follows the documents of '),
              link('goldflow', GOLDFLOW_URL),
              t(` (version ${GOLDFLOW_COMMIT.slice(0, 7)}), written again for PGMaps; none of its code is used.`),
            ],
            ...CREDITS[study.id].map(({ text, url }) => (url ? [link(text, url)] : [t(text)])),
          ]),
        ],
      },
    ],
  }
}

/** Tables to take away. Each is a list of rows with its headings first. */
export function flowRows({ study, transport }: Pick<ReportInput, 'study' | 'transport'>): (string | number)[][] {
  return [
    ['flow_m3_s', 'name', 'never_moved', 'moved_then_rested', 'still_moving', 'gone', 'not_let_go', 'mean_travel_m'],
    ...transport.result.map((run, index) => {
      const row = summarize(run)
      return [
        run.discharge,
        study.scenarios[index].label,
        ...[row.neverMoved, row.restedAfterTravel, row.moving, row.exited, row.unreleased].map((share) =>
          Number(share.toFixed(5)),
        ),
        Number(row.meanTravel.toFixed(2)),
      ]
    }),
  ]
}
export function zoneRows(done: Done<StorageRequest>, counting: ZoneSettings): (string | number)[][] {
  const [first, last] = spanOf(done, counting)
  return [
    [
      'zone',
      'from_m',
      'to_m',
      `at_rest_day_${first + 1}`,
      `never_moved_day_${last + 1}`,
      'moved_and_back',
      'left',
      'arrived',
    ],
    ...zonesBetween(done.result, edgesOf(done.request.options.network.length, counting), first, last).map(
      (zone, index) => [
        index + 1,
        Number(zone.from.toFixed(2)),
        Number(zone.to.toFixed(2)),
        zone.group,
        zone.stayed,
        zone.reworked,
        zone.departed,
        zone.arrived,
      ],
    ),
  ]
}
