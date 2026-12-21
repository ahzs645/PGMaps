import { ArrowLeft, DoorOpen, Download, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useIsMobile } from '@/hooks/useIsMobile'
import { downloadBlob } from '@/lib/download'
import { distanceText } from './walking'
import { entranceSurvey, maxEntranceGap, type Entrance } from './entrances'

export function EntrancePanel({
  rows,
  selected,
  excluded,
  select,
  toggle,
  inside,
  close,
}: {
  rows: Entrance[]
  selected: Entrance
  excluded: ReadonlySet<string>
  select: (row: Entrance) => void
  toggle: (row: Entrance) => void
  inside: () => void
  close: () => void
}) {
  const mobile = useIsMobile()
  const e = selected
  return (
    <>
      <SidebarSection
        title="Entrance review"
        icon={DoorOpen}
        className="space-y-2"
        actions={
          <Button size="xs" variant="outline" onClick={close}>
            <ArrowLeft /> Back to campus
          </Button>
        }
      >
        {!mobile && (
          <p className="text-xs leading-5 text-muted-foreground">
            Select an entrance to compare the indoor stop and trail. All {rows.length} links are estimates for walking.
          </p>
        )}
        <div
          className={mobile ? 'grid max-h-40 grid-cols-2 gap-1 overflow-y-auto' : 'max-h-72 space-y-1 overflow-y-auto'}
        >
          {rows.map((row) => {
            const title = row.room + ' · Floor ' + row.floor + ' · ' + row.trail
            const distance = excluded.has(row.room) ? 'Excluded' : distanceText(row.gap)
            return (
              <ResultRow
                key={row.room}
                aria-label={title + ' · ' + row.building + ' · ' + distance}
                title={mobile ? row.room : title}
                subtitle={mobile ? row.trail + ' · ' + distance : row.building}
                accent="orange"
                selected={e === row}
                trailing={mobile ? undefined : distance}
                onClick={() => select(row)}
              />
            )
          })}
        </div>
      </SidebarSection>
      <SidebarSection title={e.room + ' · ' + e.building} icon={MapPin} className="space-y-2">
        <ToggleRow
          label={'Exclude ' + e.room + ' from routes'}
          active={excluded.has(e.room)}
          onClick={() => toggle(e)}
        />
        <div className="text-sm">
          {e.role}
          {e.indoorDoor ? ' · Indoor door ' + e.indoorDoor : ''}
        </div>
        <div className="text-xs leading-5 text-muted-foreground">
          <div>
            Model level {e.level} · {e.height.toFixed(1)} m above model zero
          </div>
          <div>
            Trail {e.trail} · {e.target} · {distanceText(e.gap)} approach
          </div>
          {e.terrainM !== undefined && (
            <div>LiDAR ground at trail ≈ {e.terrainM.toFixed(1)} m CGVD2013 · May be interpolated under cover.</div>
          )}
          {e.floorM !== undefined && (
            <div>
              Floor {e.floor} here ≈ {e.floorM.toFixed(1)} m{e.levelAgrees && ' · Agrees with the ground outside'}
            </div>
          )}
        </div>
        {e.levelAgrees === false && (
          <InlineAlert tone="warning" title="The ground and floor differ">
            The ground outside is about {Math.abs(e.aboveFloor!).toFixed(1)} m {e.aboveFloor! > 0 ? 'above' : 'below'}{' '}
            Floor {e.floor}. Look for stairs here, or a door on another floor.
          </InlineAlert>
        )}
        <InlineAlert tone="warning" title={e.gap > maxEntranceGap ? 'Too far to use' : 'Not surveyed'}>
          The trail point is {e.location}. {e.review} Door elevation, public access and step-free passage are unknown.
        </InlineAlert>
        <Button size="sm" variant="outline" onClick={inside}>
          <DoorOpen /> Inspect {e.room} indoors
        </Button>
        <p className="text-xs text-muted-foreground">Route links retain the exclusions used to calculate the trip.</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const data = new Blob([JSON.stringify(entranceSurvey(rows), null, 2)], { type: 'application/geo+json' })
            downloadBlob(data, 'UNBC-entrance-review.geojson')
          }}
        >
          <Download /> Field checklist · GeoJSON
        </Button>
      </SidebarSection>
    </>
  )
}
