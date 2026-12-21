import { useEffect } from 'react'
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
  useEffect(() => {
    const before = document.title
    document.title = title + ' · PG Maps'
    return () => {
      document.title = before
    }
  }, [title])
  const working = e.locked && !e.busy
  const sidebar = (
    <MapSidebarShell
      title={title}
      subtitle="BC Albers · Local planning project"
      icon={TreePine}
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
      desktopSidebarWidth={390}
      mobilePeekTitle={title}
      mobilePeekSubtitle={
        e.drawing ? e.points.length + ' points · Open to finish' : (e.block?.id ?? 'Draw or import a block')
      }
    >
      <EditorMap {...e.mapProps} />
    </MapSectionLayout>
  )
}
