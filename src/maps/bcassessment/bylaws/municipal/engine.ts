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
import { housingForm, screenZone } from './zoning'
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

export function zoneCodes(site: Site) {
  return [
    ...new Set(
      site.overlays
        .find((o) => o.id === 'zoning' && (o.status === 'mapped' || o.status === 'review'))
        ?.labels.filter((l) => l.squareMetres > 0.01)
        .map((l) => l.name) ?? [],
    ),
  ]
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
      findings.push({ id, status, title, detail, bylaw, clause, page })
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
  const zones = current ? zoneCodes(site) : []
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
    if (!zones.length || zoning?.status !== 'mapped' || zones.length > 1) {
      add(
        'zone',
        !zones.length ? 'missing' : 'review',
        'Confirm zoning and boundaries',
        [
          (zoning?.notes ?? []).join(' '),
          zones.length > 1
            ? 'Review every zone separately. Apply the most restrictive applicable subdivision standards and locate each building on the surveyed plan.'
            : 'Confirm current Schedule A coverage.',
        ].join(' '),
        '7850',
        '2.2.4, 2.3.4',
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
        'Bylaw ' + row.number + ' · Text and exhibit differ',
        row.number === '9436'
          ? 'District Lot 243 in the text differs from DL 2433 on Appendix A. Check the signed record.'
          : 'Verify the Plan 30943 exception against Appendix A and the site-specific text.',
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
        const uncertain =
          zones.length > 1 || zoning?.status !== 'mapped' || findings.some((f) => f.status === 'conflict')
        const zoneContext: Context = uncertain
          ? {
              ...ctx,
              add(id, status, title, detail, bylaw, clause, page) {
                const hold = status === 'within' || status === 'outside'
                add(
                  id,
                  hold ? 'review' : status,
                  title,
                  hold
                    ? detail + ' · Confirm surveyed location, zone boundaries and amendments before comparing.'
                    : detail,
                  bylaw,
                  clause,
                  page,
                )
              },
            }
          : ctx
        for (const code of zones) screenZone(zoneContext, c, code)
      }
      screenPermits(ctx, zones)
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
    evidence,
    history,
    contractLeads,
    findings,
    fields: [...fields],
    questions: [...questions],
  }
}
export type Review = ReturnType<typeof evaluate>
