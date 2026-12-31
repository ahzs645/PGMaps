import { EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { TreePine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { surveyCrowns } from '@/lib/forestry/crowns'
import { flights, type Pair, type Tile } from './surveys'

const percent = (n: number | null) => (n === null ? '—' : (100 * n).toFixed(1) + '%')

export function CrownComparison({ tile, pair, compare }: { tile: Tile; pair: Pair; compare: (views: Pair) => void }) {
  const flight = pair[0].flight
  const { original, fitted, asymmetric } = surveyCrowns(tile.scans[flight])
  const { valid, high } = original.stats
  const models = [original, fitted, asymmetric]
  const shaped = pair.some((v) => v.crowns === 'asymmetric')
  const show = (surface: 'trees' | 'fit') => {
    const [a, b] = pair.map((v) => v.crowns ?? 'fitted')
    const distinct = a !== b
    compare([
      { surface, flight, crowns: distinct ? a : shaped ? 'fitted' : 'original' },
      { surface, flight, crowns: distinct ? b : shaped ? 'asymmetric' : 'fitted' },
    ])
  }
  return (
    <SidebarSection title="Crown fit" subtitle={flights[flight].label + ' · 1 m grid'} icon={TreePine}>
      <div className="space-y-2 text-xs leading-relaxed">
        <p>
          LiDAR above 5 m covers <strong>{percent(valid ? high / valid : null)}</strong> of the surveyed area.
        </p>
        <TableFrame>
          <EngineeringTable compact className="w-full text-right tabular-nums" aria-label="Crown footprint comparison">
            <thead>
              <tr>
                <th className="text-left text-muted-foreground font-normal">Before simulation</th>
                <th>Original</th>
                <th>Fitted</th>
                <th>Asym.</th>
              </tr>
            </thead>
            <tbody>
              {[
                ['Candidate crowns', ...models.map((m) => m.trees.length)],
                ['Crown cover', ...models.map((m) => percent(m.stats.cover))],
                ['Canopy captured', ...models.map((m) => percent(m.stats.recall))],
                ['Area supported', ...models.map((m) => percent(m.stats.precision))],
                ['Overlap (IoU)', ...models.map((m) => percent(m.stats.iou))],
              ].map(([name, old, next, shaped]) => (
                <tr key={name} className="border-t">
                  <th className="text-left font-normal py-1">{name}</th>
                  <td>{old}</td>
                  <td>{next}</td>
                  <td className="font-medium">{shaped}</td>
                </tr>
              ))}
            </tbody>
          </EngineeringTable>
        </TableFrame>
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="outline" onClick={() => show('trees')}>
            Compare crowns
          </Button>
          <Button size="sm" variant="outline" onClick={() => show('fit')}>
            Map gaps
          </Button>
        </div>
        {shaped && (
          <p className="text-muted-foreground">
            Select a crown in 2D to compare its outline with the dashed circle. Use Stand here to see estimated
            branches. SmartImposter uses an equivalent width in the distance.
          </p>
        )}
        <details>
          <summary className="cursor-pointer font-medium">How to read the fit</summary>
          <p className="text-muted-foreground">
            Fitted crowns add smaller peaks and estimate a circular width. Asymmetric crowns keep those peaks and fit
            eight radii per tree. Capture measures the share of tall cells inside crowns. Support measures the share of
            crown area over tall cells. Overlap divides their intersection by their union. This checks footprints
            against the same survey used for fitting. Individual stems remain unverified.
          </p>
        </details>
      </div>
    </SidebarSection>
  )
}
