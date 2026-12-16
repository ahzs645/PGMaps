import { useMemo } from 'react'
import { Satellite, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ForestObservations, indexValue } from '@/components/ui/forest-observations'
import { pairedMeans } from '@/lib/forestry/sentinel'
import { downloadText } from '@/lib/download'
import { burnPair, recoveryPair, surveyPair, plotCSV, pairedStructure, modelEvidence } from './observations'
import type { Tile, Pair, Site, View } from './surveys'

const comparisons = [
  {
    value: 'burn',
    label: 'Burn',
    evidence: burnPair,
    views: [
      { flight: 0, surface: 'nbr', spectral: '2021-06-18' },
      { flight: 1, surface: 'dnbr' },
    ],
  },
  {
    value: 'recovery',
    label: 'Recovery',
    evidence: recoveryPair,
    views: [
      { flight: 1, surface: 'nbr', spectral: '2021-09-21' },
      { flight: 1, surface: 'recovery' },
    ],
  },
  {
    value: 'survey',
    label: 'LiDAR',
    evidence: surveyPair,
    views: [
      { flight: 1, surface: 'trees' },
      { flight: 1, surface: 'ndvi' },
    ],
  },
] satisfies { value: string; label: string; evidence: typeof burnPair; views: Pair }[]

export function ModelDates({ views, site }: { views: View[]; site: Site }) {
  const groups = new Set(
    views
      .filter((v) => v.surface === 'trees' || v.surface === 'landscape')
      .map((v) => {
        const evidence = modelEvidence(site, v)
        const label = v.surface === 'trees' ? (v.flight ? '2021 LiDAR' : '2018 LiDAR') : 'Landscape'
        if (!evidence) return label + ' · Baseline only'
        const dates = evidence.start.day + ' → ' + evidence.end.day
        if (v.surface === 'landscape') return label + ' · ' + dates
        const count = pairedMeans(evidence)?.count ?? 0
        return (
          label + ' · ' + dates + (count ? ' · ' + count + '/100 paired plots' : ' · No paired plots, baseline only')
        )
      }),
  )
  return (
    <>
      {[...groups].map((line) => (
        <p key={line}>{line}</p>
      ))}
    </>
  )
}

export function SentinelComparison({
  tile,
  compare,
  mode,
  setMode,
}: {
  tile: Tile
  compare: (views: Pair) => void
  mode: string
  setMode: (value: string) => void
}) {
  const choice = comparisons.find((c) => c.value === mode)!
  const pair = choice.evidence(tile.id)
  const stats = pairedMeans(pair)
  const cover = useMemo(() => (mode === 'survey' ? pairedStructure(tile) : undefined), [mode, tile])
  return (
    <SidebarSection
      title="Sentinel-2"
      subtitle="Copernicus L2A · 20 m plots"
      icon={Satellite}
      actions={
        <Button
          size="sm"
          variant="outline"
          aria-label="Download Sentinel and canopy plots"
          onClick={() => downloadText(plotCSV(tile), 'plumas-' + tile.id + '-sentinel.csv', 'text/csv')}
        >
          <Download /> CSV
        </Button>
      }
    >
      <div className="space-y-2 text-xs leading-relaxed">
        <SegmentedControl
          label="Observation interval"
          size="sm"
          value={mode}
          options={comparisons.map(({ label, value }) => ({ label, value }))}
          onChange={(v) => {
            if (v) setMode(v)
          }}
        />
        <ForestObservations pair={pair} />
        {mode === 'burn' && stats && (
          <p>dNBR {indexValue(stats.before.nbr - stats.after.nbr, true)} · pre-fire minus post-fire NBR</p>
        )}
        {mode === 'recovery' && stats && (
          <p>Positive NBR change can indicate recovery. Season and ground cover also affect it.</p>
        )}
        {cover && (
          <div className="border-y py-1.5 tabular-nums">
            <p className="mb-0.5 font-medium">November cover · {cover.count} paired plots</p>
            <p className="flex justify-between">
              LiDAR maxima above 5 m <span>{(cover.high * 100).toFixed(1)}%</span>
            </p>
            <p className="flex justify-between">
              Original crown footprints <span>{(cover.crowns * 100).toFixed(1)}%</span>
            </p>
            <p className="flex justify-between">
              Fitted crown footprints <span>{(cover.fitted * 100).toFixed(1)}%</span>
            </p>
            <p className="flex justify-between">
              Asymmetric footprints <span>{(cover.asymmetric * 100).toFixed(1)}%</span>
            </p>
            <p className="text-muted-foreground">Footprints precede any simulated losses.</p>
          </div>
        )}
        {mode === 'survey' && (
          <p>June to November 2021 drives the later survey scenario. The 2018 flight keeps baseline risk.</p>
        )}
        <Button size="sm" variant="outline" className="w-full" onClick={() => compare(choice.views)}>
          {mode === 'survey'
            ? 'Compare trees with NDVI'
            : mode === 'burn'
              ? 'Compare NBR with dNBR'
              : 'Compare NBR with recovery'}
        </Button>
        <p className="text-muted-foreground">
          NDVI tracks greenness. NDMI reflects moisture. NBR responds to burning and regrowth. These signals cannot
          establish tree death or burn severity on their own.
        </p>
        <details>
          <summary className="cursor-pointer font-medium">Coverage and sources</summary>
          <p>
            Each plot needs 80% clear land on both dates. The CSV pairs all six scenes with LiDAR cover above 5 m and
            original and fitted crown footprints.
          </p>
          {[pair.start, pair.end].map((scene) => (
            <a
              key={scene.item}
              className="block text-primary underline"
              href={
                'https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a/items/' + scene.item
              }
              target="_blank"
              rel="noreferrer"
            >
              Sentinel-2 · {scene.day}
            </a>
          ))}
        </details>
      </div>
    </SidebarSection>
  )
}
