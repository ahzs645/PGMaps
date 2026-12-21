import { type Context, type Project, type Site } from './model'
import { baseZone } from './zoning'

const get = (site: Site, id: string) => site.overlays.find((o) => o.id === id)
const names = (site: Site, id: string) => get(site, id)?.labels.map((v) => v.name) ?? []
function layer(site: Site, id: string) {
  const o = get(site, id)
  const state = o?.status ?? 'unavailable'
  return {
    state,
    unknown: state === 'unavailable' || state === 'review',
    absent: state === 'no-overlap',
    text: [state, ...names(site, id), ...(o?.notes ?? [])].join(' · '),
  }
}
const areas = [
  ['flood', 'Flood hazard'],
  ['slopes', 'Slope hazard'],
  ['wildfire', 'Wildfire hazard'],
  ['riparian', 'Riparian protection'],
  ['groundwater', 'Groundwater protection'],
] as const

function development(ctx: Context) {
  const { site, project: p, add, ask, need } = ctx
  const { answers: a, numbers: n } = p
  const single = p.work.length === 1 ? p.work[0] : null
  const ocp = layer(site, 'ocp-land-use')
  add(
    'ocp',
    ocp.state === 'mapped' ? 'info' : 'review',
    'Future land use',
    ocp.text +
      '. Confirm consistency with Schedule 12 and any plan amendment. This designation does not establish permitted uses.',
    '9525',
    'Schedule 12',
    85,
  )
  for (const [key, label] of areas) {
    const o = layer(site, key)
    const hazard = key !== 'groundwater' && key !== 'riparian'
    const section = hazard ? '20.3' : '20.4'
    const page = hazard ? 90 : 93
    if (o.absent) {
      add(
        'dp.' + key,
        'inactive',
        label,
        'No mapped overlap in this layer. Check the adopted Schedule 11 boundary.',
        '9525',
        section,
        page,
      )
      continue
    }
    if (key === 'groundwater') {
      ask('groundwaterUse')
      if (a.groundwaterUse !== true) {
        add(
          'dp.' + key,
          a.groundwaterUse === undefined ? 'missing' : o.unknown ? 'review' : 'inactive',
          label,
          o.text +
            '. Confirm the list of materials and activities, including waste, petroleum products, snow storage, composting and wrecking yards.',
          '9525',
          '20.4.2',
          94,
        )
        continue
      }
    }
    if (single === 'subdivision') ask('boundary')
    if (single === 'principal') {
      ask('addition')
      if (a.addition) need('additionArea')
    }
    if (single === 'alteration') ask('indoor')
    const exemption =
      (single === 'subdivision' && a.boundary) ||
      (single === 'principal' && a.addition && (n.additionArea ?? Infinity) < 100) ||
      (single === 'alteration' && a.indoor) ||
      single === 'accessory'
    const detail =
      o.text +
      '. ' +
      (o.unknown ? 'Resolve map coverage first. ' : '') +
      (exemption
        ? 'Potential exemption. Document the exact scope and confirm with Planning. '
        : 'Check the need for a development permit before work or subdivision, including specialist reports and exemptions. ') +
      (hazard
        ? 'Check § 20.3.1, including flood bylaw conformity and emergency work.'
        : 'Confirm how the § 20.4.1 hazardous-area wording applies.')
    add(
      'dp.' + key,
      o.state === 'unavailable' ? 'missing' : 'review',
      label + ' · Development permit',
      detail,
      '9525',
      section,
      page,
    )
  }
  ask('floodFill')
  if (a.floodFill || a.floodFill === undefined) {
    if (a.floodFill) {
      ask('bluff', 'majorRiver')
      need('floodDistance')
      if (a.bluff) need('bluffHeight')
    }
    const d = a.majorRiver
      ? 30
      : a.majorRiver === undefined
        ? undefined
        : a.bluff
          ? n.bluffHeight === undefined
            ? undefined
            : Math.max(15, 3 * n.bluffHeight)
          : a.bluff === false
            ? 30
            : undefined
    const detail =
      d === undefined
        ? 'Confirm fill, supporting works, watercourse type, bluff and bank measurements.'
        : 'Compare ' +
          (n.floodDistance ?? 'unknown') +
          ' m with ' +
          d +
          ' m ' +
          (a.majorRiver
            ? 'or the severe hazard boundary, whichever is greater.'
            : a.bluff
              ? 'from bluff top. Verify the printed cross-reference.'
              : 'from the natural boundary.')
    add(
      'flood.setback',
      d === undefined || n.floodDistance === undefined ? 'missing' : n.floodDistance < d ? 'outside' : 'review',
      'Flood construction setback',
      detail +
        ' Check Schedule A, construction levels, dikes, other water bodies and § 5 exemptions independently of the OCP map.',
      '8285',
      '3.1',
      3,
    )
  }
}

function services(zoning: Context, codes: string[]) {
  const { site } = zoning
  const designated = names(site, 'ocp-land-use').some((v) =>
    /^(Highway Commercial|Civic and Institutional|Neighbou?rhood Centres and Corridors)$/i.test(v),
  )
  const commercial = codes.some((code) => /^C[1-8]$/.test(baseZone(code)))
  const s = layer(site, 'servicing')
  const override = designated || commercial
  const service = names(site, 'servicing')
  const category = override ? 'urban' : service.length === 1 ? service[0].toLowerCase().replace(/[ -]/g, '') : ''
  const list: Record<string, string> = {
    urban: 'Municipal water, sewer and storm collection, curb and gutter, street lighting and underground wiring.',
    downtown: 'Municipal water, sewer and storm collection, curb and gutter, street lighting and overhead wiring.',
    semiurban: 'Municipal water and sewer, open drainage, street lighting and overhead wiring.',
    rural: 'Private sewage, open drainage and overhead wiring. Confirm on-site water arrangements.',
  }
  zoning.add(
    'servicing',
    override ? 'review' : s.state === 'unavailable' ? 'missing' : 'review',
    'Works and services',
    s.text +
      '. ' +
      (override
        ? 'Potential Urban override and Portland cement concrete sidewalk from ' +
          (commercial ? 'commercial zoning' : 'OCP designation') +
          '. '
        : 'Check sidewalks and frontage under § 7.3 and Schedule C. ') +
      'Verify applicability, frontage, phased works and exceptions.',
    '8618',
    '7.1.1–7.1.3',
    9,
  )
  zoning.add(
    'servicing.table',
    list[category] ? 'info' : 'missing',
    'Schedule B · Table 1',
    (list[category] ?? 'Confirm servicing class for each part of the site.') +
      ' Check paving, signage, landscaping, transit bays, laterals and the full table.',
    '8618',
    'Table 1',
    12,
  )
}
function developmentCharges(ctx: Context) {
  const {
    site,
    add,
    need,
    ask,
    project: { numbers: n, answers: a, form, work },
  } = ctx
  add(
    'dcc',
    'review',
    'Development cost charges',
    layer(site, 'dcc').text +
      '. Check subdivision approval and building permit triggers, citywide and area charges, credits for prior development and Schedule D rates.',
    '7825',
    '5',
    4,
  )
  if (work.some((w) => ['principal', 'accessory', 'alteration', 'secondary', 'wall'].includes(w))) {
    need('workValue', 'perBuilding')
    ask('exclusiveResidential')
    if (a.exclusiveResidential && (n.perBuilding ?? Infinity) < 3) ask('grouped')
    const exempt =
      (n.workValue ?? Infinity) <= 50000 ||
      (a.exclusiveResidential && (n.perBuilding ?? Infinity) < 3 && a.grouped === false)
    add(
      'dcc.exemption',
      'review',
      'Building permit charge exemptions',
      (exempt ? 'Possible value or residential exemption. ' : '') +
        'Confirm current prescribed value, tax status, fewer than three self-contained units and any larger development permit or phased strata. Assess subdivision separately.',
      '7825',
      '7.1',
      5,
    )
  }
  if (form === 'single' || form === 'two') {
    need('parcelDensity', 'avgWidth')
    add(
      'dcc.reduction',
      n.parcelDensity === undefined || n.avgWidth === undefined
        ? 'missing'
        : n.parcelDensity > 20 && n.avgWidth <= 14
          ? 'review'
          : 'inactive',
      'Higher density reduction',
      'Check more than 20 parcels/ha and average width at most 14 m. Exclude roads and common areas.',
      '7825',
      '8.1',
      6,
    )
  }
}

function soil(ctx: Context) {
  const {
    site,
    add,
    need,
    ask,
    project: { numbers: n, answers: a },
  } = ctx
  need('netSoil')
  ask('soilException')
  const small = n.netSoil !== undefined && n.netSoil < 100
  add(
    'soil',
    small || a.soilException ? 'review' : n.netSoil === undefined ? 'missing' : 'review',
    'Soil removal or deposit',
    small
      ? 'Possible § 6.1(f) exemption. Document the entire parcel’s annual net change under 100 m³.'
      : a.soilException
        ? 'Verify the specific § 6.1 exception and its documentation.'
        : 'A permit may be required. Check every § 6.1 exception. The annual net exemption is strictly below 100 m³.',
    '9030',
    '5–6',
    7,
  )
  if (small || a.soilException) return
  need('area', 'totalSoil', 'months')
  const outside = (n.area ?? Infinity) < 10000 || (n.totalSoil ?? 0) > 25000 || (n.months ?? 0) > 36
  add(
    'soil.short',
    outside ? 'outside' : [n.area, n.totalSoil, n.months].includes(undefined) ? 'missing' : 'review',
    'Short-term soil permit',
    'At least 10,000 m², at most 25,000 m³ and up to 36 months including successive permits and reclamation. Confirm suitability and compliance.',
    '9030',
    '7.1–7.2',
    8,
  )
  const o = layer(site, 'soil')
  add(
    'soil.long',
    o.unknown ? 'missing' : o.absent ? 'outside' : 'review',
    'Long-term soil permit',
    o.text +
      '. Verify Schedule A eligibility and the superseded OCP 8383 cross-reference before relying on the mapped area.',
    '9030',
    '8.1',
    10,
  )
}

function trees(ctx: Context, codes: string[]) {
  const {
    site,
    add,
    need,
    ask,
    project: { numbers: n, answers: a, bank },
  } = ctx
  const riparian = layer(site, 'riparian')
  const green = codes.includes('AG')
  const uncertain = !codes.length || layer(site, 'zoning').unknown || riparian.unknown
  add(
    'trees',
    green || !riparian.absent ? 'review' : uncertain ? 'missing' : 'inactive',
    'Tree cutting',
    'Check AG and riparian designations, tree location and § 5.1 professional or other exceptions before cutting. Riparian layer · ' +
      riparian.text,
    '6343',
    '4.1–5.1',
    4,
  )
  if (green) {
    ask('agAccess')
    if (a.agAccess) {
      need('driveWidth')
      ask('drivePermit')
      add(
        'trees.access',
        n.driveWidth === undefined ? 'missing' : n.driveWidth > 12 ? 'outside' : 'review',
        'AG access exceptions',
        'Check passageway up to 7 m connecting envelopes or driveway up to 12 m with valid access permit. ' +
          (a.drivePermit ? 'Verify permit.' : 'No permit confirmed.') +
          ' § 5.4 preserves riparian protection.',
        '6343',
        '5.2–5.4',
        5,
      )
    }
  }
  if (!riparian.absent) {
    need('treeDistance')
    const limit = { low: 15, high: 30, river: 30, ravine: 10, unknown: 0 }[bank]
    add(
      'trees.bank',
      !limit || n.treeDistance === undefined ? 'missing' : 'review',
      'Protected trees near banks',
      (limit
        ? 'Screen within ' +
          limit +
          ' m of bank top. ' +
          (n.treeDistance !== undefined && n.treeDistance <= limit ? 'Tree within distance. ' : '')
        : 'Identify the land use, watercourse and ravine width. ') +
        'Check overlapping categories, QEP evidence and reductions. AG exceptions do not displace this protection.',
      '6343',
      '5.3–5.4',
      6,
    )
  }
}

function parking(ctx: Context, codes: string[]) {
  const { site, project: p, need, ask, add } = ctx
  if (p.role !== 'principalUse' || p.work.includes('secondary')) return
  const basic = ['housing, single detached', 'housing, two-unit', 'housing, four-plex'].includes(p.use)
  const multi = ['housing, apartment', 'housing, row', 'housing, stacked row'].includes(p.use)
  if (!basic && !multi) return
  const n = p.numbers
  const transit = layer(site, 'schedule-j')
  const special = codes.includes('Z22') && multi
  need('units', 'stalls', 'accessible')
  ask('parkingArea')
  add(
    'parking.location',
    'review',
    'Parking exemptions and location',
    'Check Parking Area Bylaw Schedule A, provincial requirements, yard restrictions, dimensions and other uses separately. Schedule J · ' +
      transit.text +
      '. UNBC residential relief excludes accessible parking.',
    '7850',
    '7.1.4–7.1.12, Table 7.4 note',
    92,
  )
  const exempt = p.answers.parkingArea === true || (!transit.unknown && !transit.absent)
  if (!exempt) {
    let stalls = n.units
    if (multi) {
      need('studio', 'oneBed', 'twoBed', 'threeBed')
      const { studio, oneBed, twoBed, threeBed } = n
      if (
        studio === undefined ||
        oneBed === undefined ||
        twoBed === undefined ||
        threeBed === undefined ||
        n.units === undefined
      )
        stalls = undefined
      else if (studio + oneBed + twoBed + threeBed !== n.units) {
        add(
          'parking.mix',
          'conflict',
          'Dwelling mix',
          'Reconcile the bedroom counts with the total for this use.',
          '7850',
          'Table 7.4',
          90,
        )
        stalls = undefined
      } else {
        // Compute in quarter-spaces, including the visitor fraction, before rounding once.
        const quarters = special
          ? 3 * studio + 4 * oneBed + 4 * twoBed + 5 * threeBed
          : 4 * studio + 4 * oneBed + 6 * twoBed + 7 * threeBed
        const per = special ? 10 : 7
        stalls = Math.ceil((quarters * per + 4 * n.units) / (4 * per))
      }
    }
    const provisional = transit.unknown || p.answers.parkingArea === undefined || codes.length !== 1
    add(
      'parking',
      stalls === undefined || n.stalls === undefined
        ? 'missing'
        : provisional
          ? 'review'
          : stalls > n.stalls
            ? 'outside'
            : 'within',
      'Residential parking baseline',
      (stalls === undefined
        ? 'Confirm unit totals.'
        : (n.stalls ?? 'Unknown') + ' provided · ' + stalls + ' baseline spaces.') +
        (multi
          ? ' Includes visitor allocation. Confirm visitor marking and rounding.'
          : ' One per dwelling for this use.') +
        ' Calculate each additional use separately.',
      '7850',
      special ? '15.22.6' : 'Table 7.4',
      special ? 225 : 90,
    )
  }
  const count = transit.state === 'mapped' ? n.units : n.stalls
  const required = count !== undefined && count > 25 ? 1 + Math.ceil(Math.max(0, count - 50) / 150) : undefined
  add(
    'parking.accessible',
    'review',
    'Accessible parking',
    (required ? 'Ratio screen · ' + required + ' spaces, ' + (n.accessible ?? 'unknown') + ' provided. ' : '') +
      'Confirm the 25-space trigger, minimum one for specified uses, treatment of partial increments and the dwelling-unit count on Schedule J.',
    '7850',
    '7.1.30',
    87,
  )
}

export function screenPermits(ctx: Context, codes: string[], zoning: Context = ctx) {
  const { site, project: p, add, need, ask } = ctx
  const { numbers: n, answers: a } = p
  const has = (...options: Project['work']) => p.work.some((w) => options.includes(w))
  const building = has('principal', 'secondary', 'accessory', 'alteration', 'wall')
  if (building || has('subdivision', 'land', 'soil', 'trees', 'demolition', 'sign', 'highway')) development(ctx)
  // Zone-dependent referrals must not inherit a different alternative's parking or servicing rules.
  const alternatives = codes.length > 1 ? codes.map((code) => [code]) : [codes]
  const needsServices = building || has('subdivision', 'change', 'land')
  if (needsServices) developmentCharges(ctx)
  for (const option of alternatives) {
    const scoped: Context =
      codes.length > 1
        ? {
            ...zoning,
            add: (id, status, title, ...rest) =>
              zoning.add(option[0] + '.permit.' + id, status, option[0] + ' · ' + title, ...rest),
          }
        : zoning
    if (needsServices) services(scoped, option)
    if (has('principal', 'change', 'alteration')) parking(scoped, option)
    if (has('trees')) trees(scoped, option)
  }
  if (building || has('plumbing', 'change', 'demolition')) {
    add(
      'building',
      'review',
      'Building and occupancy permits',
      'Confirm permits before construction, alteration, demolition, plumbing or occupancy changes. Check scope, exclusions, professional requirements and occupancy authorization.',
      '9482',
      '7.1–7.4',
      6,
    )
  }
  if (has('wall')) {
    need('wallHeight')
    add(
      'wall',
      n.wallHeight === undefined ? 'missing' : n.wallHeight > 1.2 ? 'review' : 'inactive',
      'Retaining structure',
      'A height greater than 1.2 m anywhere from lower finished grade triggers permit and professional design and field review.',
      '9482',
      '9.3–9.4',
      9,
    )
  }
  if (has('sign'))
    add(
      'sign',
      'review',
      'Sign permit',
      'Check the sign type, location, exemptions, sign area, height and permit before installation.',
      '7202',
      '7.2',
      10,
    )
  if (has('highway'))
    add(
      'highway',
      'review',
      'Street work approval',
      'Check written authorization and permits for highway excavation, boulevard changes, planting or removal.',
      '8065',
      '4.01',
      11,
    )
  if (has('soil')) soil(ctx)
  ask('heritage')
  add(
    'heritage',
    site.heritage && a.heritage === false
      ? 'conflict'
      : site.heritage || a.heritage
        ? 'review'
        : a.heritage === undefined
          ? 'missing'
          : 'info',
    'Heritage review',
    (site.heritage ?? 'Verify the current register and temporary and permanent protection.') +
      ' The City may withhold approvals. Confirm any heritage alteration permit and current statutory references.',
    '8390',
    '2.1.1–2.1.5',
    2,
  )
  if (has('principal', 'subdivision', 'change', 'secondary', 'alteration', 'land')) {
    add(
      'planning',
      'review',
      'Planning application',
      'Confirm required rezoning, variance or development permit submissions, supporting studies and application fee.',
      '9423',
      '6.3',
      8,
    )
    add(
      'fees',
      'review',
      'Fees',
      'Confirm applicable schedules and rate on filing with the City.',
      '7557',
      'Fees and charges',
      1,
    )
    add(
      'garbage',
      'review',
      'Waste collection',
      layer(site, 'garbage').text + '. Verify service eligibility, storage and placement.',
      '7661',
      '4.3, 5.1',
      4,
    )
    const adopted = layer(site, 'bia-9507'),
      old = layer(site, 'bia')
    if (!adopted.absent || !old.absent)
      add(
        'bia',
        adopted.absent !== old.absent && !old.unknown && !adopted.unknown ? 'conflict' : 'review',
        'Downtown improvement area',
        'Appendix A · ' +
          adopted.text +
          '. City layer · ' +
          old.text +
          '. Confirm the current boundary, class and levy.',
        '9507',
        '2.1, Appendix A',
        2,
      )
  }
  if (p.use === 'cannabis production facility') {
    ask('buffer')
    need('parkDistance', 'area', 'front', 'rear', 'interior', 'exterior')
    const yards = [n.front, n.rear, n.interior, n.exterior]
    const below =
      (n.area ?? Infinity) < 150000 ||
      (n.parkDistance ?? Infinity) < 150 ||
      yards.some((x) => (x ?? Infinity) < (a.buffer === false ? 60 : 30))
    add(
      'production',
      below
        ? 'outside'
        : a.buffer === undefined || [n.area, n.parkDistance, ...yards].includes(undefined)
          ? 'missing'
          : 'review',
      'Production facility',
      'Confirm ALR or Schedule H eligibility, 15 ha minimum, 150 m from parks and education, 30 m yards with screened buffer or 60 m without. Check structures and specific industrial provisions.',
      '7850',
      '5.17',
      78,
    )
  }
}
