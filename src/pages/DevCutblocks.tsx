import { useMemo } from 'react'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { locationOf } from './dev-cutblock/projection'
import { ha, type Block } from './dev-cutblock/model'
import { ScanLine, TreePine } from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { MapSidebarShell } from '@/components/ui/map-panels'
import { TabBar } from '@/components/ui/tab-bar'
import { EditorMap } from './dev-cutblock/EditorMap'
import { useEditor, type Step } from './dev-cutblock/useEditor'
import { Blocks, Checks, ProjectPanel, Review, Units, Work } from './dev-cutblock/Panels'

export default function DevCutblocks({ initial = 'blocks' }: { initial?: Step }) {
  const e = useEditor(initial)
  const title = e.step === 'units' ? 'Standards unit builder' : 'Cutblock editor'
  useDocumentTitle(title + ' · PGMaps')
  const sources = useMemo(
    () => [
      defineTableSource<Block>({
        id: 'cutblocks',
        label: 'Cutblocks',
        color: '#047857',
        shape: 'fill',
        rows: e.visible.blocks.filter((b) => b.geometry),
        columns: [
          textColumn<Block>('id', 'Block', (b) => b.id),
          numberColumn<Block>('gross', 'Gross (ha)', (b) => ha(b.geometry)),
          numberColumn<Block>('units', 'Units', (b) => b.units.length),
          textColumn<Block>('source', 'Source', (b) => b.source),
        ],
        getRowId: (b) => b.id,
        getRowCenter: (b) => {
          if (!b.geometry) return null
          const { LATITUDE, LONGITUDE } = locationOf(b.geometry)
          return [LONGITUDE, LATITUDE]
        },
      }),
    ],
    [e.visible.blocks],
  )
  const table = useMapTable({
    sources,
    selectedRowId: e.visible.active,
    onSelectRow: (row: Block) => {
      if (!e.locked) e.select(row.id)
    },
    flyOnSelect: false,
  })
  const working = e.locked && !e.busy
  const sidebar = (
    <MapSidebarShell
      title={title}
      subtitle="BC Albers · Local planning project"
      icon={TreePine}
      back={<ForestryBackLink />}
      density="compact"
      className={MAP_SIDEBAR_CLASS}
    >
      <ProjectPanel e={e} />
      {!e.locked && (
        <TabBar<Step>
          label="Editing workspace"
          idPrefix="cutblock"
          stretch
          value={e.step}
          onChange={e.setStep}
          options={[
            { value: 'blocks', label: 'Blocks' },
            { value: 'units', label: 'Units' },
            { value: 'review', label: 'Review', badge: e.problems.issues.length || undefined },
          ]}
        />
      )}
      {working ? (
        <>
          <Work e={e} />
          {e.preview && <Checks e={e} />}
        </>
      ) : (
        !e.busy && (
          <div role="tabpanel" id={'cutblock-panel-' + e.step} aria-labelledby={'cutblock-tab-' + e.step}>
            {e.step === 'review' ? (
              <Review e={e} />
            ) : (
              <>
                {(e.problems.issues.length > 0 || e.problems.failed) && <Checks e={e} />}
                {e.step === 'blocks' ? <Blocks e={e} /> : <Units e={e} />}
              </>
            )}
          </div>
        )
      )}
      <p className="flex gap-2 px-4 py-3 text-xs leading-5 text-muted-foreground">
        <ScanLine className="mt-0.5 size-4 shrink-0" />
        Planning checks use your loaded layers. Verify road widths, classifications and boundaries before submission.
      </p>
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      sidebar={sidebar}
      table={table}
      desktopSidebarWidth={390}
      mobilePeekTitle={title}
      mobilePeekSubtitle={
        e.drawing ? e.points.length + ' points · Open to finish' : (e.block?.id ?? 'Draw or import a block')
      }
    >
      <EditorMap {...e.mapProps} table={table} />
    </MapSectionLayout>
  )
}
