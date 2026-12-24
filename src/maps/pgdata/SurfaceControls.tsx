import { LegendSections } from '@/components/ui/legend-sections'
import { heatLegend } from '@/lib/mapApps/thematicLegends'
import type { MiscLayerId } from './canue/types'
import { useMemo } from 'react'
import { AppSelect } from '@/components/ui/select'
import { SidebarSection, ToggleChip } from '@/components/ui/map-panels'
import { MapHandoffNote, MapRasterHandoff, useMapLayerHandoff } from '@/components/ui/map-raster-handoff'
import {
  SURFACE_CREDIT,
  SURFACE_ID,
  SURFACE_NOTE,
  SURFACE_OPACITIES,
  surfaceDates,
  surfaceOptions,
  surfaceLayer,
  surfacePeriod,
  type SurfaceChoice,
} from './surfaceTemperature'

export function SurfaceControls({ choice, change }: { choice: SurfaceChoice; change: (v: SurfaceChoice) => void }) {
  const dates = useMemo(() => surfaceDates(), [])
  const { year, years, periods, inYear } = useMemo(() => surfaceOptions(choice.date, dates), [choice.date, dates])
  return (
    <SidebarSection title="Satellite temperature">
      <ToggleChip active={choice.enabled} onClick={() => change({ ...choice, enabled: !choice.enabled })}>
        Daytime surface temperature
      </ToggleChip>
      {choice.enabled && (
        <div className="mt-3 space-y-2">
          <label className="block text-xs font-medium">
            Year
            <AppSelect
              className="mt-1"
              value={year}
              options={years}
              onValueChange={(y) => change({ ...choice, date: inYear(y) })}
            />
          </label>
          <label className="block text-xs font-medium">
            Warm-season period
            <AppSelect
              className="mt-1"
              value={choice.date}
              options={periods}
              onValueChange={(date) => change({ ...choice, date })}
            />
          </label>
          <label className="block text-xs font-medium">
            Opacity
            <AppSelect
              className="mt-1"
              value={String(choice.opacity)}
              options={SURFACE_OPACITIES.map((p) => ({ label: p + '%', value: String(p) }))}
              onValueChange={(n) => change({ ...choice, opacity: Number(n) })}
            />
          </label>
          <p className="text-xs text-muted-foreground">{SURFACE_NOTE}</p>
          <p className="text-xs text-muted-foreground">{SURFACE_CREDIT}</p>
        </div>
      )}
    </SidebarSection>
  )
}

export function useSurfaceLayer(active: boolean, { date, enabled }: SurfaceChoice) {
  return useMapLayerHandoff(SURFACE_ID, active && enabled ? { key: date, value: date } : null)
}

export function SurfaceLayer({ handoff, opacity }: { handoff: ReturnType<typeof useSurfaceLayer>; opacity: number }) {
  return (
    <>
      <MapRasterHandoff
        handoff={handoff}
        opacity={opacity / 100}
        layer={(value) => ({ ...surfaceLayer(value), layerOrder: -10 })}
      />
      <MapHandoffNote handoff={handoff}>
        Loading surface temperature. The previous period is still visible.
      </MapHandoffNote>
    </>
  )
}

export function surfaceKeyGroups(shown: string | null) {
  return heatLegend(!!shown).sections.map((section) => section.title)
}

export function SurfaceKey({
  shown,
  activeLayers,
  toggleLayer,
  grouped,
}: {
  grouped: boolean
  shown: string | null
  activeLayers: MiscLayerId[]
  toggleLayer(layer: MiscLayerId): void
}) {
  return (
    <div className="w-full space-y-2 text-xs text-muted-foreground">
      <LegendSections
        sections={heatLegend(!!shown).sections}
        grouped={grouped}
        active={({ layer }) => !layer || activeLayers.includes(layer as MiscLayerId)}
        toggle={({ layer }) => toggleLayer(layer as MiscLayerId)}
      />
      {shown && <span className="block">{'Surface · ' + surfacePeriod(shown)}</span>}
    </div>
  )
}
