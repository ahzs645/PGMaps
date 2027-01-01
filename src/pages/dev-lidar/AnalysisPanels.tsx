import { Download } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { ShareBars } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { formatNumber } from '@/lib/format'
import type { AnalysisSummary, RasterKey } from './types'
import { LIDAR_BC_SAMPLE_LAZ } from '@/lib/lidar/bcLidarIndex'
import { publishedSurvey } from './survey'
import { GroundConfidence, SurveyPanel } from './SurveyPanel'

export function LidarResults({
  summary,
  analysisBase,
  selectRaster,
}: {
  summary: AnalysisSummary
  analysisBase: string
  selectRaster: (key: RasterKey) => void
}) {
  const survey = publishedSurvey(summary)
  return (
    <>
      <SidebarSection title="Tile results" subtitle="BC 093G086 · unvalidated candidates">
        <StatGroup
          variant="tiles"
          size="sm"
          columns={2}
          items={[
            {
              label: 'Observed footprint',
              value: `${summary.observed_area_ha.toFixed(1)} ha`,
              note: formatNumber(summary.source_points) + ' source points',
            },
            {
              label: 'Elevated-return cover',
              value: `${summary.elevated_first_return_cover_percent.toFixed(1)}%`,
              note: 'Returns >2 m; includes structures',
            },
            {
              label: 'Median elevated height',
              value: `${summary.elevated_surface_height_stats_m.median.toFixed(1)} m`,
              note: 'Cells >2 m; roof candidates excluded',
            },
            {
              label: 'Crown candidates',
              value: formatNumber(summary.tree_candidate_count),
              note: 'Local maxima + watershed',
            },
            {
              label: 'Roof-like patches',
              value: formatNumber(summary.building_candidate_count),
              note: 'Planar patches; not building count',
            },
            {
              label: 'Usable heights',
              value: `${summary.ground_supported_percent.toFixed(2)}%`,
              note: 'Height estimates with terrain support',
            },
          ]}
        />
      </SidebarSection>
      <GroundConfidence summary={summary} survey={survey} selectRaster={selectRaster} />
      <SurveyPanel survey={survey} />
      <SidebarSection title="Processed surfaces" subtitle="Select a preview to show it on the map.">
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['height', 'Height above ground'],
              ['terrain', 'Ground terrain'],
              ['slope', 'GeoLibre slope'],
              ['crowns', 'Crown regions'],
            ] as const
          ).map(([key, title]) => (
            <button
              type="button"
              key={key}
              onClick={() => selectRaster(key)}
              className="overflow-hidden rounded-lg border text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img
                src={new URL(summary.rasters[key].file, analysisBase).href}
                alt={`${title} computed from the supplied LiDAR tile`}
                className="h-20 w-full bg-slate-950 object-contain"
                loading="lazy"
              />
              <span className="block p-2 text-2xs font-medium">{title}</span>
            </button>
          ))}
        </div>
      </SidebarSection>
      <SidebarSection title="Return-height profile" subtitle="Share of valid returns; not biomass or fuel load.">
        <ShareBars
          className="text-3xs"
          items={summary.return_height_profile.counts.map((count, i, counts) => ({
            key: String(i),
            label: `${summary.return_height_profile.bins_m[i]} m`,
            values: [(count / counts.reduce((a, b) => a + b, 0)) * 100],
          }))}
          series={[{ className: 'bg-emerald-600' }]}
        />
      </SidebarSection>
    </>
  )
}

export function LidarMethods({ summary }: { summary: AnalysisSummary }) {
  return (
    <>
      <SidebarSection title="How to use these views">
        <div className="space-y-3 text-xs leading-5 text-muted-foreground">
          <p>
            <strong className="text-foreground">Canopy review:</strong> compare height and crown candidates with
            imagery; use the eye button to reveal individual crowns. Missed understory and merged or split crowns
            require validation.
          </p>
          <p>
            <strong className="text-foreground">Roof review:</strong> compare planar patches with imagery edges, then
            inspect the original 3D points. A roof may have several patches; a tall object is not automatically a
            building.
          </p>
          <p>
            <strong className="text-foreground">Terrain quality:</strong> inspect ground-support distance before using
            normalized heights in sparsely supported areas.
          </p>
          <p>
            Vector roads and OSM building footprints provide orientation. Imagery provides visual evidence at a
            different date. Neither independently establishes tree counts, species or height accuracy.
          </p>
        </div>
        <div className="mt-3 flex flex-col items-start gap-2">
          <ExternalLink href="https://r-lidar.github.io/lidRbook/itd.html">
            lidR: detection, segmentation and parameter sensitivity
          </ExternalLink>
          <ExternalLink href="https://r-lidar.github.io/lidRbook/dsm.html">lidR: canopy-height models</ExternalLink>
          <ExternalLink href="https://openfreemap.org/quick_start/">OpenFreeMap vector context</ExternalLink>
        </div>
      </SidebarSection>
      <SidebarSection title="Forestry structure lab">
        <p className="text-xs leading-5 text-muted-foreground">
          Analyze offers vertical layers from 82.6 million accepted original returns, 5 m canopy-surface texture, and
          10/20/30 m edge/interior proxies. Compare plot fingerprints, inspect original 3D points and export field-check
          locations. These describe observed structure, not species, biomass, forest health or habitat quality.
        </p>
        <ExternalLink
          className="mt-3"
          href="https://github.com/ahzs645/PGMaps/blob/main/docs/research/lidar-forestry-explorer.md"
        >
          Forestry findings and methods
        </ExternalLink>
      </SidebarSection>
      <SidebarSection title="Additional workflows · available now">
        <div className="space-y-3 text-xs leading-5 text-muted-foreground">
          <p>
            <strong className="text-foreground">Analyze:</strong> select canopy openings at 2/5 m, 25/50 m plot
            statistics, elevated-surface proximity to roof patches, or actual Roofer LoD2.2 meshes. Each workflow resets
            the map context and unrelated overlays. Download filtered GeoJSON and the complete model products.
          </p>
          <p>
            <strong className="text-foreground">Building models:</strong> Roofer 1.0.0 reconstructed all 178 unverified
            input patches from original point crops, producing 392 roof surfaces. Select a model, compare original
            points, and keep browser-local review notes with import/export. Successful fitting and closed-edge topology
            do not validate a building or footprint.
          </p>
          <p>
            <strong className="text-foreground">Forestry:</strong> enclosed-opening screening needs a reviewed forest
            mask to become a forest-gap inventory. Plot height statistics use source-grid surface cells, not return
            distributions or field inventory. Proximity measures horizontal distance to elevated cells outside a 2 m
            roof exclusion buffer, not engineering clearance.
          </p>
          <p>
            <strong className="text-foreground">Roofs:</strong> the separate Roofs tab retains patch profiles and
            whole-patch plane diagnostics. Solar yield, drainage, structural capacity, species and biomass remain
            outside these measurements.
          </p>
        </div>
        <div className="mt-3 flex flex-col items-start gap-2">
          <ExternalLink href="https://innovation.3dbag.nl/roofer/">
            Roofer: building reconstruction from points + roofprints
          </ExternalLink>
          <ExternalLink href="https://r-lidar.github.io/lidRbook/metrics.html">
            lidR: plot, pixel, crown and voxel metrics
          </ExternalLink>
          <ExternalLink href="https://lidar.pages-forge.inrae.fr/lidaRtRee/articles/forest.structure.metrics.html">
            INRAE: forest structure, gaps and edges
          </ExternalLink>
        </div>
      </SidebarSection>
      <SidebarSection title="Processing methods">
        <div className="space-y-3 text-xs leading-5 text-muted-foreground">
          <p>
            <strong className="text-foreground">Full tile:</strong> noise/overlap-class exclusion; 1 m ground and
            surface grids; bounded ground TIN filling; height above ground; local maxima and watershed crowns; planar,
            single-return roof screening.
          </p>
          <p>
            <strong className="text-foreground">Actual GeoLibre engine:</strong>{' '}
            {summary.geolibre?.tools.join(', ') || 'See downloadable execution record'}. {summary.geolibre?.tree_scope}
          </p>
          <p>
            Minimum crown separation changes detection:{' '}
            {summary.tree_detection_sensitivity
              .map((s) => `${s.minimum_separation_m} m → ${formatNumber(s.local_maxima)} peaks`)
              .join('; ')}
            . These are algorithm outputs, not confidence intervals or verified tree totals.
          </p>
          <p>
            The source contains ground and unclassified points, with no vegetation or building labels. Height above
            ground is a canopy-height proxy; structures remain.
          </p>
          <p>
            Overview images use a resampled 3 m grid. Source downloads retain the 1 m UTM grid. The flat map shifts
            points to a viewing origin. On 3D terrain the points use their source elevations.
          </p>
        </div>
      </SidebarSection>
      <SidebarSection title="Interpretation & limits">
        <ul className="list-disc space-y-2 pl-4 text-xs leading-5 text-muted-foreground">
          {summary.limitations.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </SidebarSection>
    </>
  )
}

export function LidarDownloads({ summary, analysisBase }: { summary: AnalysisSummary; analysisBase: string }) {
  return (
    <>
      <SidebarSection title="Download products" subtitle="Source-grid rasters, candidates and execution records.">
        <div className="space-y-2">
          {summary.downloads.map((download) => (
            <a
              key={download.file}
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-full justify-start text-xs')}
              href={new URL(download.file, analysisBase).href}
              download
            >
              <Download className="size-3.5 shrink-0" />
              {download.label}
            </a>
          ))}
        </div>
      </SidebarSection>
      <SidebarSection title="Source & maintenance">
        <p className="mb-3 text-xs leading-5 text-muted-foreground">
          The versioned processing pipeline generates the products consumed by this viewer. Heavy analysis runs outside
          page load.
        </p>
        <div className="flex flex-col items-start gap-2">
          {[
            ['Original LAZ from LidarBC', LIDAR_BC_SAMPLE_LAZ],
            ['GeoLibre', 'https://github.com/opengeos/GeoLibre'],
            ['LiDAR rendering component', 'https://github.com/opengeos/maplibre-gl-lidar'],
            ['Processing engine', 'https://github.com/opengeos/geolibre-rust'],
            ['RustGIS companion', 'https://github.com/opengeos/RustGIS'],
            ['PGMaps source · PR #37', 'https://github.com/ahzs645/PGMaps/pull/37'],
          ].map(([label, href]) => (
            <ExternalLink key={href} href={href}>
              {label}
            </ExternalLink>
          ))}
        </div>
      </SidebarSection>
    </>
  )
}
