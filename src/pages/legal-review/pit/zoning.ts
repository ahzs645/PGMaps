import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import { municipalities } from './ground'
import type { PitCheck, PitCheckContext } from './types'
import { alrCheck } from './zoningAlr'

const district = 'District of Wells'
const lga = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/r15001_14'
const crdZone = 'https://maps.cariboord.bc.ca/server/rest/services/Planning_Layers/FeatureServer/158'
const municipalSource = { label: 'BC municipal boundaries', url: municipalities.catalogue }
const districtFile = (number: number) => `https://www.wells.ca/download_file/view/${number}`
const bylaw = { label: 'Wells Zoning and Tree Protection Bylaw 26, Schedule A', url: districtFile(176) }
const maps = [
  { label: 'Lower Wells zoning map', url: districtFile(171) },
  { label: 'Upper Wells zoning map', url: districtFile(172) },
]

/** Query the regional district's zone fields for the actual cadastral PIDs, including boundary overlaps. */
function parcelZoneSources(read?: GroundRead): PitCheck['sources'] {
  const parcels = read?.context?.find((row) => row.layer === 'private')
  const pids = new Set<number>()
  if (parcels && parcels.status !== 'failed') {
    for (const row of [...parcels.features, ...(parcels.slivers ?? [])]) {
      const pid = /^PID (\d{3}-\d{3}-\d{3})$/.exec(row.id)?.[1]
      if (pid) pids.add(Number(pid.replace(/-/g, '')))
    }
  }
  const ids = [...pids].sort((a, b) => a - b)
  if (!ids.length) return [{ label: 'Cariboo Regional District zone layer', url: crdZone + '?f=pjson' }]
  const sources = []
  for (let index = 0; index < ids.length; index += 100) {
    const batch = ids.slice(index, index + 100)
    const query = new URLSearchParams({
      where: `PID IN (${batch.join(',')})`,
      outFields: 'PID,Zone_Code,Zone_Desc,Bylaw',
      returnGeometry: 'false',
      f: 'pjson',
    })
    const group = ids.length > batch.length ? ` (${index + 1}–${index + batch.length})` : ''
    sources.push({
      label: `Cariboo Regional District zone fields for mapped PIDs${group}`,
      url: `${crdZone}/query?${query}`,
    })
  }
  return sources
}

function localChecks({ part, date, answers, read }: PitCheckContext): PitCheck[] {
  const result = read?.context?.find((row) => row.layer === municipalities.id)
  const available = result && result.status !== 'failed' ? result : undefined
  const wells = available?.features.find((row) => row.name === district)
  const boundary = available?.slivers?.find((row) => row.name === district)
  const otherNames = [...new Set(available?.features.map((row) => row.name).filter((name) => name !== district))]
  const otherBoundaries = available?.slivers?.filter((row) => row.name !== district) ?? []
  const otherPlaces = [
    ...otherNames,
    ...otherBoundaries.map((row) => `${row.name} (${row.overlapM2} m² boundary overlap)`),
  ].join(', ')
  const use =
    part === 'pit' ? 'extraction, crushing, screening and stockpiling' : 'road construction, hauling and clearing'
  const incomplete = result?.status === 'truncated' ? ' The municipality lookup is partial.' : ''
  if (!wells && !boundary) {
    let detail = 'Read the provincial municipal boundaries for this footprint.'
    if (otherPlaces) detail = `The current boundary layer identifies ${otherPlaces}.${incomplete}`
    else if (available?.status === 'read')
      detail =
        'The current boundary layer shows no municipal overlap. Identify the regional district and any other planning authority.'
    else if (available?.status === 'truncated')
      detail = 'The partial municipal lookup leaves planning jurisdiction open.'
    return [
      {
        id: 'local-zoning',
        title: 'Local jurisdiction and zoning',
        status: 'unknown',
        detail: `${detail} Obtain the zoning map, permitted uses and development permit designations effective on ${date} for each part of the footprint.`,
        sources: [municipalSource, { label: 'Local Government Act, s. 479', url: lga + '#section479' }],
        record: {
          id: 'local-zoning',
          request: `Planning authority, parcel or corridor zoning and development permit map for ${use} on ${date}`,
        },
      },
    ]
  }

  const location = wells
    ? `The BC boundary layer maps ${Math.round(wells.overlapHa * 10_000).toLocaleString('en-CA')} m² in the District of Wells.`
    : `The BC boundary layer shows a small ${boundary!.overlapM2} m² overlap with the District of Wells. Verify the surveyed boundary.`
  const dated = read?.readOn !== date ? ` Confirm the municipal boundary on ${date}.` : ''
  const additional = otherPlaces ? ` Also obtain a zoning determination for the portions touching ${otherPlaces}.` : ''
  const uses =
    part === 'pit'
      ? 'The provisions for extraction and processing differ between the heavy industrial, rural and resource area zones in ss. 4.6, 4.13, 4.14 and 4.16.'
      : 'Where a zone follows a road allowance or another right of way, s. 2.2(b) uses its centre line.'
  const checkZone: PitCheck = {
    id: 'local-zoning',
    title: 'Wells zoning and permitted uses',
    status: wells && available?.status === 'read' ? 'review' : 'unknown',
    detail: `${location}${incomplete}${dated} The zone remains open. Match the survey to Schedule B under s. 2.2 and check ${use} on each portion under ss. 3.1 and 3.3. ${uses}${additional}`,
    sources: [
      municipalSource,
      bylaw,
      ...maps,
      ...parcelZoneSources(read),
      { label: 'Wells bylaw register and published amendments', url: 'https://www.wells.ca/district-wells/bylaws' },
      {
        label: 'Proposed bylaw revision list · 6, 26, 86, 123–125, 152, 158 and 168',
        url: districtFile(1126) + '#page=3',
      },
    ],
    record: {
      id: 'local-zoning',
      request: `District-certified zoning text, amendments and Schedule B in force on ${date}, with written zone and permitted-use confirmation for each surveyed part of the ${part === 'pit' ? 'pit' : 'road corridor'}`,
    },
  }
  const aggregateMap =
    part === 'pit'
      ? ' Section 473(1)(c) calls for the approximate location and area of sand and gravel deposits suitable for future extraction.'
      : ''
  const ocp: PitCheck = {
    id: 'wells-development-permit',
    title: 'Wells development permit area',
    status: 'unknown',
    detail: `Council rescinded the 2023 readings of Bylaw 194, brought forward Bylaw 197 in 2024, and recorded third and final reading and referral to Municipal Affairs. Confirm the operative map, designation and any exemption for this ground disturbance under Local Government Act ss. 488–489.${aggregateMap}`,
    sources: [
      { label: 'Council resolutions 24-126 and 24-127', url: districtFile(998) + '#page=10' },
      { label: 'Council resolution 24-152 · OCP reading and referral', url: districtFile(1008) + '#page=10' },
      { label: 'Local Government Act, ss. 488–489', url: lga + '#section488' },
      ...(part === 'pit'
        ? [{ label: 'Local Government Act, s. 473 · sand and gravel deposits', url: lga + '#section473' }]
        : []),
      { label: 'District of Wells permits', url: 'https://www.wells.ca/district-wells/permits' },
    ],
    record: {
      id: 'wells-development-permit',
      request: `Certified Official Community Plan and development permit area schedules in force on ${date}${part === 'pit' ? ', including the sand and gravel deposit map' : ''}. Obtain the District’s footprint-specific determination and any required permit and conditions or documented exemption.`,
    },
  }
  const noTreeWork = answers['wells-tree-work'] === 'no'
  const trees: PitCheck = {
    id: 'wells-tree-protection',
    title: 'Wells tree protection area',
    status: noTreeWork ? 'not-triggered' : 'unknown',
    detail: noTreeWork
      ? 'The recorded work plan rules out cutting, removing or harming a tree on this footprint.'
      : 'Bylaw 26 s. 3.17 locates the tree protection area on Schedule B. Where the provision applies, cutting, removing or harming a tree requires a District tree-cutting permit. Check the mapped area, the tree definition in s. 2.3 and the exception in s. 3.17(e).',
    sources: [bylaw, ...maps],
    inputs: [
      {
        id: 'wells-tree-work',
        type: 'choice',
        label: 'Will this work cut, remove or harm a tree?',
        options: [
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No, confirmed by the work plan' },
        ],
      },
    ],
    record: noTreeWork
      ? undefined
      : {
          id: 'wells-tree-protection',
          request: `District tree protection area map and clearing plan for ${date}, with the applicable tree-cutting permit, conditions or documented basis for an exception`,
        },
  }
  const soil: PitCheck = {
    id: 'wells-soil-bylaw',
    title: 'Municipal soil removal or deposit',
    status: 'unknown',
    detail:
      'Community Charter s. 8(3)(m) gives municipalities power over soil removal and deposit. Section 9 addresses specified prohibitions. Ask Wells whether it enacted a bylaw covering the proposed excavation, stockpiles or fill.',
    sources: [
      {
        label: 'Community Charter, ss. 8–9',
        url: 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/03026_02#section8',
      },
      { label: 'District of Wells bylaw register', url: 'https://www.wells.ca/district-wells/bylaws' },
    ],
    record: {
      id: 'wells-soil-bylaw',
      request: `District confirmation of any soil removal or deposit bylaw applicable on ${date}, with the bylaw number, permit and conditions if required`,
    },
  }
  return [checkZone, ocp, trees, soil]
}

export function zoningChecks(context: PitCheckContext): PitCheck[] {
  return [...localChecks(context), alrCheck(context)]
}
