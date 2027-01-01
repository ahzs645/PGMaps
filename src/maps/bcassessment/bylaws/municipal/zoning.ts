import { fields, type Context, type Catalogue, type Limit, type Project, type Zone, type Scope } from './model'

export function baseZone(code: string) {
  return /^(?:(?:AR3|RS[12])m|C[146][lc]|C2c|C[146]lc|M[1235]n|RM9r)$/.test(code) ? code.replace(/[a-z]+$/, '') : code
}
export function usesFor(c: Catalogue, codes: string[], role: Project['role']) {
  const names = new Set<string>()
  for (const z of Object.values(c.zones)) for (const item of z.uses) if (item.role === role) names.add(item.name)
  const local = new Set(
    codes.flatMap((code) => c.zones[baseZone(code)]?.uses?.filter((u) => u.role === role).map((u) => u.name) ?? []),
  )
  return [...names]
    .sort((a, b) => Number(local.has(b)) - Number(local.has(a)) || a.localeCompare(b))
    .map((value) => ({ value, label: (local.has(value) ? 'In zone list · ' : '') + value }))
}

/** A single defined housing use selects its column. A mixed project needs its own column. */
export function housingForm(use: string): Project['form'] | undefined {
  if (use === 'housing, apartment') return 'apartment'
  if (use === 'housing, single detached') return 'single'
  if (use === 'housing, two-unit') return 'two'
  if (use.startsWith('housing, ')) return 'other'
  return undefined
}

function table(code: string, form: Project['form']): Limit[] {
  if (form === 'unknown') return []
  const limits: Limit[] = []
  const row = (scope: Scope, field: Limit['field'], op: Limit['op'], value: number | null, conditional = false) => {
    if (value !== null)
      limits.push({
        scope,
        field,
        op,
        value,
        conditional,
        clause: '15.' + code.slice(1) + '.' + { principal: 5, subdivision: 4, accessory: 6, secondary: 6 }[scope],
        page: code === 'Z19' ? 221 : scope === 'accessory' ? 208 : 206,
      })
  }
  const max = (field: Limit['field'], v: number, conditional = false) => row('principal', field, 'max', v, conditional)
  const min = (field: Limit['field'], v: number, conditional = false) => row('principal', field, 'min', v, conditional)
  const two = form === 'two',
    apt = form === 'apartment',
    commercial = form === 'commercial',
    mixed = form === 'mixed'
  if (code === 'Z9' && !commercial && !mixed) {
    const other = !two && form !== 'single'
    row('subdivision', 'area', 'min', other ? 7500 : 500)
    row('subdivision', 'area', 'max', other ? 10000 : two ? 845 : 800)
    row('subdivision', 'width', 'min', other ? 25 : 14)
    max('coverage', other ? 55 : two ? 45 : 40)
    min('height', other ? 8 : 6)
    max('height', other ? 15 : 10)
    min('front', other ? 1 : 4)
    max('front', other ? 3 : 10)
    min('rear', other ? 6 : 3)
    min('exterior', 3)
    min('interior', other ? 3 : 1.2)
    if (other) {
      max('density', 60)
      min('separation', 4.5)
    } else min('gross', two ? 120 : 80)
    row('accessory', 'front', 'min', other ? null : 15)
    row('accessory', 'accessoryGross', 'max', other ? null : 90)
    row('accessory', 'rear', 'min', 1.2)
    row('accessory', 'interior', 'min', 1.2)
    row('accessory', 'exterior', 'min', 3)
    row('accessory', 'height', 'max', 5)
  }
  if (code === 'Z19' && form !== 'single') {
    row('subdivision', 'width', 'min', commercial || mixed ? 15 : 18)
    row('subdivision', 'area', 'min', commercial || mixed ? 500 : 750)
    if (!commercial) max('density', 90)
    max('coverage', 55)
    max('height', commercial || two ? 10 : 15)
    max('storeys', commercial || two ? 2.5 : 4)
    min('front', apt || mixed ? 4.5 : 3, commercial)
    min('rear', apt || mixed ? 6 : 3)
    min('interior', 3)
    min('exterior', 3)
    min('separation', two ? 2.4 : 4.5, two)
  }
  return limits
}

function density(ctx: Context, code: string, base: string, z: Zone) {
  const {
    project: { numbers: n, answers: a, form },
    site,
    need,
    ask,
    add,
  } = ctx
  const minLot: Record<string, number> = {
    AR3: 4000,
    RS1: 845,
    RS2: 500,
    RS3: 400,
    RS4: 225,
    RT1: 650,
    RT2: 500,
    Z9: 500,
    Z14: 500,
  }
  if (!(base in minLot) || (base === 'Z9' && form !== 'single' && form !== 'two')) return
  need('area', 'units')
  ask('water', 'sewer', 'protected2023', 'schedule')
  const k = site.scheduleK
  const knownOutside =
    minLot[base] >= 4050 ||
    (n.area ?? 0) >= 4050 ||
    a.water === false ||
    a.sewer === false ||
    a.protected2023 === true ||
    a.schedule === false
  const tests = [
    ...((n.area ?? 0) >= 4000 ? ['parcel area (§ 5.18.1(b))'] : []),
    ...(minLot[base] >= 4000 ? ['subdivision minimum (§ 5.18.1(d))'] : []),
  ]
  const ambiguous = !knownOutside && tests.length > 0
  const unresolved = [a.water, a.sewer, a.schedule, a.protected2023, n.area].includes(undefined)
  const conflict = [k?.assessment, k?.city].some(
    (v) =>
      v &&
      (((v.overlap === 'mapped' || (v.overlap === 'small' && v.squareMetres > 0)) && a.schedule === false) ||
        (v.coverage === 'full' && v.overlap === 'none' && a.schedule === true)),
  )
  const cite = z.section + (base === 'RS4' ? '.6' : '.5')
  const summary =
    'Schedule K map · ' +
    (k?.assessment.overlap ?? 'unavailable') +
    ' (assessment), ' +
    (k?.city?.overlap ?? 'unavailable') +
    ' (City). Verify utility connections, the minimum subdivision area, the 2023 heritage test and Schedule K. See housing review for provincial exceptions and transit.'
  add(
    code + '.eligibility',
    conflict || ambiguous ? 'conflict' : !knownOutside && unresolved ? 'missing' : 'review',
    code + ' · Small-scale housing',
    summary + (ambiguous ? ' Resolve 0.4 ha versus 4,050 m² for the ' + tests.join(' and ') + ' with the City.' : ''),
    '7850',
    '5.18',
    78,
  )
  if (ambiguous && !unresolved && !conflict && n.area !== undefined) {
    if (n.units === 2) ask('suite')
    const proposed = n.units
    const lower =
      proposed === undefined
        ? 'units missing'
        : proposed === 2 && a.suite === undefined
          ? 'confirm the secondary dwelling'
          : proposed > 2 || (proposed === 2 && !a.suite)
            ? 'outside'
            : 'within'
    const upperLimit = n.area <= 280 ? 3 : 4
    const upper = proposed === undefined ? 'units missing' : proposed > upperLimit ? 'outside' : 'within'
    add(
      code + '.areaReadings',
      'conflict',
      code + ' · Alternative area readings',
      'At ' +
        n.area +
        ' m², the 4,000 m² reading gives the one principal plus one secondary dwelling path (' +
        lower +
        '). The 4,050 m² reading gives a maximum of ' +
        upperLimit +
        ' dwellings (' +
        upper +
        '). Confirm § 5.18 and the subdivision minimum with Planning.',
      '7850',
      '5.18',
      78,
    )
  }
  if (conflict || (!knownOutside && (unresolved || ambiguous))) return
  const limit = knownOutside ? 2 : n.area! <= 280 ? 3 : 4
  if (knownOutside && n.units === 2) ask('suite')
  const status =
    n.units === undefined
      ? 'missing'
      : n.units > limit
        ? 'outside'
        : knownOutside && n.units === 2 && a.suite !== true
          ? a.suite === undefined
            ? 'missing'
            : 'outside'
          : 'within'
  add(
    code + '.units',
    status,
    code + ' · Residential density',
    (n.units ?? 'Unknown') +
      ' proposed. ' +
      (knownOutside
        ? 'Exempt path · one principal dwelling plus one secondary suite or dwelling.'
        : 'Maximum ' + limit + ' dwellings at ' + n.area + ' m².'),
    '7850',
    cite,
    z.page,
  )
}

function refineLimit(ctx: Context, base: string, l: Limit) {
  if (!l.conditional) return
  const {
    ask,
    need,
    project: { numbers: n, answers: a, use, form },
  } = ctx
  const apply = (v: number) => {
    l.value = v
    l.conditional = false
  }
  if (l.scope === 'subdivision') {
    if (['RM2', 'RM3'].includes(base) && form === 'single') apply(l.field === 'width' ? 15 : 500)
    if (base === 'M6' && ['utility, major', 'utility, minor'].includes(use)) apply(l.field === 'width' ? 15 : 500)
    return
  }
  if (['AF', 'AR1', 'AR2', 'AR4'].includes(base)) {
    if (l.field === 'height' && l.scope === 'principal' && (form === 'single' || use === 'housing, manufactured'))
      apply(11)
    if (l.field === 'front') {
      need('height')
      if (n.height !== undefined) apply(n.height > 10 ? 10 : l.value)
    }
    if (l.field === 'height' && l.scope === 'accessory' && ['AF', 'AR1'].includes(base)) {
      need('area')
      if (n.area !== undefined) apply(n.area < 4000 ? 6 : l.value)
    }
  }
  if (l.scope !== 'principal') return
  if (l.field === 'height') {
    if (['C5', 'Z10'].includes(base) && ['hotel', 'motel'].includes(use)) apply(30)
    if (base === 'Z5' && use === 'hotel') apply(30)
    if (base === 'Z6' && (use === 'hotel' || use === 'casino')) apply(20)
    if (base === 'Z8' && use === 'hotel') apply(16)
  }
  if (base === 'Z8' && use === 'hotel' && (l.field === 'coverage' || l.field === 'far')) {
    ask('separateHotel')
    if (a.separateHotel !== undefined) apply(a.separateHotel ? (l.field === 'coverage' ? 50 : 2) : l.value)
  }
  if (base === 'Z17' && form === 'commercial' && ['front', 'rear', 'storeys'].includes(l.field))
    apply(l.field === 'storeys' ? 2 : 3)
  if (['RM2', 'RM3'].includes(base) && l.field === 'interior' && (form === 'single' || form === 'two')) l.value = 1.2
  if (['C6', 'C7', 'M1', 'M2', 'M3', 'Z1'].includes(base) && ['interior', 'exterior', 'rear'].includes(l.field)) {
    const key = l.field === 'interior' ? 'interiorAbuts' : l.field === 'exterior' ? 'exteriorAbuts' : 'rearAbuts'
    ask(key)
    if (a[key] === undefined) return
    const special = base === 'Z1' ? 7.5 : base.startsWith('M') && l.field === 'rear' ? 1.2 : 3
    // A split designation may carry different adjoining-zone tests for each boundary.
    if (ctx.site.overlays.find((o) => o.id === 'zoning')?.labels.length === 1) apply(a[key] ? special : l.value)
  }
}

function compare(ctx: Context, code: string, l: Limit) {
  const {
    need,
    project: { numbers: n },
    add,
  } = ctx
  const { field, op, value, scope, conditional, clause, page } = l
  if (field === 'density') need('units', 'area')
  else need(field)
  const actual =
    field === 'density'
      ? n.units !== undefined && n.area !== undefined
        ? (n.units * 10000) / n.area
        : undefined
      : n[field]
  const difference =
    field === 'density' && n.area !== undefined && n.units !== undefined
      ? n.units * 10000 - value * n.area
      : (actual ?? 0) - value
  const meets = op === 'max' ? difference <= 0 : difference >= 0
  const title = field === 'density' ? 'Density (dwellings/ha)' : fields[field]
  add(
    [code, scope, clause, field, op].join('.'),
    actual === undefined ? 'missing' : conditional ? 'review' : meets ? 'within' : 'outside',
    code + ' · ' + scope + ' · ' + title,
    (actual === undefined ? 'Enter measurement' : String(field === 'density' ? Number(actual.toFixed(4)) : actual)) +
      ' · ' +
      (op === 'max' ? 'maximum ' : 'minimum ') +
      value +
      (conditional
        ? ' · Conditional baseline. ' +
          (actual === undefined ? '' : meets ? 'Within printed value. ' : 'Outside printed value. ') +
          (l.condition ? 'Check wording · ' + l.condition.replace(/^, /, '') + '. ' : '') +
          'Read the full exception before relying on it.'
        : ''),
    '7850',
    clause,
    page,
  )
}

// Withhold only the affected comparisons. An asserted exception or plan prefix
// is a reason to check the instrument, never an approval of an individual lot.
function subdivisionReview(ctx: Context, code: string, base: string) {
  const { project, site, ask, add } = ctx
  const a = project.answers
  const strataZone = /^(?:RT3|(?:RM|C|M|P|Z)\d+)$/.test(base)
  const planHint = /^(?:EPS|BCS|PGS)\s*\d+$/i.test(site.legal?.plan.trim() ?? '')
  ask('airSpaceParcel', 'consolidation', 'dedication', 'specialSubdivision')
  if (strataZone) ask('strataLot')
  const strata = strataZone && (a.strataLot === true || (planHint && a.strataLot === undefined))
  if (strata && a.strataLot) ask('planMeetsMinimums')
  const reasons: string[] = []
  if (a.airSpaceParcel) reasons.push('Check the air space parcel instrument (§ 4.6.5).')
  if (strata && (!a.strataLot || a.planMeetsMinimums !== false))
    reasons.push(
      !a.strataLot
        ? 'The plan reference may indicate strata. Verify the proposed lot type and whole plan (§ 4.6.5).'
        : a.planMeetsMinimums
          ? 'Check documented whole-plan compliance before excluding the individual strata lot minimums (§ 4.6.5).'
          : 'Confirm lot area and width compliance for the entire strata plan (§ 4.6.5).',
    )
  if (a.specialSubdivision)
    reasons.push(
      'Check the eligible use or protection purpose, zone, sewage and applicable covenant requirements (§§ 4.6.3–4).',
    )
  const areaReasons: string[] = []
  if (a.dedication)
    areaReasons.push(
      'Check highway bisection or dedication and the 95% test for each resulting lot where applicable (§§ 4.6.1–2).',
    )
  if (a.consolidation) areaReasons.push('Verify consolidation of existing lots (§ 4.6.7).')
  if (reasons.length || areaReasons.length)
    add(
      code + '.subdivision.exceptions',
      'review',
      code + ' · Subdivision exceptions',
      [...reasons, ...areaReasons].join(' ') +
        ' Affected lot comparisons are withheld. Check any separately worded site requirements.' +
        (project.evidence ? '' : ' Record the supporting instrument in evidence.'),
      '7850',
      '4.6.1–4.6.7',
      a.dedication || a.specialSubdivision ? 71 : 72,
    )
  return (l: Limit) =>
    l.scope === 'subdivision' &&
    ((l.field === 'area' && (a.consolidation === true || (l.op === 'min' && a.dedication === true))) ||
      ((l.field === 'width' || l.field === 'area') && l.op === 'min' && reasons.length > 0))
}

export function screenZone(ctx: Context, c: Catalogue, code: string) {
  const { add, need, ask, project: p } = ctx
  const { numbers: n, answers: a, form } = p
  const base = baseZone(code)
  const z = Object.prototype.hasOwnProperty.call(c.zones, base) ? c.zones[base] : undefined
  if (!z) {
    const legacy = /^AF[0O]-[12]$/.test(code)
    add(
      code + '.unknown',
      'missing',
      'Unknown designation · ' + code,
      legacy
        ? 'Table 1.1 links former AFO-1 and AFO-2 (letter O) to AF under the transition in § 1.11.3. Verify spelling, applicability and current zoning. Do not substitute AF automatically.'
        : 'Check the map, suffix and applicable amendments.',
      '7850',
      legacy ? '1.11.3, Table 1.1' : '2',
      legacy ? 38 : 40,
    )
    return
  }
  const scopes: Scope[] = []
  for (const s of ['principal', 'secondary', 'accessory', 'subdivision'] as const)
    if (p.work.includes(s)) scopes.push(s)
  const residential = scopes.includes('principal') || scopes.includes('secondary') || p.work.includes('change')
  const use = p.work.includes('secondary') ? 'secondary dwelling' : p.use
  const role = p.work.includes('secondary') ? 'secondaryUse' : p.role
  if (residential || use || p.work.includes('subdivision')) {
    const entries = z.uses.filter((u) => u.role === role && u.name === use)
    const entry = entries[0]
    const suffix = entry?.qualification?.match(/only in ([A-Z]+\d+[a-z]+)\b/)?.[1]
    const hbo = entry?.qualification?.includes('only in HBO')
    const layer = ctx.site.overlays.find((o) => o.id === 'home-business')
    const missingSuffix = suffix && suffix !== code
    const kind = role === 'principalUse' ? 'principal' : 'secondary'
    const detail = !use
      ? 'Choose the exact defined use.'
      : !entry
        ? use +
          ' is absent from this list. Check definitions, general permissions, site exceptions, permits and lawful existing use.'
        : (entry.qualification ?? use) +
          (missingSuffix ? ' · Required designation ' + suffix + ' differs. Confirm any combined suffix.' : '') +
          (hbo ? ' · Home business overlay · ' + (layer?.status ?? 'unavailable') : '') +
          (entry.qualified ? ' · Read all qualifications in this section.' : ' · Listed, subject to other provisions.')
    add(
      code + '.use',
      !use ? 'missing' : !entry ? 'outside' : entry.qualified || entries.length > 1 ? 'review' : 'info',
      code + ' · ' + kind + ' use',
      detail,
      '7850',
      entry?.clause ?? z.section,
      entry?.page ?? z.page,
    )
  }
  if (residential && form !== 'commercial') density(ctx, code, base, z)
  const tab = base === 'Z9' || base === 'Z19'
  const limits = tab ? table(base, form) : z.limits.map((l) => ({ ...l }))
  if (tab && !limits.length && scopes.length)
    add(
      code + '.form',
      form === 'unknown' ? 'missing' : 'review',
      code + ' · Development type',
      'Confirm a matching table column before applying dimensions.',
      '7850',
      z.section + '.5',
      z.page,
    )
  for (const s of scopes) {
    const h = z.headings.find((v) => v.scope === (s === 'secondary' ? 'accessory' : s))
    add(
      code + '.' + s,
      'review',
      code + ' · ' + s + ' provisions',
      'Check the complete section, definitions, exceptions and site-specific conditions. Only extracted dimensions are compared.',
      '7850',
      h?.clause ?? z.section,
      h?.page ?? z.page,
    )
  }
  const withheld = scopes.includes('subdivision') ? subdivisionReview(ctx, code, base) : () => false
  const areas: Limit[] = []
  function check(l: Limit) {
    const hold = withheld(l)
    if (l.scope === 'subdivision' && l.field === 'area') areas.push({ ...l, conditional: hold || l.conditional })
    if (!hold) compare(ctx, code, l)
  }
  for (const l of limits) {
    if (!scopes.includes(l.scope)) continue
    if (l.scope === 'subdivision' && ['P1', 'Z7', 'Z15'].includes(base) && use === 'park' && l.conditional) {
      add(
        code + '.park.' + l.field,
        'info',
        code + ' · Park subdivision',
        'Confirm the park exception to the ' + l.field + ' minimum.',
        '7850',
        l.clause,
        l.page,
      )
      continue
    }
    refineLimit(ctx, base, l)
    if (
      ['RT1', 'RT2', 'Z14'].includes(base) &&
      l.scope === 'subdivision' &&
      (l.field === 'width' || (l.field === 'area' && l.op === 'min'))
    ) {
      const rt1 = base === 'RT1'
      if (form === 'two') ask('attached')
      const single = form === 'single',
        attached = form === 'two' && a.attached
      if (l.field === 'width')
        l.value =
          l.op === 'max'
            ? single
              ? 15
              : attached
                ? 8.5
                : 17
            : single
              ? rt1
                ? 15
                : 12
              : attached
                ? rt1
                  ? 8.5
                  : 7.5
                : rt1
                  ? 17
                  : 15
      else l.value = single ? (rt1 ? 500 : 400) : attached ? (rt1 ? 325 : 250) : rt1 ? 650 : 500
      l.conditional =
        form === 'unknown' ||
        (form === 'two' && a.attached === undefined) ||
        (l.op === 'max' && !(base === 'Z14' && a.appendix8050 === false)) ||
        (rt1 && l.field === 'width')
    }
    if (l.scope === 'principal' && /^RM[123]$/.test(base)) {
      if (l.field === 'density') {
        need('area', 'units')
        if (n.area !== undefined) {
          l.field = 'units'
          l.value = n.area <= 280 ? 3 : Math.max(4, Math.floor((l.value * n.area) / 10000))
          l.conditional = false
        }
      }
      if (l.field === 'height' && base !== 'RM1' && (form === 'single' || form === 'two')) {
        l.value = 11
        l.conditional = false
      }
    }
    check(l)
  }
  if (base === 'Z14' && scopes.includes('subdivision')) {
    ask('appendix8050')
    if (a.appendix8050 === false) {
      check({
        field: 'area',
        value: 845,
        op: 'max',
        scope: 'subdivision',
        clause: '15.14.4(4)',
        page: 213,
        conditional: false,
      })
    } else {
      areas.push({
        field: 'area',
        value: 845,
        op: 'max',
        scope: 'subdivision',
        clause: '15.14.4(4)',
        page: 213,
        conditional: true,
      })
      add(
        code + '.appendix8050',
        a.appendix8050 === undefined ? 'missing' : 'review',
        code + ' · Appendix A lot exception',
        'The 845 m² maximum has a limited exception. Confirm the excepted 10% of lots. Width relief also requires an area no greater than 1,000 m².',
        '7850',
        '15.14.4(2), (4)',
        213,
      )
    }
  }
  if (base === 'RT1' && scopes.includes('subdivision')) {
    ask('sameWidth')
    compare(ctx, code, {
      field: 'lotWidth',
      op: 'max',
      value: 12,
      scope: 'subdivision',
      conditional: true,
      clause: '10.6.4(1)',
      page: 137,
    })
    const attached = form === 'two' && a.attached
    const distinct = n.width !== undefined && n.lotWidth !== undefined && n.width !== n.lotWidth
    const incompatible = form !== 'unknown' && (form !== 'two' || a.attached === false)
    add(
      code + '.width',
      a.sameWidth && (incompatible || distinct) ? 'conflict' : 'review',
      'RT1 · Site and lot widths',
      'Measure the site and lot separately under § 2.3. A site can include abutting lots. ' +
        (a.sameWidth && distinct ? 'The two inputs disagree for a shared measurement. ' : '') +
        (attached
          ? 'For one attached side-by-side unit the site minimum is 8.5 m.'
          : 'If the same width governs, a 15 m or 17 m site minimum cannot meet a 12 m lot maximum. Verify the form and measurement with Planning.'),
      '7850',
      '10.6.4(1)',
      137,
    )
  }
  const rural = ['AG', 'AF', 'AR1', 'AR2', 'AR4'].includes(base)
  if (rural && residential) {
    need('area', 'principalCount', 'suiteCount')
    const large = base === 'AG' || base === 'AF'
    const max = large && (n.area ?? 0) >= 300000 ? 2 : 1
    if (!large || n.area !== undefined)
      compare(ctx, code, {
        field: 'principalCount',
        value: max,
        scope: 'principal',
        clause: z.section + '.5',
        page: z.page,
        op: 'max',
        conditional: false,
      })
    compare(ctx, code, {
      field: 'suiteCount',
      value: 1,
      scope: 'principal',
      clause: z.section + '.5',
      page: z.page,
      op: 'max',
      conditional: true,
    })
  }
  if (scopes.includes('accessory')) {
    if ((base === 'RM9' && use !== 'campground') || base === 'Z14') {
      const space = base === 'RM9'
      compare(ctx, code, {
        field: space ? 'spaceGross' : 'accessoryGross',
        value: space ? 10 : 90,
        scope: 'accessory',
        op: 'max',
        conditional: false,
        clause: space ? '10.17.7(1)' : '15.14.6(1)',
        page: space ? 157 : 214,
      })
    }
    if (rural) need('area')
    if (base === 'RS4') need('width')
    const limit =
      base === 'RS4' && n.width !== undefined
        ? n.width < 9
          ? 60
          : n.width <= 12
            ? 70
            : 90
        : rural && (n.area ?? Infinity) < 4000
          ? 90
          : undefined
    if (limit)
      compare(ctx, code, {
        field: 'accessoryArea',
        value: limit,
        scope: 'accessory',
        op: 'max',
        conditional: false,
        clause: z.section + (base === 'RS4' ? '.7' : '.6'),
        page: base === 'RS4' && limit !== 60 ? 135 : (z.headings.find((h) => h.scope === 'accessory')?.page ?? z.page),
      })
  }
  if (base === 'RM9' && (scopes.includes('principal') || scopes.includes('accessory')))
    add(
      code + '.parkSpace',
      'review',
      code + ' · Space boundary',
      'Measure setbacks from the manufactured home space boundary. Check use-specific rules and other structures separately.',
      '7850',
      '10.17.6–10.17.8',
      157,
    )
  if (!scopes.includes('principal')) return areas
  const extra = (field: Limit['field'], value: number, clause: string, op: Limit['op'] = 'max') =>
    compare(ctx, code, { field, value, op, scope: 'principal', conditional: false, clause, page: z.page })
  if (['RS1', 'RS2', 'RS3', 'RT1', 'RT2', 'Z14'].includes(base)) {
    ask('rearAccess')
    if (a.rearAccess === false) extra('wideSide', 4.5, z.section + '.5', 'min')
    if (a.rearAccess === undefined)
      add(
        code + '.access',
        'missing',
        code + ' · Side access',
        'Confirm direct access from highway or lane to rear yard, garage or carport. Otherwise one side needs 4.5 m.',
        '7850',
        z.section + '.5',
        z.page,
      )
  }
  if (base === 'RS4') {
    need('width')
    ask('lane')
    if (a.lane === false || (n.width ?? 0) >= 9) extra('coverage', 45, '10.4.5')
    else if (n.width !== undefined && a.lane) extra('coverage', 50, '10.4.5')
    else
      add(
        code + '.lane',
        'missing',
        'RS4 · Coverage',
        'Confirm width under 9 m and lane access for 50% instead of 45%.',
        '7850',
        '10.4.5',
        134,
      )
  }
  if ((rural || base === 'AR3') && form === 'single') extra('storeys', 3, z.section + '.5')
  if (['C8', 'Z12'].includes(base)) extra('buildings', 1, z.section + '.5')
  if (base === 'RM9' && (use === 'manufactured home park' || use === 'housing, manufactured')) {
    for (const [field, value, op, part] of [
      ['density', 22, 'max', 1],
      ['coverage', 45, 'max', 2],
      ['parkSpaceWidth', 13, 'min', 3],
      ['parkSpaceArea', 350, 'min', 4],
    ] as const)
      compare(ctx, code, {
        field,
        value,
        op,
        scope: 'principal',
        conditional: false,
        clause: '10.17.5(' + part + ')',
        page: 157,
      })
  }
  if (base === 'Z8') {
    ask('z8Exception')
    compare(ctx, code, {
      field: 'serviceGross',
      value: 500,
      op: 'max',
      scope: 'principal',
      conditional: a.z8Exception !== false,
      clause: '15.8.6(2)',
      page: 205,
      condition: 'Check the two site-specific financial service tenancy exceptions in subsections 3 and 4',
    })
  }
  if (base === 'RM8') {
    extra('commercialShare', 10, '10.16.5', 'min')
    extra('commercialShare', 35, '10.16.5')
    extra('commercialGross', 1680, '10.16.5(4)')
  }
  if (rural) {
    need('area')
    if ((n.area ?? Infinity) < 4000) extra('coverage', 30, z.section + '.5')
  }
  if (base === 'Z22') {
    if (form === 'unknown')
      add(
        code + '.form',
        'missing',
        'Z22 · Building type',
        'Select commercial, mixed or residential form.',
        '7850',
        '15.22.5',
        225,
      )
    else {
      extra('storeys', form === 'commercial' ? 2 : 6, '15.22.5')
      extra('height', form === 'commercial' ? 12 : 25, '15.22.5')
    }
  }
  return areas
}

// Only combine area constraints when the same lot or portion is confirmed.
// Do not use an absent maximum as evidence of a permissive numerical limit.
export function screenSplit(ctx: Context, rows: (Limit[] | undefined)[], aligned: boolean) {
  const { ask, add, project } = ctx
  if (rows.length < 2 || !project.work.includes('subdivision') || !aligned) return
  ask('splitApplies')
  if (!project.answers.splitApplies || !project.evidence) return
  for (const op of ['min', 'max'] as const) {
    const groups = rows.map((r) => r?.filter((l) => l.op === op))
    if (groups.some((g) => !g?.length || g.some((l) => l.conditional))) continue
    const values = groups.flatMap((g) => g!.map((l) => l.value))
    const value = op === 'min' ? Math.max(...values) : Math.min(...values)
    const actual = project.numbers.area
    const within = actual !== undefined && (op === 'min' ? actual >= value : actual <= value)
    add(
      'zone.split.' + op,
      actual === undefined ? 'missing' : within ? 'within' : 'outside',
      'Split lot · ' + (op === 'min' ? 'largest minimum' : 'smallest maximum') + ' area',
      value +
        ' m² for the confirmed lot or portion. Check the surveyed boundary and any exceptions. Assess widths and siting separately.',
      '7850',
      '2.2.4',
      40,
    )
  }
}
