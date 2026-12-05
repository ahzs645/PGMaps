import { Badge } from '@/components/ui/badge'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { catalogueEntry } from '@/lib/forestry/blockSheet/symbolCatalogue'
import { mismatchSymbol, SYMBOL_MISMATCHES, usesMapValue } from '@/lib/forestry/blockSheet/symbolMismatches'
import { SymbolSample } from './SymbolSheet'

const SAMPLE = { width: 120, height: 48, zoom: 3 }

/** Where the reference legends and maps disagreed: both renderings, and what PGMaps draws. */
export function MismatchPanel() {
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        The reference sheets' legends drew these features differently from their maps. PGMaps uses the map's value and
        draws its legend from that same symbol, so its own map and legend cannot disagree. Samples are three times print
        size.
      </p>
      <TableFrame className="bg-card">
        <EngineeringTable variant="text" className="min-w-[720px]">
          <thead className="text-2xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <ColumnHeader label="Feature" />
              <ColumnHeader label="Reference legend" />
              <ColumnHeader label="Reference map" />
              <ColumnHeader label="PGMaps draws" />
            </tr>
          </thead>
          <tbody>
            {SYMBOL_MISMATCHES.map((mismatch) => {
              const used = mismatchSymbol(mismatch)
              const matchesMap = usesMapValue(mismatch)
              return (
                <tr key={mismatch.id} className="align-top" data-testid="symbol-mismatch">
                  <td className="font-medium">{mismatch.feature}</td>
                  <td>
                    <SymbolSample symbol={mismatch.legend} background={mismatch.background} {...SAMPLE} />
                    <div className="mt-1 font-mono text-2xs text-muted-foreground">{mismatch.legendSpec}</div>
                  </td>
                  <td>
                    <SymbolSample symbol={mismatch.map} background={mismatch.background} {...SAMPLE} />
                    <div className="mt-1 font-mono text-2xs text-muted-foreground">{mismatch.mapSpec}</div>
                  </td>
                  <td>
                    <SymbolSample symbol={used} background={mismatch.background} {...SAMPLE} />
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <code className="text-3xs text-muted-foreground">{catalogueEntry(mismatch.uses).id}</code>
                      <Badge tone={matchesMap ? 'success' : 'danger'} size="xs">
                        {matchesMap ? 'Map value' : 'Differs from the map'}
                      </Badge>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </EngineeringTable>
      </TableFrame>
    </div>
  )
}
