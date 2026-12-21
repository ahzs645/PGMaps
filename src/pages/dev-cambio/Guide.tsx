import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { DialogShell } from '@/components/ui/dialog-shell'
import { ExternalLink } from '@/components/ui/text-button'
import { Button } from '@/components/ui/button'
import { REPORT, RFC, STREAMS } from './sources'

export function Guide() {
  const [open, setOpen] = useState(false)
  return (
    <DialogShell
      open={open}
      onOpenChange={setOpen}
      title="Reading the stream map"
      size="md"
      eyebrow="Field guide"
      bodyClassName="space-y-4 text-sm leading-relaxed"
      trigger={
        <Button title="Field guide and sources" aria-label="Field guide and sources" variant="outline" size="icon-sm">
          <BookOpen className="size-4" />
        </Button>
      }
    >
      <section className="space-y-1">
        <h3 className="font-semibold">Start at a confluence</h3>
        <p>
          Near Marguerite, compare Tingley Creek and the Fraser River. Click a line to see the slope, elevation profile
          and upstream drainage area. Arrows follow mapped flow. A larger Strahler order indicates a more branched
          upstream network. When two equal orders meet, the order increases by one.
        </p>
        <p>
          Choose Find upstream boundary to check the downstream end of a segment. At a route mouth the lookup is up to 1
          cm inside the reach. An area estimate can exist even when the service has no outline for that outlet.
          Estimates include whole watershed units, so the two areas can differ.
        </p>
      </section>
      <section className="space-y-1">
        <h3 className="font-semibold">Read a gauge in context</h3>
        <p>
          Search for 08MC018 to inspect the Fraser River gauge near Marguerite. Water level is relative to the station
          datum. Discharge is the volume flowing past the gauge each second. A reading only describes that station.
        </p>
        <p>
          The B.C. River Forecast Centre compares flows to annual peaks. A 5-year threshold has roughly a 20% chance of
          being equalled or exceeded in any given year. Grey includes missing data and stations without a return period.
          Check the update time and original hydrograph.
        </p>
      </section>
      <section className="space-y-1">
        <h3 className="font-semibold">What the sources cover</h3>
        <p>
          Cambio Communities used the National Hydro Network processed by BGC River Network Tools. This independent map
          uses B.C. Freshwater Atlas segments enriched by fwapg and Water Survey of Canada observations via the River
          Forecast Centre. IDs, metrics and classifications can differ. Use for exploration only. Flood extents,
          property risk and warnings require separate sources.
        </p>
        <div className="flex flex-wrap gap-3">
          <ExternalLink href={REPORT}>Cariboo report · Fig. A-4</ExternalLink>
          <ExternalLink href={STREAMS + '.html'}>Hillcrest / fwapg</ExternalLink>
          <ExternalLink href={RFC}>Gauge data</ExternalLink>
          <ExternalLink href="https://catalogue.data.gov.bc.ca/dataset/freshwater-atlas-stream-network">
            Freshwater Atlas
          </ExternalLink>
        </div>
        <p className="text-xs text-muted-foreground">
          Contains information licensed under the Open Government Licence – British Columbia. Water Survey of Canada
          observations are provisional.
        </p>
      </section>
      <section className="space-y-1">
        <h3 className="font-semibold">Use another region</h3>
        <p>
          Save GeoJSON for a template. Open a WGS84 FeatureCollection with a unique <code>id</code> per layer and
          optional <code>name</code>. Use LineStrings directed downstream with optional elevation in metres and numeric{' '}
          <code>order</code>, <code>lengthM</code>, <code>gradientPct</code> and <code>upstreamKm2</code>. For Points
          use <code>levelM</code>, <code>dischargeM3s</code>, <code>returnPeriod</code> (e.g. 2-5Y) and ISO{' '}
          <code>updatedAt</code>.
        </p>
        <p>
          Files stay in the browser and replace both feeds until you switch back. Background tiles still load for the
          area in view.
        </p>
      </section>
    </DialogShell>
  )
}
