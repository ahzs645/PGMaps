import { KeyValueRows } from '@/components/ui/map-panels'
import { Section } from '../DisplayControls'
import { LICENSE } from '../overview/related/surveys'
import type { Cloud } from '../cloud'
import { num } from '../viewState'
import { productId } from './sourceExport'
import type { SourceVoxelSummary } from './sourceGrid'

export function SourceGridInfo({ cloud, summary }: { cloud: Cloud; summary: SourceVoxelSummary }) {
  const {
    point_accounting: p,
    domain_cells: d,
    grid,
    band_count,
    voxel_size_m: [size],
  } = summary
  const id = productId(cloud)
  return (
    <Section title="Source accounting">
      <p>
        {num(grid.width)} × {num(grid.height)} columns · {num(band_count)} height bands
      </p>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {num(size, 3)} m cubes above the digital terrain model (DTM). Counts come from the full processing run. Sample
        filters apply only in the sample view.
      </p>
      <KeyValueRows
        rows={[
          { label: 'Points read', value: num(p.read) },
          { label: 'Points included', value: num(p.included) },
          { label: 'Occupied voxels', value: num(summary.occupied_voxels) },
        ]}
      />
      <details>
        <summary className="cursor-pointer font-medium text-teal-800 dark:text-teal-300">
          Exclusions and grid reference
        </summary>
        <div className="mt-2 space-y-2 text-[11px] leading-relaxed">
          <KeyValueRows
            rows={[
              { label: 'Outside domain', value: num(p.excluded_domain) },
              { label: 'Below DTM', value: num(p.negative_height) },
              { label: 'Invalid DTM', value: num(p.invalid_dtm) },
              { label: 'Nonfinite points', value: num(p.nonfinite) },
              { label: 'Noise mask applied', value: summary.noise_mask_applied_to_counts ? 'Yes' : 'No' },
              { label: 'Valid XY cells', value: num(d.valid) },
              cloud.voxels?.occupiedColumns !== undefined && {
                label: 'XY cells with hits',
                value: num(cloud.voxels.occupiedColumns),
              },
              { label: 'Excluded XY cells', value: num(d.excluded) },
              { label: 'Invalid DTM cells', value: num(d.invalid_dtm) },
            ]}
          />
          <p>
            EPSG:{cloud.crs}. North-west corner at {num(grid.transform[0], 3)} m east, {num(grid.transform[3], 3)} m
            north. Rows run south. Height bands include their lower edge.
          </p>
          <p>Inspection numbers start at 1. CSV column, row and band indices start at 0.</p>
        </div>
      </details>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Only occupied cells are supplied. Gaps may reflect filters, excluded areas or no recorded points. No validity
        mask is available to assign zeros.
      </p>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        <a className="underline" href={'https://doi.org/' + cloud.source} target="_blank" rel="noreferrer">
          Liam A.K. Irwin
        </a>{' '}
        ·{' '}
        <a className="underline" href={LICENSE} target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>{' '}
        ·{' '}
        <a className="underline" href={'https://3dtrees.earth/datasets/' + id} target="_blank" rel="noreferrer">
          3Dtrees.earth #{id}
        </a>{' '}
        · Count grid repacked for PGMaps.
      </p>
    </Section>
  )
}
