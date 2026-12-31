import { ChevronRight, LayoutPanelTop, LocateFixed, Palette, Paintbrush, Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { DateTime, Hint, Layers, ContextStats, LocationButton, StyleButton, Radius, Range, Section } from './Fields'
import { QuickStyles } from './StyleTiles'
import { offsetText } from './sun'
import { panels, type Diagram, type Panel } from './useDiagram'
import { Studio } from './Studio'

function Express({ d }: { d: Diagram }) {
  const { p } = d
  return (
    <>
      <Section
        title="Site"
        after={
          <Button variant="ghost" size="xs" onClick={() => d.panelAt('site')}>
            <LocateFixed /> Location
          </Button>
        }
      >
        <LocationButton d={d} />
        <Radius d={d} />
        <ContextStats d={d} />
        {d.source.data.note && <Hint>{d.source.data.note}</Hint>}
      </Section>
      <Section
        title="Daylight"
        after={
          <Button variant="ghost" size="xs" onClick={() => d.panelAt('sun')}>
            {offsetText(d.day.offsetAt(d.sun.moment))} <ChevronRight />
          </Button>
        }
      >
        <DateTime d={d} />
        <Layers d={d} keys={['sun', 'wind']} />
      </Section>
      <Section title="Diagram styles" after={<StyleButton d={d} />}>
        <QuickStyles d={d} />
      </Section>
      <Section
        title="Context"
        after={
          <Button size="xs" variant="ghost" onClick={() => d.panelAt('context')}>
            <Settings2 /> Edit
          </Button>
        }
      >
        <Layers d={d} keys={['buildings', 'trees', 'roads', 'landUse']} />
        <div className="sd-toggles">
          <ToggleRow
            label="3D terrain"
            active={p.style.terrain}
            disabled={p.site.source === 'blank'}
            onClick={() => d.style({ terrain: !p.style.terrain })}
          />
          <ToggleRow label="Shadows" active={p.style.groundShadows || p.style.faceShadows} onClick={d.shadows} />
        </div>
        <Range d={d} field={['scale', 'Symbol & sun scale', 0.2, 2, 0.05, '×']} />
      </Section>
      <div className="sd-pair">
        <Button size="sm" variant="outline" onClick={() => d.panelAt('wind')}>
          Climate & wind
        </Button>
        <Button size="sm" variant="outline" onClick={() => d.panelAt('objects')}>
          Add objects
        </Button>
      </div>
      <Button variant="outline" size="sm" onClick={() => d.dialog('board')} disabled={!d.available}>
        <LayoutPanelTop /> A3 shadow study
      </Button>
    </>
  )
}
export function Sidebar({ d }: { d: Diagram }) {
  const express = d.panel === 'express'
  return (
    <aside className="cv-side sd-side" aria-label="Diagram inspector">
      <div className="sd-mode">
        <SegmentedControl
          label="Editor mode"
          value={express ? 'express' : 'studio'}
          options={[
            { value: 'express', label: 'Express', icon: Palette },
            { value: 'studio', label: 'Studio', icon: Paintbrush },
          ]}
          onChange={(mode) => d.panelAt(mode === 'express' ? 'express' : 'site')}
        />
        {!express && (
          <StyledSelect
            className="w-full"
            aria-label="Studio section"
            value={d.panel}
            onValueChange={(key) => d.panelAt(key as Panel)}
          >
            {Object.entries(panels)
              .slice(1)
              .map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
          </StyledSelect>
        )}
      </div>
      <div key={d.panel + (d.building?.id ?? d.tree?.id ?? d.item?.id ?? '')} className="cv-scroll sd-scroll">
        {express ? <Express d={d} /> : <Studio d={d} />}
      </div>
    </aside>
  )
}
