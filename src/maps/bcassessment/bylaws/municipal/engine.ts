import {
  type Catalogue,
  type Context,
  type Field,
  type Finding,
  type History,
  type Question,
  type Site,
  observation,
  engineRevision,
  supportsDate,
  projectSchema,
  verifyCatalogue,
} from './model'
import { housingForm, screenZone, screenSplit } from './zoning'
import { areaCutoffsDiffer, zoningOptions } from './comparison'
import contracts from './contracts.json'
import { screenPermits } from './permits'

export function amendmentsAt(h: History, site: Site, date: string) {
  const ids = new Set(site.overlays.filter((o) => o.status === 'mapped' || o.status === 'review').map((o) => o.id))
  const exhibits = h.exhibits.filter(
    (e) => ids.has('zoning-exhibit-' + e.number + '-' + e.expected) && e.adopted <= date,
  )
  return h.amendments
    .flatMap((row) => {
      if (row.adopted > date) return []
      const related = exhibits.filter((e) => e.number === row.number)
      const match = row.matches.find((m) => m.pid === site.pid)
      if (!match && !related.length) return []
      const targets = related.length
        ? related.map((e) => e.expected)
        : [...row.purpose.matchAll(/\bto\s+["“]?([A-Z]{1,3}\d{0,2}[a-z]{0,2})\s*:/g)].map((m) => m[1])
      return [
        {
          number: row.number,
          adopted: row.adopted,
          subject: row.subject,
          purpose: row.purpose,
          basis: related.length ? 'exhibit' : match!.basis,
          page: row.page,
          targets: [...new Set(targets)],
          sources: related.map((e) => ({ source: e.source, adoption: e.adoptionSource })),
        },
      ]
    })
    .sort((a, b) => b.adopted.localeCompare(a.adopted))
}

export function evaluate(c: Catalogue, site: Site, input: unknown, h: History) {
  verifyCatalogue(c)
  const project = projectSchema.parse(input)
  const inferred = housingForm(project.use)
  const incompatible =
    (inferred && project.role === 'secondaryUse') ||
    (inferred &&
      project.form !== 'unknown' &&
      project.form !== inferred &&
      !(project.form === 'mixed' && project.answers.mixedConfirmed === true)) ||
    (project.work.includes('secondary') && project.form === 'commercial')
  // Do not use a conflicting form for any dependent zoning or servicing check.
  const resolved = incompatible ? 'unknown' : project.form === 'unknown' && inferred ? inferred : project.form
  const findings: Finding[] = []
  const questions = new Set<Question>(),
    fields = new Set<Field>()
  const ctx: Context = {
    project: { ...project, form: resolved },
    site,
    add: (id, status, title, detail, bylaw, clause, page) => {
      const evidenceLevel = ['conflict', 'review', 'missing', 'unavailable'].includes(status)
        ? 'unresolved'
        : 'provisional'
      findings.push({ id, status, title, detail, bylaw, clause, page, evidenceLevel })
    },
    need: (...names) => names.forEach((n) => fields.add(n)),
    ask: (...names) => names.forEach((n) => questions.add(n)),
  }
  const { add } = ctx
  const current = supportsDate(project.date) && !site.outsideCity
  const overlays = site.overlays
  const history = site.outsideCity
    ? []
    : amendmentsAt(h, site, project.date < observation.observed ? project.date : observation.observed)
  const legal = site.legal
  const contractLeads =
    !legal || site.outsideCity || legal.block
      ? []
      : contracts.filter(
          (row) =>
            row.date <= project.date &&
            row.lot === legal.lot &&
            row.districtLot === legal.districtLot &&
            row.plan === legal.plan,
        )
  const comparison = current ? zoningOptions(site, h, project.date) : undefined
  const zoneOptions = comparison?.options ?? []
  const zones = zoneOptions.map((o) => o.code)
  if (site.outsideCity)
    add(
      'jurisdiction',
      'unavailable',
      'Outside Prince George',
      'Verify the responsible authority and parcel boundaries.',
      '7850',
      '1',
      36,
    )
  else if (!current) {
    add(
      'edition',
      'unavailable',
      'No verified edition for this date',
      'The latest public snapshot is ' +
        observation.observed +
        '. Only indexed amendment evidence through the earlier of that day and the requested date is shown. Obtain the applicable text, effective dates, parcel lineage and schedules.',
      '7850',
      'List of amendments',
      2,
    )
  } else {
    const zoning = overlays.find((o) => o.id === 'zoning' && (o.status === 'mapped' || o.status === 'review'))
    if (!site.pid || site.notes.length)
      add(
        'identity',
        'review',
        'Parcel and jurisdiction',
        site.notes.join(' ') || 'Confirm the PID and site boundary.',
        '7850',
        '1',
        36,
      )
    const fabric = site.parcelMapArea
    if (fabric?.status === 'found' && areaCutoffsDiffer(site.parcelArea, fabric.squareMetres))
      add(
        'identity.area',
        'conflict',
        'Mapped areas cross a housing threshold',
        'Assessment footprint ' +
          Number(site.parcelArea.toFixed(2)) +
          ' m². ParcelMap BC ' +
          Number(fabric.squareMetres.toFixed(2)) +
          ' m². The footprint may cover multiple lots. Confirm the legal lot and survey before relying on the comparison. Neither map supplies a project measurement.',
        '7850',
        '5.18.1',
        78,
      )
    if (comparison?.disagreement || comparison?.incomplete) {
      const city = site.cityZoning!
      add(
        'zone.cadastre',
        comparison.disagreement ? 'conflict' : 'missing',
        'City zoning sources',
        'Parcel field · ' +
          (city.attribute.join(', ') || 'unavailable') +
          '. City footprint · ' +
          (city.mapped.join(', ') || 'no material zone') +
          '. Matching records · ' +
          city.records +
          '. Confirm the signed schedule, amendments and surveyed location. Each scenario is conditional.',
        '7850',
        '2.2.1–2.2.4',
        40,
      )
    }
    if (!zones.length || zoning?.status !== 'mapped' || zones.length > 1) {
      add(
        'zone',
        !zones.length ? 'missing' : 'review',
        'Confirm zoning and boundaries',
        [
          (zoning?.notes ?? []).join(' '),
          zones.length > 1
            ? 'Multiple readings alone do not establish a split. For a confirmed split, treat the zone line as a property line. Check each portion and building. Apply the largest applicable minimum or smallest applicable maximum subdivision area to the lot or portion being created.'
            : 'Confirm current Schedule A coverage.',
        ].join(' '),
        '7850',
        '2.2.1–2.2.4',
        40,
      )
    }
    for (const o of overlays.filter((o) => o.id.startsWith('zoning-exhibit-') && o.status === 'review')) {
      add(
        o.id,
        o.zoneDiscrepancy?.length ? 'conflict' : 'review',
        'Amendment ' + o.id.split('-')[2] + ' · Check adopted map',
        o.notes.join(' ') || 'Reconcile the exhibit footprint with current Schedule A.',
        '7850',
        'List of amendments',
        history.find((e) => o.id.startsWith('zoning-exhibit-' + e.number + '-'))?.page ?? 2,
      )
    }
    for (const row of history.filter((e) => ['9436', '9591'].includes(e.number)))
      add(
        'scope.' + row.number,
        'conflict',
        'Bylaw ' + row.number + (row.number === '9436' ? ' · Check district lot' : ' · Check Plan 30943'),
        row.number === '9436'
          ? 'District Lot 243 in the text differs from DL 2433 on Appendix A. Check the signed record.'
          : 'Section 1(a) says “Except Plan 30943” but Appendix A shows Lot 1, DL 4030, Plan 30943 split between AR1 and AR2. Confirm the signed extent. Check the separate animal-use exception in § 9.3.7(4) independently.',
        '7850',
        'List of amendments',
        row.page,
      )
    if (history.length)
      add(
        'history',
        'review',
        'Parcel history',
        'Check legal descriptions, adopted exhibits, superseding amendments and any continuity of lawful existing use. Address links alone are leads.',
        '7850',
        '1.6.1',
        36,
      )
    if (!project.work.length)
      add(
        'scope',
        'missing',
        'Describe the project',
        'Select all activities. Review each structure separately.',
        '7850',
        '1.6',
        36,
      )
    else {
      if (inferred && project.form === 'mixed') ctx.ask('mixedConfirmed')
      const uncertain =
        !!comparison?.incomplete ||
        zones.length !== 1 ||
        zoning?.status !== 'mapped' ||
        findings.some((f) => f.status === 'conflict')
      const zoneContext: Context = uncertain
        ? {
            ...ctx,
            add(id, status, title, detail, bylaw, clause, page) {
              const conditionalStatus =
                status === 'within' || status === 'outside' || status === 'inactive' ? status : undefined
              findings.push({
                id,
                title,
                bylaw,
                clause,
                page,
                detail,
                status: conditionalStatus ? 'review' : status,
                evidenceLevel: 'unresolved',
                ...(conditionalStatus ? { conditionalStatus } : {}),
              })
            },
          }
        : ctx
      if (incompatible) {
        add(
          'form.conflict',
          'conflict',
          'Development type and use disagree',
          'Choose a compatible building type and defined use, or confirm a mixed use in Site facts. Zoning comparisons are withheld until these agree.',
          '7850',
          '3',
          41,
        )
      } else {
        const areas = zones.map((code) => screenZone(zoneContext, c, code))
        const aligned =
          zoning?.status === 'mapped' &&
          !!site.cityZoning &&
          !comparison?.incomplete &&
          !comparison?.disagreement &&
          zoneOptions.every(
            (o) => o.sources.includes('City footprint') && o.sources.includes('Assessment footprint'),
          ) &&
          !findings.some((f) => f.status === 'conflict')
        screenSplit(zoneContext, areas, aligned)
      }
      screenPermits(ctx, zones, zoneContext)
      add(
        'general',
        'review',
        'Other applicable controls',
        'Check §§ 4–8 for general and use-specific restrictions, landscaping, parking, loading and development permit guidelines. Verify variances, covenants, non-conforming rights and any provincial requirements.',
        '7850',
        '1.6.2–1.6.6',
        37,
      )
    }
  }
  const evidence = current
    ? {
        cityZoning: site.cityZoning,
        legal: site.legal,
        capturedAt: site.capturedAt,
        area: site.parcelArea,
        parcelMap: site.parcelMapArea,
        notes: site.notes,
        heritage: site.heritage,
        schedule: [site.scheduleK?.assessment, site.scheduleK?.city].map((v) =>
          v ? { coverage: v.coverage, overlap: v.overlap, pages: v.pages, squareMetres: v.squareMetres } : null,
        ),
        layers: overlays.map(({ id, status, squareMetres, labels, notes, zoneDiscrepancy }) => ({
          id,
          status,
          squareMetres,
          labels,
          notes,
          zoneDiscrepancy,
        })),
      }
    : undefined
  return {
    format: 'pgmaps-municipal-2',
    engineRevision,
    purpose: 'Advisory screening only. No finding grants approval or establishes lawful use.',
    observation: { ...observation, observed: current ? project.date : observation.observed },
    latestObservation: observation.observed,
    sources: c.sources,
    project,
    pid: site.pid,
    address: site.address,
    current,
    zones,
    zoneOptions,
    evidence,
    history,
    contractLeads,
    findings,
    fields: [...fields],
    questions: [...questions],
  }
}
export type Review = ReturnType<typeof evaluate>
