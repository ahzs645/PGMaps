import { ExternalLink } from '@/components/ui/text-button'

import { sources } from './content'

export function Methods() {
  return (
    <section
      aria-label="Study design and sources"
      className="space-y-6 text-sm leading-6 print:space-y-3 print:text-xs print:leading-4"
    >
      <div className="space-y-2">
        <h2 className="text-xl font-semibold tracking-tight print:text-base">How the study works</h2>
        <p>
          Idoate-Lacasia and colleagues studied 223 plots in 88 unmanaged European reserves. We applied their rate
          calculations to 1,030 of B.C.’s 7,341 permanent sample plot sites. Eight qualified individually. The others
          formed 258 fixed groups within 1 km, matched on survey dates, project, ownership, ecological classification
          and climate cell.
        </p>
        <p>
          Each unit had at least three consecutive qualifying surveys, 5–20 years apart. Each interval began with at
          least 150 living stems, 0.2 ha of sampled area and 10 m²/ha of live basal area. Conifers or broadleaf trees
          dominated if they accounted for at least 70% of basal area at the first retained survey. Other units were
          mixed.
        </p>
        <p>
          Annual mortality (%) = 100 × ln(initial live count / survivors) ÷ years elapsed. Here, ln is the natural log.
          Recruitment uses the final count in place of the initial count. It includes newly eligible tags and smaller
          trees growing past the threshold. Trees that enter and die between visits can go undetected.
        </p>
        <p>
          Climate values cover the calendar years after the first survey year through the last. For each 0.5° grid cell,
          we averaged annual precipitation minus potential evapotranspiration and weighted temperature by days. The
          European archive supplies degree-days above 5.5 °C as precomputed values. We omitted this measure because we
          could not verify the exact modified sine calculation.
        </p>
      </div>
      <div className="space-y-2">
        <h2 className="text-xl font-semibold tracking-tight print:text-base">What the sample can tell us</h2>
        <p>
          The full sample contains 234 conifer-dominated units, 27 mixed and just 5 broadleaf-dominated units. Of 801
          intervals, 672 have midpoints in 1970–1999. The last midpoint was 2009.5, although some surveys extended to
          2019. Assessing recent drought and wildfire effects requires newer measurements.
        </p>
        <p>
          We screened for known harvest and excluded sites with annual mortality of 10% or more. Incomplete records
          prevent us from confirming unmanaged conditions. The interval CSV flags overlaps with aerial pest surveys.
          Province-wide estimates would need to account for plot selection, repeated visits, disturbance and stand
          differences.
        </p>
      </div>
      <footer className="break-inside-avoid border-t pt-4 text-xs leading-5 text-muted-foreground print:pt-2 print:leading-4">
        <h2 className="mb-2 text-sm font-semibold text-foreground">Sources and licences</h2>
        <p>
          <ExternalLink href={sources.paper}>Idoate-Lacasia et al. (2026), Journal of Ecology</ExternalLink>
          {' · '}
          <ExternalLink href={sources.archive}>European data and analysis code</ExternalLink>
        </p>
        <p>
          Province of British Columbia, Forest Analysis and Inventory Branch.{' '}
          <ExternalLink href={sources.plots}>Permanent sample plots</ExternalLink>
          {' (April 2026) · '}
          <ExternalLink href={sources.harvest}>Cutblocks</ExternalLink> (screening only)
          {' · '}
          <ExternalLink href={sources.pests}>Pest surveys</ExternalLink>. Contains information licensed under the{' '}
          <ExternalLink href={sources.bc}>Open Government Licence – British Columbia</ExternalLink>.
        </p>
        <p>
          Harris, Jones and Osborn (2021), Climatic Research Unit, University of East Anglia, and Met Office.{' '}
          <ExternalLink href={sources.climate}>CRU TS v4.05, CEDA</ExternalLink>. Contains public sector information
          licensed under the <ExternalLink href={sources.uk}>Open Government Licence v3.0</ExternalLink>.
        </p>
      </footer>
    </section>
  )
}
