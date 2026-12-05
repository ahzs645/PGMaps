import { lazy, Suspense, useMemo, useState } from 'react'
import { useTheme } from 'next-themes'
import { encodeSiteEvidence, type GisSiteEvidence } from '@ahzs645/legalkit/site-evidence'
import { CitationSourceLink } from '@ahzs645/legalkit/citation-react'
import '@ahzs645/legalkit/site-evidence.css'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { withBase } from '@/lib/dataUrl'
import { downloadText } from '@/lib/download'
import type { Shape } from '@/lib/geo/albersOverlay'
import { caseFootprint, type LegalCase } from '../reviewFile'
import {
  CENSUS_LAYER,
  MAPPED_AREA,
  MAX_SITE_ID_LENGTH,
  PILOT_SCENARIO,
  PILOT_SITE_ID,
  validSiteId,
} from './siteEvidenceConfig'

const SiteEvidenceReview = lazy(() =>
  import('@ahzs645/legalkit/site-evidence-react').then(({ SiteEvidenceReview }) => ({ default: SiteEvidenceReview })),
)

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 })

export function CaseSiteEvidence({ legalCase }: { legalCase: LegalCase }) {
  const { scenario, shape } = legalCase
  const footprint = useMemo(() => caseFootprint({ shape }), [shape])
  const [siteId, setSiteId] = useState(scenario === PILOT_SCENARIO ? PILOT_SITE_ID : '')
  const [measurement, setMeasurement] = useState<{ footprint: Shape; evidence: GisSiteEvidence }>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const { resolvedTheme } = useTheme()
  const evidence =
    measurement?.footprint === footprint && measurement?.evidence.site.siteId === siteId.trim()
      ? measurement.evidence
      : undefined

  async function measure() {
    if (busy || !footprint || !validSiteId(siteId)) return
    setBusy(true)
    setError(undefined)
    setMeasurement(undefined)
    try {
      const { measureSiteEvidence } = await import('./measureSiteEvidence')
      const workflowUrl = new URL(withBase('/dev/forestry/legal-review'), window.location.origin).href
      const measured = await measureSiteEvidence({
        footprint,
        siteId,
        scenario,
        workflowUrl,
        recordedAt: new Date().toISOString(),
      })
      setMeasurement({ footprint, evidence: measured })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The mapped overlap could not be measured.')
    } finally {
      setBusy(false)
    }
  }

  function download() {
    if (!evidence) return
    try {
      downloadText(encodeSiteEvidence(evidence), 'pgmaps-gis-evidence.json', 'application/json')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The site evidence could not be exported.')
    }
  }

  return (
    <section aria-label="Site evidence" className="space-y-2 rounded-md border border-border bg-card p-2.5 text-xs">
      <h4 className="text-sm font-semibold">Site evidence</h4>
      <p className="text-muted-foreground">
        Measure the active case against the Prince George census subdivision and exchange the result with Societyer.
      </p>
      {footprint ? (
        <FormField
          label="Site ID"
          description="Use the same ID as the Societyer decision. Letters, numbers, hyphens, underscores, dots and colons are supported."
        >
          <input
            className={FORM_INPUT_CLASS}
            value={siteId}
            onChange={(event) => setSiteId(event.target.value)}
            maxLength={MAX_SITE_ID_LENGTH}
            spellCheck={false}
            disabled={busy}
          />
        </FormField>
      ) : (
        <p className="text-muted-foreground">Draw or import a polygon for this case to measure it.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" disabled={!footprint || !validSiteId(siteId) || busy} onClick={measure}>
          {busy ? 'Measuring…' : 'Measure mapped overlap'}
        </Button>
        <DialogShell
          open={reviewOpen}
          onOpenChange={setReviewOpen}
          title="Review site evidence"
          size="lg"
          expandable
          trigger={
            <Button variant="outline" size="sm">
              Review site evidence
            </Button>
          }
        >
          {reviewOpen && (
            <Suspense fallback={<p role="status">Opening the site evidence review…</p>}>
              <SiteEvidenceReview
                showHeading={false}
                theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
                gisEvidence={evidence}
              />
            </Suspense>
          )}
        </DialogShell>
      </div>
      {evidence && (
        <div className="space-y-1" data-testid="pgmaps-site-evidence-result">
          <p role="status" className="font-medium">
            {evidence.intersects ? 'Intersects' : 'No intersection'} · {number.format(evidence.intersectionHectares)} ha
          </p>
          <p className="break-all text-muted-foreground">Boundary revision {evidence.site.boundaryVersion}</p>
          <p className="text-muted-foreground">
            The exchange contains the measurement and provenance. The footprint stays in this browser.
          </p>
          <p className="text-muted-foreground">
            <CitationSourceLink href={evidence.source.url} className="underline">
              Open PGMaps Legal review
            </CitationSourceLink>
            {evidence.source.url?.endsWith(`?scenario=${PILOT_SCENARIO}`)
              ? '.'
              : ' and select the original case in the browser where it was saved.'}
          </p>
          <Button variant="outline" size="sm" onClick={download}>
            Download GIS evidence
          </Button>
        </div>
      )}
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      <p className="text-muted-foreground">
        <CitationSourceLink className="underline" href={CENSUS_LAYER.publisherUrl}>
          Statistics Canada, {MAPPED_AREA.name} ({MAPPED_AREA.id}), {CENSUS_LAYER.asOf}
        </CitationSourceLink>
        . Cartographic boundary for this pilot. Consult an authoritative parcel or legal boundary for applicable site
        decisions.
      </p>
      <p className="text-muted-foreground">{CENSUS_LAYER.attribution}</p>
    </section>
  )
}
