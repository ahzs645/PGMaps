import { FOUND } from '../split/found'
import { NAZKO, type Cloud } from '../cloud'
import { num } from '../viewState'
import { isSquare } from '../usePlot'
import { isRevelstoke, LICENSE, REVELSTOKE, SOURCE, type SurveyId } from './related/surveys'

type Fact = { label: string; value: string }
interface Attribution {
  author: string
  orcid?: string
  record: string
  doi?: string
  licence?: { label: string; url: string }
  processingTerms?: string
  citation: string
}

export interface SurveyDetails {
  title: string
  identifier: string
  stage?: string
  scan: string
  date?: string
  dateNote?: string
  intro: string
  more: string
  sourceLabel: string
  sourceCount: number
  tileCount?: number
  source?: Attribution
  acquisition: Fact[]
  processing: string
  processingSteps: boolean
}

const ccBy = { label: 'CC BY 4.0', url: LICENSE }
const nazkoDoi = 'https://doi.org/10.5281/zenodo.16413742'
const processingTerms = 'https://3dtrees.earth/legal/terms'

function metricCredit(cloud: Cloud) {
  return cloud.tiles?.length ? ` 3Dtrees supplied structural metrics for ${num(cloud.tiles.length)} tiles.` : ''
}

/** Survey dates are date-only records. Browser time zones must never change them. */
function revelstoke(id: SurveyId, cloud: Cloud): SurveyDetails {
  const record = REVELSTOKE[id]
  const before = id === '3792'
  const file = before ? 'pre_norm_1.laz' : 'post_norm_1.laz'
  const time = before ? '16:05:17–16:50:12' : '16:51:42–17:36:17'
  const models = cloud.models.filter((m) => m.id === 'fm' || m.id === 'sat').map((m) => m.label)
  const predictions = models.length
    ? ` The 3Dtrees viewer adds predictions from ${models.join(' and ')}. Tree labels and species are experimental.`
    : ''
  return {
    title: 'Revelstoke Community Forest',
    identifier: 'Dataset ' + id,
    scan: 'UAV LiDAR',
    stage: record.stage,
    date: record.date,
    dateNote: before
      ? undefined
      : 'The point timestamps and 3Dtrees record give 10 May 2025. The DataCite collection date is 8 May 2025.',
    intro: `A drone surveyed this managed stand in British Columbia ${before ? 'before' : 'after'} commercial thinning. The scan covers about 0.624 ha.`,
    more: 'Both flights cover the same stand. Reported horizontal accuracy is better than 10 m. Alignment between flights remains unverified. The samples have different densities, so a change in point count alone cannot confirm tree loss.',
    sourceLabel: 'Full survey',
    sourceCount: record.count,
    tileCount: cloud.tiles?.length,
    source: {
      author: 'Liam Irwin',
      orcid: 'https://orcid.org/0000-0001-8582-6490',
      record: record.url,
      doi: SOURCE,
      licence: ccBy,
      processingTerms: models.length || cloud.tiles?.length ? processingTerms : undefined,
      citation: `Irwin, L. (2025). UAV Laser Scanning - Managed Forest - Pre and Post Commercial Thinning [Data set]. Zenodo. ${SOURCE}. CC BY 4.0 (${LICENSE}). ${record.stage} acquisition, ${record.date} (${file}). 3Dtrees record ${record.url}.${models.length ? ' PGMaps displays a reduced sample with 3Dtrees predictions.' : ''}${metricCredit(cloud)}`,
    },
    acquisition: [
      { label: 'Location', value: 'British Columbia, Canada' },
      { label: 'Flight (UTC)', value: time },
      { label: 'Aircraft', value: 'DJI Matrice 300 RTK' },
      { label: 'Sensor', value: 'DJI Zenmuse L2' },
      { label: 'Footprint', value: 'Approx. 79 × 79 m' },
      { label: 'Source file', value: file },
      { label: 'Format', value: 'LAS 1.2 · LAZ' },
    ],
    processing:
      'PGMaps loads the coarsest level with local XY and 8-bit RGB. The publisher normalized Z to the ground. Heights include small negative values and cannot be used as absolute elevations.' +
      predictions,
    processingSteps: true,
  }
}

function verticalReference(local: Cloud['local']) {
  if (!local) return 'See the source file for the vertical reference.'
  if (local.normalized) return 'You identified Z as normalized height above ground in metres.'
  const scope = local.potree ? (local.potreeDepth ? ' in the loaded octree levels' : ' in the octree root') : ''
  return `The lowest non-withheld elevation${scope} is ${num(local.originZ, 4)} m. Display heights are relative to this level and include ground slope.`
}

export function surveyDetails(cloud: Cloud): SurveyDetails {
  if (!cloud.local && isRevelstoke(cloud.id)) return revelstoke(cloud.id, cloud)
  if (!cloud.local && cloud.id === NAZKO) {
    const tile = cloud.detailTile
    return {
      title: 'Nazko forest',
      identifier: 'Dataset 3794',
      scan: 'UAV LiDAR',
      stage: tile ? 'Tile ' + tile : undefined,
      date: '5 Oct 2024',
      intro: 'A beetle-disturbed forest near Nazko, British Columbia. The drone survey covers a 100 × 100 m plot.',
      more:
        (tile
          ? 'This detail sample retains four resolution levels in one 20 × 20 m tile.'
          : 'The overview retains two resolution levels across the plot.') +
        ' Sampling favours spatial coverage and changes apparent density.',
      sourceLabel: 'Full survey',
      sourceCount: cloud.sourceCount,
      tileCount: cloud.tiles?.length,
      source: {
        author: 'Liam A.K. Irwin',
        record: 'https://3dtrees.earth/datasets/3794',
        doi: nazkoDoi,
        licence: ccBy,
        processingTerms,
        citation: `Irwin, L. A. K. Nazko beetle-disturbed natural forest, 5 October 2024 [UAV LiDAR data]. Zenodo. ${nazkoDoi}. CC BY 4.0 (${LICENSE}). PGMaps displays a reduced sample with predictions from 3Dtrees dataset 3794.${metricCredit(cloud)}`,
      },
      acquisition: [
        { label: 'Location', value: 'British Columbia, Canada' },
        { label: 'Footprint', value: '1 ha · 100 × 100 m' },
        ...(tile ? [{ label: 'Detail tile', value: tile + ' · 20 × 20 m' }] : []),
        { label: 'Accuracy', value: 'Under 10 m horizontal' },
      ],
      processing:
        'The source heights are ground-normalized. The display sample uses 8-bit RGB. 3Dtrees supplies the predicted attributes. Species IDs remain experimental.',
      processingSteps: true,
    }
  }
  const local = cloud.local
  const potree = local?.potree
  if (local || cloud.id === 'local') {
    const subset = local && cloud.sourceCount - local.withheld > cloud.ids.length
    const sampling = potree
      ? local.potreeDepth
        ? 'This view uses complete octree levels 0–' + local.potreeDepth + '.'
        : 'This view uses the root level of the octree.'
      : 'PGMaps uses a repeatable sample of eligible points.'
    return {
      title: cloud.label,
      identifier: 'Local file',
      scan: potree ? 'Potree 2' : 'LAS / LAZ',
      intro: 'PGMaps reads local data on your device. Point data and file names stay in this session.',
      more: verticalReference(local),
      sourceLabel: potree ? 'Full octree' : 'Source file',
      sourceCount: cloud.sourceCount,
      acquisition: local
        ? [
            potree
              ? { label: 'Format', value: 'Potree 2 octree' }
              : { label: 'Point format', value: String(local.format) },
            {
              label: potree ? (local.potreeDepth ? 'Withheld in loaded levels' : 'Withheld in root') : 'Withheld',
              value: num(local.withheld),
            },
            ...(local.potreeGroundId !== undefined
              ? [
                  {
                    label: 'Unassigned segments',
                    value: local.potreeGroundId === -1 ? 'Negative IDs only' : 'Zero and negative IDs',
                  },
                ]
              : []),
            ...(local.rgbBits ? [{ label: 'Source RGB', value: local.rgbBits + ' bit' }] : []),
            ...(local.rawScanAngle ? [{ label: 'Scan angle', value: 'Raw values · units unknown' }] : []),
          ]
        : [],
      processing: [
        local?.withheld ? 'Withheld returns are excluded.' : '',
        subset || potree ? sampling : '',
        local?.segments && cloud.models.some(({ id }) => id !== FOUND)
          ? 'Segment IDs come from fields of the file.'
          : 'The file has no tree IDs.',
        cloud.models.some(({ id }) => id === FOUND) ? 'The trees under “Found here” were split in this browser.' : '',
      ]
        .filter(Boolean)
        .join(' '),
      processingSteps: false,
    }
  }
  const core = coreDetails(cloud)
  if (!isSquare(cloud.id)) return core
  return {
    ...core,
    identifier: 'BC square ' + cloud.id,
    intro: 'A 50 × 50 m square of LiDAR BC tile 093G086, read from the point cloud PGMaps publishes of it.',
    more: 'The tile contains 84,608,005 returns. Counts here refer to this square. Returns keep their CGVD2013 elevation, and recorded intensity, class, scan angle, flight line and GPS time. The tile has no colour.',
    sourceLabel: 'This square',
    source: core.source && {
      ...core.source,
      citation: core.source.citation.replace('PGMaps inventory core', 'PGMaps square'),
    },
    acquisition: [
      { label: 'Location', value: 'British Columbia, Canada' },
      { label: 'Area', value: '0.25 ha · 50 × 50 m' },
      { label: 'Source tile', value: '093G086' },
      { label: 'Format', value: 'Entwine point tiles · LAZ' },
      { label: 'Vertical datum', value: 'CGVD2013' },
    ],
    processing:
      'Heights are above ground that this browser fits to the returns marked as ground. No tree model was run here. Trees under “Found here” are split in this browser from the returns alone.',
    processingSteps: false,
  }
}

function coreDetails(cloud: Cloud): SurveyDetails {
  return {
    title: 'Prince George',
    identifier: 'BC core ' + cloud.id,
    scan: 'Airborne LiDAR',
    date: '13 Jul 2024',
    intro: 'A 50 × 50 m inventory core from LiDAR BC tile 093G086. The core covers a quarter hectare.',
    more: 'The original tile contains 84,608,005 returns. Counts here refer to the selected core. Returns retain their source row, CGVD2013 elevation, and recorded intensity, class, scan angle, flight line and GPS time. The tile has no colour, and the models gave no confidence scores.',
    sourceLabel: 'Source core',
    sourceCount: cloud.sourceCount,
    source: {
      author: 'LiDAR BC',
      record: 'https://lidar.gov.bc.ca/',
      citation: `LiDAR BC. Prince George, tile 093G086, 13 July 2024. PGMaps inventory core ${cloud.id}, NAD83(CSRS) / UTM zone 10N, CGVD2013. https://lidar.gov.bc.ca/`,
    },
    acquisition: [
      { label: 'Location', value: 'British Columbia, Canada' },
      { label: 'Core area', value: '0.25 ha · 50 × 50 m' },
      { label: 'Source tile', value: '093G086' },
      { label: 'Format', value: 'LAS 1.4 · LAZ' },
      { label: 'Vertical datum', value: 'CGVD2013' },
    ],
    processing:
      'PGMaps calculated heights relative to local terrain. Each method assigns its own candidate labels. The same ID can refer to different trees across methods or cores.',
    processingSteps: true,
  }
}
